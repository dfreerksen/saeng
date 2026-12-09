import net from 'net';

// Applies a mapping's header overrides ({ name, value } pairs) onto a
// headers object, lowercasing names so they replace existing headers
// (which Node always reports with lowercase keys) rather than duplicating.
export function applyHeaderOverrides(headers, overrides) {
  if (Array.isArray(overrides)) {
    for (const { name, value } of overrides) {
      if (name) headers[name.toLowerCase()] = value;
    }
  }
  return headers;
}

// For absolute-form proxy request URLs (http://host/path?q=1), returns just
// the path + query string. Origin-form paths and unparsable URLs are
// returned unchanged.
export function toPathWithQuery(url) {
  if (!url || (!url.startsWith('http://') && !url.startsWith('https://'))) {
    return url;
  }
  try {
    const parsed = new URL(url);
    return parsed.pathname + parsed.search;
  } catch {
    return url;
  }
}

// Rewrites the path portion of `pathWithQuery` by replacing a matched
// mapping.pathRewriteFrom prefix with mapping.pathRewriteTo, preserving
// the query string. Only rewrites on an exact match or a `from + '/'`
// prefix (so `/api` doesn't match `/apiextra`). No-op when
// pathRewriteFrom is empty/unset.
export function rewritePath(mapping, pathWithQuery) {
  const from = mapping.pathRewriteFrom;
  if (!from) return pathWithQuery;

  const input = pathWithQuery || '/';
  const qIndex = input.indexOf('?');
  const pathname = qIndex === -1 ? input : input.slice(0, qIndex);
  const query = qIndex === -1 ? '' : input.slice(qIndex);

  const matches = pathname === from || pathname.startsWith(`${from}/`);
  if (!matches) return pathWithQuery;

  const rest = pathname.slice(from.length);
  const to = mapping.pathRewriteTo || '';
  const rewrittenPathname = `${to}${rest}` || '/';

  return rewrittenPathname + query;
}

// Splits an authority — a Host header or CONNECT target such as `host`,
// `host:port`, `[::1]` or `[::1]:8080` — into { hostname, port }. The
// hostname is lowercased and has IPv6 brackets removed, as net.connect() and
// http.request() expect. An omitted (or empty) port becomes `defaultPort`.
//
// Returns null for anything that can't be a connection target: an empty host,
// a bracketed value that isn't an IPv6 address, junk after `]`, a port that
// isn't a whole number from 1 to 65535, or several colons outside brackets
// (unless the whole value is a bare IPv6 address). Callers answer 400 rather
// than handing such values to net.connect(), which throws synchronously for
// an out-of-range port.
export function parseHostPort(authority, defaultPort) {
  if (typeof authority !== 'string') return null;
  const value = authority.trim();

  let hostname;
  let portStr = '';
  if (value.startsWith('[')) {
    const end = value.indexOf(']');
    if (end === -1) return null;
    hostname = value.slice(1, end);
    if (!net.isIPv6(hostname)) return null;
    const rest = value.slice(end + 1);
    if (rest !== '' && !rest.startsWith(':')) return null;
    portStr = rest.slice(1);
  } else if (net.isIPv6(value)) {
    hostname = value;
  } else {
    const colon = value.indexOf(':');
    if (colon === -1) {
      hostname = value;
    } else {
      hostname = value.slice(0, colon);
      portStr = value.slice(colon + 1);
      if (portStr.includes(':')) return null;
    }
  }

  if (!hostname) return null;

  let port = defaultPort;
  if (portStr !== '') {
    if (!/^\d{1,5}$/.test(portStr)) return null;
    port = Number(portStr);
    if (port < 1 || port > 65535) return null;
  }

  return { hostname: hostname.toLowerCase(), port };
}
