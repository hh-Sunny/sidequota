// Finding and identifying the Codex desktop app.
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { BUNDLE_ID } from './paths.js';
import { LEGACY_GENERATED_PREFIXES } from './legacy.js';

// Every .app this tool (or an older version of it) generates. Used only to SKIP such apps
// when looking for Codex; deletion uses the exact checks in src/ownership.js.
const GENERATED_IDS = [BUNDLE_ID];
const GENERATED_PREFIXES = LEGACY_GENERATED_PREFIXES;

export function isGeneratedApp(appPath) {
  try {
    const plist = fs.readFileSync(path.join(appPath, 'Contents', 'Info.plist'), 'utf8');
    return GENERATED_IDS.some((id) => plist.includes(id)) || GENERATED_PREFIXES.some((id) => plist.includes(id));
  } catch {
    return false;
  }
}

// Codex desktop is an Electron app; other apps with the same name are not candidates.
export function isElectronApp(appPath) {
  return fs.existsSync(path.join(appPath, 'Contents', 'Frameworks', 'Electron Framework.framework'));
}

const appName = (p) => path.basename(p).replace(/\.app$/i, '');

// All candidates in the usual folders, in configured name order.
export function findAppCandidates(names, { home = os.homedir() } = {}) {
  const dirs = ['/Applications', path.join(home, 'Applications')];
  const out = [];
  for (const n of names) {
    for (const d of dirs) {
      const p = path.join(d, `${n}.app`);
      if (fs.existsSync(p) && !isGeneratedApp(p)) out.push({ name: n, path: p, electron: isElectronApp(p) });
    }
  }
  return out;
}

// Prefers an explicit path, then Electron candidates in the usual folders, then Spotlight.
export function findApp(names, { appPath = null, home = os.homedir() } = {}) {
  if (appPath && fs.existsSync(appPath) && !isGeneratedApp(appPath)) return { name: appName(appPath), path: appPath };
  const candidates = findAppCandidates(names, { home });
  const hit = candidates.find((c) => c.electron) || candidates[0];
  if (hit) return { name: hit.name, path: hit.path };
  for (const n of names) {
    try {
      const found = execFileSync('/usr/bin/mdfind', [`kMDItemFSName == "${String(n).replace(/["\\]/g, '')}.app"`], { encoding: 'utf8', timeout: 5000 })
        .split('\n').filter(Boolean)
        .filter((p) => !p.startsWith('/Volumes/') && !isGeneratedApp(p));
      const pick = found.find(isElectronApp) || found[0];
      if (pick) return { name: n, path: pick };
    } catch {}
  }
  return null;
}

const reEscape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// [] confirms absence; null means the process query could not establish it.
export function getAppPids(appPath) {
  const r = spawnSync('/bin/ps', ['-axww', '-o', 'pid=,comm='], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  if (r.error || r.status !== 0) return null;
  const output = r.stdout?.toString().trim();
  if (!output) return null;
  const rows = output.split('\n').map(line => line.trim().match(/^(\d+)\s+(.+)$/));
  if (rows.some(row => !row || !Number.isSafeInteger(Number(row[1])) || Number(row[1]) < 1)) return null;
  const prefix = path.join(appPath, 'Contents', 'MacOS') + '/';
  return [...new Set(rows.filter(row => row[2].startsWith(prefix)).map(row => Number(row[1])))];
}

export function isRunning(appPath) {
  // Anchored at the start so a same-name launcher in ~/Applications is not mistaken for the app.
  const r = spawnSync('/usr/bin/pgrep', ['-f', `^${reEscape(path.join(appPath, 'Contents', 'MacOS'))}/`]);
  return r.status === 0;
}

export function bundleId(appPath) {
  try {
    return execFileSync('/usr/bin/defaults', ['read', path.join(appPath, 'Contents', 'Info'), 'CFBundleIdentifier'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return '';
  }
}
