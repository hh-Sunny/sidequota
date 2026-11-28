// Product identifiers and on-disk locations. Paths are computed on every call from
// os.homedir() so tests can point HOME at a temporary directory.
// Legacy identifiers live only in src/legacy.js (migration).
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const NAME = 'SideQuota';
export const SLUG = 'sidequota';
export const BUNDLE_ID = 'io.github.hh-sunny.sidequota.launcher';
export const ENTRY_SCRIPT = 'sidequota.js';
export const REPO = 'hh-Sunny/sidequota';
export const REPO_URL = `https://github.com/${REPO}`;
// The public npm registry. The version check and the download both use it, so a mirror or
// private registry in the user's npm config can never supply a different package.
export const REGISTRY_URL = 'https://registry.npmjs.org/';
export const REGISTRY_LATEST_URL = `${REGISTRY_URL}${SLUG}/latest`;

// Page-side names shared with src/widget.js (interface contract, do not rename on one side only).
export const PAGE_GLOBAL = '__sidequota';
export const PAGE_CONFIG = '__sidequotaConfig';
export const BINDING_REFRESH = '__sidequotaRefresh';
export const BINDING_INSIGHTS = '__sidequotaInsights';
export const STORAGE_PREFIX = 'sidequota:';

export const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function paths(home = os.homedir()) {
  const root = path.join(home, '.sidequota');
  const state = path.join(root, 'state');
  return {
    home,
    root,
    config: path.join(root, 'config.json'),
    state,
    lock: path.join(state, 'run.pid'),
    dockBackup: path.join(state, 'dock-backup.plist'),
    installState: path.join(state, 'install.json'),
    updateState: path.join(state, 'update-check.json'),
    runtime: path.join(root, 'runtime'),
    runtimeEntry: path.join(root, 'runtime', 'bin', ENTRY_SCRIPT),
    log: path.join(home, 'Library', 'Logs', `${SLUG}.log`),
    launcherDir: path.join(home, 'Applications'),
  };
}

// Replace the home directory prefix with "~" (logs and user-facing output).
export function tildify(text, home = os.homedir()) {
  const s = String(text);
  if (!home || home === '/') return s;
  return s.split(home).join('~');
}

export function expandHome(p, home = os.homedir()) {
  if (typeof p !== 'string') return p;
  if (p === '~') return home;
  return p.startsWith('~/') ? path.join(home, p.slice(2)) : p;
}
