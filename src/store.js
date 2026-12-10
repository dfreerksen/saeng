import ElectronStore from 'electron-store';
import { randomUUID } from 'crypto';
import path from 'path';
import { app } from 'electron';
import { DEFAULT_INTERVAL_MS as DEFAULT_HEALTH_CHECK_INTERVAL_MS, DEFAULT_TIMEOUT_MS as DEFAULT_HEALTH_CHECK_TIMEOUT_MS } from './proxy/healthChecker.js';
import { DEFAULT_MAX_ENTRIES as DEFAULT_LOG_MAX_ENTRIES } from './proxy/requestLog.js';
import { PAC_PORT } from './proxy/manager.js';
import { isValidMappingDomain } from './domains.js';

const MIN_LOG_MAX_ENTRIES = 100;
const MAX_LOG_MAX_ENTRIES = 100000;

const MIN_HEALTH_CHECK_INTERVAL_MS = 5000;
const MAX_HEALTH_CHECK_INTERVAL_MS = 300000;

const MIN_HEALTH_CHECK_TIMEOUT_MS = 500;
const MAX_HEALTH_CHECK_TIMEOUT_MS = 30000;

const headerListSchema = {
  type: 'array',
  default: [],
  items: {
    type: 'object',
    properties: {
      name: { type: 'string' },
      value: { type: 'string' },
    },
  },
};

const MIN_MOCK_STATUS_CODE = 100;
const MAX_MOCK_STATUS_CODE = 599;
const DEFAULT_MOCK_STATUS_CODE = 200;

const MIN_MOCK_DELAY_MS = 0;
const MAX_MOCK_DELAY_MS = 30000;
const DEFAULT_MOCK_DELAY_MS = 0;

const CONDITION_TYPES = ['header', 'query', 'body'];
const CONDITION_OPERATORS = ['equals', 'contains', 'regex', 'exists'];

const ICON_MODES = ['both', 'tray', 'dock'];
const COLOR_MODES = ['auto', 'light', 'dark'];

const MIN_PORT = 1;
const MAX_PORT = 65535;

const DEFAULT_PROXY_PORT = 8282;

const conditionListSchema = {
  type: 'array',
  default: [],
  items: {
    type: 'object',
    properties: {
      type: { type: 'string' },
      key: { type: 'string' },
      operator: { type: 'string' },
      value: { type: 'string' },
    },
  },
};

// Single source of truth for settings defaults. The electron-store schema
// default only applies when the whole `settings` key is missing, so
// getSettings() also merges these over the stored object — keys added in
// later versions resolve to their default for existing stores instead of
// being undefined.
export const DEFAULT_SETTINGS = {
  httpsEnabled: true,
  startOnLaunch: true,
  proxyPort: DEFAULT_PROXY_PORT,
  colorMode: 'auto',
  locale: 'en',
  iconMode: 'both',
  dashboardEnabled: false,
  sidebarCollapsed: false,
  logMaxEntries: DEFAULT_LOG_MAX_ENTRIES,
  loggingEnabled: true,
  logHeadersEnabled: false,
  logBodyEnabled: false,
  healthCheckEnabled: false,
  healthCheckIntervalMs: DEFAULT_HEALTH_CHECK_INTERVAL_MS,
  healthCheckTimeoutMs: DEFAULT_HEALTH_CHECK_TIMEOUT_MS,
};

const schema = {
  mappings: {
    type: 'array',
    default: [],
    items: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        domain: { type: 'string' },
        host: { type: 'string' },
        port: { type: 'number', minimum: MIN_PORT, maximum: MAX_PORT },
        https: { type: 'boolean' },
        enabled: { type: 'boolean' },
        createdAt: { type: 'string' },
        requestHeaders: headerListSchema,
        responseHeaders: headerListSchema,
        mocksEnabled: { type: 'boolean', default: false },
        pathRewriteFrom: { type: 'string', default: '' },
        pathRewriteTo: { type: 'string', default: '' },
      },
    },
  },
  mocks: {
    type: 'array',
    default: [],
    items: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        mappingId: { type: 'string' },
        enabled: { type: 'boolean' },
        method: { type: 'string' },
        pathPattern: { type: 'string' },
        statusCode: { type: 'number', minimum: MIN_MOCK_STATUS_CODE, maximum: MAX_MOCK_STATUS_CODE },
        headers: headerListSchema,
        body: { type: 'string' },
        delayMs: { type: 'number', minimum: MIN_MOCK_DELAY_MS, maximum: MAX_MOCK_DELAY_MS, default: 0 },
        conditions: conditionListSchema,
        createdAt: { type: 'string' },
      },
    },
  },
  windowBounds: {
    type: 'object',
    properties: {
      width: { type: 'number' },
      height: { type: 'number' },
    },
    default: {
      width: 940,
      height: 680
    },
  },
  settings: {
    type: 'object',
    // Per-property constraints back up the sanitizers in setSettings():
    // setSettings() always coerces/clamps before writing (so IPC calls never
    // throw), while the schema guards against invalid values reaching the
    // store some other way (e.g. a hand-edited config.json).
    properties: {
      httpsEnabled: { type: 'boolean' },
      startOnLaunch: { type: 'boolean' },
      proxyPort: { type: 'number', minimum: MIN_PORT, maximum: MAX_PORT },
      colorMode: { enum: COLOR_MODES },
      locale: { type: 'string' },
      iconMode: { enum: ICON_MODES },
      dashboardEnabled: { type: 'boolean' },
      sidebarCollapsed: { type: 'boolean' },
      logMaxEntries: { type: 'number', minimum: MIN_LOG_MAX_ENTRIES, maximum: MAX_LOG_MAX_ENTRIES },
      loggingEnabled: { type: 'boolean' },
      logHeadersEnabled: { type: 'boolean' },
      logBodyEnabled: { type: 'boolean' },
      healthCheckEnabled: { type: 'boolean' },
      healthCheckIntervalMs: { type: 'number', minimum: MIN_HEALTH_CHECK_INTERVAL_MS, maximum: MAX_HEALTH_CHECK_INTERVAL_MS },
      healthCheckTimeoutMs: { type: 'number', minimum: MIN_HEALTH_CHECK_TIMEOUT_MS, maximum: MAX_HEALTH_CHECK_TIMEOUT_MS },
    },
    default: { ...DEFAULT_SETTINGS },
  },
};

function sanitizeHeaders(list) {
  if (!Array.isArray(list)) return [];
  return list
    .map((h) => ({ name: String(h?.name ?? '').trim(), value: String(h?.value ?? '').trim() }))
    .filter((h) => h.name);
}

function sanitizeMockMethod(method) {
  const trimmed = String(method ?? '').trim().toUpperCase();
  return trimmed || '*';
}

function sanitizeMockStatusCode(statusCode) {
  const parsed = parseInt(statusCode, 10);
  if (Number.isNaN(parsed)) return DEFAULT_MOCK_STATUS_CODE;
  return Math.min(MAX_MOCK_STATUS_CODE, Math.max(MIN_MOCK_STATUS_CODE, parsed));
}

function sanitizeMockDelayMs(delayMs) {
  const parsed = parseInt(delayMs, 10);
  if (Number.isNaN(parsed)) return DEFAULT_MOCK_DELAY_MS;
  return Math.min(MAX_MOCK_DELAY_MS, Math.max(MIN_MOCK_DELAY_MS, parsed));
}

// Normalizes a path-rewrite value (used for both pathRewriteFrom and
// pathRewriteTo): trims whitespace, ensures a leading slash, and strips a
// single trailing slash (unless the value is just '/'). Empty stays empty —
// for pathRewriteFrom that disables rewriting, for pathRewriteTo it means
// "strip the prefix entirely".
function sanitizePathRewrite(value) {
  let v = String(value ?? '').trim();
  if (!v) return '';
  if (!v.startsWith('/')) v = `/${v}`;
  if (v.length > 1 && v.endsWith('/')) v = v.slice(0, -1);
  return v;
}

// Lowercases/trims a mapping domain; returns '' for non-strings.
function normalizeDomain(domain) {
  return typeof domain === 'string' ? domain.toLowerCase().trim() : '';
}

// Normalizes `domain` and throws if it isn't an allowed mapping domain (see
// isValidMappingDomain). The renderer validates too, but IPC callers and
// imports must not be able to store a domain the PAC file would choke on.
function validatedDomain(domain) {
  const normalized = normalizeDomain(domain);
  if (!isValidMappingDomain(normalized)) {
    throw new Error(`Invalid mapping domain: ${JSON.stringify(domain)}`);
  }
  return normalized;
}

// Throws a descriptive error if `pattern` is not a valid regular expression.
function validatePathPattern(pattern) {
  try {
    new RegExp(pattern);
  } catch (err) {
    throw new Error(`Invalid path pattern: ${err.message}`, { cause: err });
  }
}

// Normalizes a mock's condition list: invalid type/operator fall back to
// 'header'/'equals', key/value are coerced to trimmed strings, and
// header/query conditions without a key are dropped (body conditions don't
// need one).
function sanitizeConditions(list) {
  if (!Array.isArray(list)) return [];
  return list
    .map((c) => ({
      type: CONDITION_TYPES.includes(c?.type) ? c.type : 'header',
      key: String(c?.key ?? '').trim(),
      operator: CONDITION_OPERATORS.includes(c?.operator) ? c.operator : 'equals',
      value: String(c?.value ?? ''),
    }))
    .filter((c) => c.type === 'body' || c.key);
}

// Throws a descriptive error if any condition using the 'regex' operator has
// an unparsable value.
function validateConditions(conditions) {
  for (const c of conditions) {
    if (c.operator !== 'regex') continue;
    try {
      new RegExp(c.value);
    } catch (err) {
      throw new Error(`Invalid condition regex: ${err.message}`, { cause: err });
    }
  }
}

class AppStore {
  constructor() {
    this.store = new ElectronStore({ schema, name: 'config' });
  }

  getMappings() {
    return this.store.get('mappings', []);
  }

  addMapping(data) {
    const domain = validatedDomain(data.domain);
    const mappings = this.getMappings();
    const mapping = {
      id: randomUUID(),
      domain,
      host: data.host || '127.0.0.1',
      port: parseInt(data.port, 10),
      https: !!data.https,
      enabled: true,
      createdAt: new Date().toISOString(),
      requestHeaders: sanitizeHeaders(data.requestHeaders),
      responseHeaders: sanitizeHeaders(data.responseHeaders),
      mocksEnabled: !!data.mocksEnabled,
      pathRewriteFrom: sanitizePathRewrite(data.pathRewriteFrom),
      pathRewriteTo: sanitizePathRewrite(data.pathRewriteTo),
    };
    mappings.push(mapping);
    this.store.set('mappings', mappings);
    return mapping;
  }

  removeMapping(id) {
    const mappings = this.getMappings().filter((m) => m.id !== id);
    this.store.set('mappings', mappings);
  }

  updateMapping(id, data) {
    const domain = validatedDomain(data.domain);
    const mappings = this.getMappings().map((m) => {
      if (m.id !== id) return m;
      return {
        ...m,
        domain,
        host: data.host || '127.0.0.1',
        port: parseInt(data.port, 10),
        https: !!data.https,
        requestHeaders: sanitizeHeaders(data.requestHeaders),
        responseHeaders: sanitizeHeaders(data.responseHeaders),
        mocksEnabled: !!data.mocksEnabled,
        pathRewriteFrom: sanitizePathRewrite(data.pathRewriteFrom),
        pathRewriteTo: sanitizePathRewrite(data.pathRewriteTo),
      };
    });
    this.store.set('mappings', mappings);
    return mappings.find((m) => m.id === id);
  }

  toggleMapping(id) {
    const mappings = this.getMappings().map((m) =>
      m.id === id ? { ...m, enabled: !m.enabled } : m
    );
    this.store.set('mappings', mappings);
    return mappings.find((m) => m.id === id);
  }

  setMappingsEnabled(ids, enabled) {
    const idSet = new Set(ids);
    const mappings = this.getMappings().map((m) =>
      idSet.has(m.id) ? { ...m, enabled: !!enabled } : m
    );
    this.store.set('mappings', mappings);
  }

  exportMappings(ids) {
    const mappings = this.getMappings();
    const selected = Array.isArray(ids) && ids.length > 0
      ? mappings.filter((m) => ids.includes(m.id))
      : mappings;
    return selected.map(({ domain, host, port, https, enabled, requestHeaders, responseHeaders, pathRewriteFrom, pathRewriteTo }) => ({
      domain, host, port, https, enabled, requestHeaders, responseHeaders, pathRewriteFrom, pathRewriteTo,
    }));
  }

  importMappings(list) {
    const existingDomains = new Set(this.getMappings().map((m) => m.domain));
    const added = [];
    const skipped = [];
    for (const entry of list) {
      const domain = normalizeDomain(entry?.domain);
      const port = parseInt(entry?.port, 10);
      if (!isValidMappingDomain(domain) || !Number.isInteger(port) || port < 1 || port > 65535 || existingDomains.has(domain)) {
        skipped.push(entry?.domain ?? '');
        continue;
      }
      const mapping = this.addMapping({
        domain,
        host: entry.host,
        port,
        https: entry.https,
        requestHeaders: entry.requestHeaders,
        responseHeaders: entry.responseHeaders,
        pathRewriteFrom: entry.pathRewriteFrom,
        pathRewriteTo: entry.pathRewriteTo,
      });
      if (entry.enabled === false) this.toggleMapping(mapping.id);
      existingDomains.add(domain);
      added.push(mapping);
    }
    return { added, skipped };
  }

  getMocks() {
    return this.store.get('mocks', []);
  }

  addMock(data) {
    const pathPattern = String(data?.pathPattern ?? '');
    validatePathPattern(pathPattern);
    const conditions = sanitizeConditions(data?.conditions);
    validateConditions(conditions);
    const mocks = this.getMocks();
    const mock = {
      id: randomUUID(),
      mappingId: data.mappingId,
      enabled: data.enabled !== false,
      method: sanitizeMockMethod(data.method),
      pathPattern,
      statusCode: sanitizeMockStatusCode(data.statusCode),
      headers: sanitizeHeaders(data.headers),
      body: String(data?.body ?? ''),
      delayMs: sanitizeMockDelayMs(data.delayMs),
      conditions,
      createdAt: new Date().toISOString(),
    };
    mocks.push(mock);
    this.store.set('mocks', mocks);
    return mock;
  }

  updateMock(id, data) {
    const pathPattern = String(data?.pathPattern ?? '');
    validatePathPattern(pathPattern);
    const conditions = sanitizeConditions(data?.conditions);
    validateConditions(conditions);
    const mocks = this.getMocks().map((m) => {
      if (m.id !== id) return m;
      return {
        ...m,
        mappingId: data.mappingId,
        enabled: data.enabled !== false,
        method: sanitizeMockMethod(data.method),
        pathPattern,
        statusCode: sanitizeMockStatusCode(data.statusCode),
        headers: sanitizeHeaders(data.headers),
        body: String(data?.body ?? ''),
        delayMs: sanitizeMockDelayMs(data.delayMs),
        conditions,
      };
    });
    this.store.set('mocks', mocks);
    return mocks.find((m) => m.id === id);
  }

  removeMock(id) {
    const mocks = this.getMocks().filter((m) => m.id !== id);
    this.store.set('mocks', mocks);
  }

  toggleMock(id) {
    const mocks = this.getMocks().map((m) =>
      m.id === id ? { ...m, enabled: !m.enabled } : m
    );
    this.store.set('mocks', mocks);
    return mocks.find((m) => m.id === id);
  }

  removeMocksForMapping(mappingId) {
    const mocks = this.getMocks().filter((m) => m.mappingId !== mappingId);
    this.store.set('mocks', mocks);
  }

  exportMocks(ids) {
    const mocks = this.getMocks();
    const mappingById = new Map(this.getMappings().map((m) => [m.id, m]));
    const selected = Array.isArray(ids) && ids.length > 0
      ? mocks.filter((m) => ids.includes(m.id))
      : mocks;
    return selected
      .map((m) => {
        const mapping = mappingById.get(m.mappingId);
        if (!mapping) return null;
        const { enabled, method, pathPattern, statusCode, headers, body, delayMs, conditions } = m;
        return { domain: mapping.domain, enabled, method, pathPattern, statusCode, headers, body, delayMs, conditions };
      })
      .filter((entry) => entry !== null);
  }

  importMocks(list) {
    const mappingByDomain = new Map(this.getMappings().map((m) => [m.domain.toLowerCase(), m]));
    const added = [];
    const skipped = [];
    for (const entry of list) {
      const domain = typeof entry?.domain === 'string' ? entry.domain.toLowerCase().trim() : '';
      const mapping = mappingByDomain.get(domain);
      if (!mapping) {
        skipped.push(entry?.domain ?? '');
        continue;
      }
      try {
        const mock = this.addMock({
          mappingId: mapping.id,
          enabled: entry.enabled,
          method: entry.method,
          pathPattern: entry.pathPattern,
          statusCode: entry.statusCode,
          headers: entry.headers,
          body: entry.body,
          delayMs: entry.delayMs,
          conditions: entry.conditions,
        });
        added.push(mock);
      } catch {
        skipped.push(entry?.domain ?? '');
      }
    }
    return { added, skipped };
  }

  getSettings() {
    return { ...DEFAULT_SETTINGS, ...this.store.get('settings', {}) };
  }

  setSettings(patch) {
    const current = this.getSettings();
    const updated = { ...current, ...patch };
    if ('proxyPort' in patch) {
      const parsed = parseInt(patch.proxyPort, 10);
      const clamped = Number.isNaN(parsed)
        ? DEFAULT_PROXY_PORT
        : Math.min(MAX_PORT, Math.max(MIN_PORT, parsed));
      // The PAC server always owns PAC_PORT — refuse to let the HTTP proxy
      // collide with it, since both must run at once.
      updated.proxyPort = clamped === PAC_PORT ? current.proxyPort : clamped;
    }
    if ('logMaxEntries' in patch) {
      const parsed = parseInt(patch.logMaxEntries, 10);
      updated.logMaxEntries = Number.isNaN(parsed)
        ? DEFAULT_LOG_MAX_ENTRIES
        : Math.min(MAX_LOG_MAX_ENTRIES, Math.max(MIN_LOG_MAX_ENTRIES, parsed));
    }
    if ('healthCheckIntervalMs' in patch) {
      const parsed = parseInt(patch.healthCheckIntervalMs, 10);
      updated.healthCheckIntervalMs = Number.isNaN(parsed)
        ? DEFAULT_HEALTH_CHECK_INTERVAL_MS
        : Math.min(MAX_HEALTH_CHECK_INTERVAL_MS, Math.max(MIN_HEALTH_CHECK_INTERVAL_MS, parsed));
    }
    if ('healthCheckTimeoutMs' in patch) {
      const parsed = parseInt(patch.healthCheckTimeoutMs, 10);
      updated.healthCheckTimeoutMs = Number.isNaN(parsed)
        ? DEFAULT_HEALTH_CHECK_TIMEOUT_MS
        : Math.min(MAX_HEALTH_CHECK_TIMEOUT_MS, Math.max(MIN_HEALTH_CHECK_TIMEOUT_MS, parsed));
    }
    if ('iconMode' in patch && !ICON_MODES.includes(patch.iconMode)) {
      updated.iconMode = 'both';
    }
    if ('colorMode' in patch && !COLOR_MODES.includes(patch.colorMode)) {
      updated.colorMode = 'auto';
    }
    if ('sidebarCollapsed' in patch) {
      // Coerce rather than let a non-boolean reach the schema check, which
      // would throw inside the settings:set IPC handler.
      updated.sidebarCollapsed = patch.sidebarCollapsed === true;
    }
    this.store.set('settings', updated);
    return updated;
  }

  getWindowBounds() {
    return this.store.get('windowBounds', { width: 940, height: 680 });
  }

  setWindowBounds(bounds) {
    this.store.set('windowBounds', { width: bounds.width, height: bounds.height });
  }

  getCertDir() {
    return path.join(app.getPath('userData'), 'certs');
  }
}

export default AppStore;
