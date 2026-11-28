// The only version source is package.json. Everything else (app-server clientInfo,
// launcher Info.plist, injected widget config, --version, doctor) reads it from here.
import fs from 'node:fs';

const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

export const VERSION = pkg.version;
export const PACKAGE_NAME = pkg.name;
export const NODE_RANGE = pkg.engines?.node || '>=22';

// CFBundleShortVersionString only accepts dotted numbers: drop pre-release / build suffixes.
export function bundleVersion(version = VERSION) {
  return String(version).split(/[-+]/)[0];
}

export function minNodeMajor(range = NODE_RANGE) {
  const m = String(range).match(/>=\s*(\d+)/);
  return m ? Number(m[1]) : 0;
}

function parse(version) {
  const m = String(version).trim().replace(/^v/, '').match(/^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+.*)?$/);
  if (!m) return null;
  return { core: [Number(m[1]), Number(m[2]), Number(m[3])], pre: m[4] ? m[4].split('.') : [] };
}

// Semver precedence: returns <0, 0 or >0. Unparseable versions sort lowest.
export function compareVersions(a, b) {
  const x = parse(a), y = parse(b);
  if (!x || !y) return (x ? 1 : 0) - (y ? 1 : 0);
  for (let i = 0; i < 3; i++) if (x.core[i] !== y.core[i]) return x.core[i] - y.core[i];
  if (!x.pre.length || !y.pre.length) return (x.pre.length ? -1 : 0) - (y.pre.length ? -1 : 0);
  for (let i = 0; i < Math.max(x.pre.length, y.pre.length); i++) {
    const p = x.pre[i], q = y.pre[i];
    if (p === undefined) return -1;
    if (q === undefined) return 1;
    const pn = /^\d+$/.test(p), qn = /^\d+$/.test(q);
    if (pn && qn && Number(p) !== Number(q)) return Number(p) - Number(q);
    if (pn !== qn) return pn ? -1 : 1;
    if (p !== q) return p < q ? -1 : 1;
  }
  return 0;
}

export const isValidVersion = (v) => parse(v) !== null;
