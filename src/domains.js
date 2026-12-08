// Which domains a mapping may use. Shared by the main process (store, PAC
// server, HTTP proxy) and the renderer (bundled via src/renderer/js/utils.js),
// so the UI's suffix picker and the main process's validation can't drift.

export const DOMAIN_SUFFIXES = ['.local', '.test', '.localhost', '.self', '.co.local', '.co.test'];
export const DEFAULT_SUFFIX = '.local';

// Longest first so '.co.local' is matched before '.local'.
const SUFFIXES_LONGEST_FIRST = [...DOMAIN_SUFFIXES].sort((a, b) => b.length - a.length);

// One DNS label: letters/digits/hyphens, no leading/trailing hyphen, 1-63 chars.
const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

const MAX_DOMAIN_LENGTH = 253;

// True when `domain` is a normalized (lowercase, trimmed) mapping domain:
// one or more DNS labels ending in an allowed development suffix, optionally
// with `*` as the whole leftmost label (wildcard subdomain). Mapping domains
// are written into the PAC file and route the user's browser traffic, so
// anything else is refused: arbitrary characters could inject code into the
// PAC script, and a real public domain (e.g. a bank) could be intercepted.
export function isValidMappingDomain(domain) {
  if (typeof domain !== 'string' || domain.length > MAX_DOMAIN_LENGTH) return false;

  const suffix = SUFFIXES_LONGEST_FIRST.find((s) => domain.endsWith(s));
  if (!suffix) return false;

  const name = domain.slice(0, -suffix.length);
  if (!name) return false;

  const [first, ...rest] = name.split('.');
  if (first === '*') {
    if (rest.length === 0) return false;
  } else if (!LABEL.test(first)) {
    return false;
  }
  return rest.every((label) => LABEL.test(label));
}
