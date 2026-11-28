// Dock editing. All reads and writes go through an exported copy of com.apple.dock in a
// temporary file; `io` performs the only system-level steps (export, import, restart Dock),
// so tests run against fixture plists and never touch the real Dock.
import { execFileSync, spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PB = '/usr/libexec/PlistBuddy';

export const systemDockIO = Object.freeze({
  exportTo(file) { execFileSync('/usr/bin/defaults', ['export', 'com.apple.dock', file], { stdio: 'ignore' }); },
  importFrom(file) { execFileSync('/usr/bin/defaults', ['import', 'com.apple.dock', file], { stdio: 'ignore' }); },
  restart() { spawnSync('/usr/bin/killall', ['Dock']); },
});

const pb = (file, cmd) => execFileSync(PB, ['-c', cmd, file], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
const tryPb = (file, cmd) => { try { return pb(file, cmd); } catch { return null; } };

// file:///path/ or file://localhost/path/ -> /path ; malformed escapes -> null (never throws).
export function urlToPath(u) {
  const m = String(u).match(/^file:\/\/(?:localhost)?(\/.*)$/i);
  if (!m) return null;
  try { return decodeURIComponent(m[1]).replace(/\/$/, ''); } catch { return null; }
}

export const pathToDockUrl = (p) => `${pathToFileURL(p).href}/`;

export function readDockTiles(file) {
  const tiles = [];
  for (let i = 0; i < 500; i++) {
    if (tryPb(file, `Print :persistent-apps:${i}`) === null) break;
    const url = tryPb(file, `Print :persistent-apps:${i}:tile-data:file-data:_CFURLString`);
    tiles.push({ index: i, path: url ? urlToPath(url) : null });
  }
  return tiles;
}

function retarget(file, i, targetPath) {
  const base = `:persistent-apps:${i}:tile-data`;
  pb(file, `Set ${base}:file-data:_CFURLString ${pathToDockUrl(targetPath)}`);
  tryPb(file, `Delete ${base}:book`);
  tryPb(file, `Delete ${base}:bundle-identifier`);
  tryPb(file, `Delete ${base}:file-label`); // let the Dock show the app's own name
}

function appendTile(file, targetPath) {
  const i = readDockTiles(file).length;
  pb(file, `Add :persistent-apps:${i} dict`);
  pb(file, `Add :persistent-apps:${i}:tile-type string file-tile`);
  pb(file, `Add :persistent-apps:${i}:tile-data dict`);
  pb(file, `Add :persistent-apps:${i}:tile-data:file-data dict`);
  pb(file, `Add :persistent-apps:${i}:tile-data:file-data:_CFURLString string ${pathToDockUrl(targetPath)}`);
  pb(file, `Add :persistent-apps:${i}:tile-data:file-data:_CFURLStringType integer 15`);
}

// fn(tmpFile, tiles) returns a result string; 'unchanged' (or a result listed in `keep`)
// skips import. The temporary copy is always removed, also when fn throws.
export function editDock(fn, { io = systemDockIO, tmpDir = os.tmpdir(), unchanged = ['unchanged'] } = {}) {
  const tmp = path.join(tmpDir, `sidequota-dock-${process.pid}-${Date.now()}.plist`);
  try {
    io.exportTo(tmp);
    const result = fn(tmp, readDockTiles(tmp));
    if (!unchanged.includes(result)) {
      io.importFrom(tmp);
      io.restart();
    }
    return result;
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}

// Read-only look at the Dock: is the original app / a launcher pinned?
export function dockStatus({ appPath, launcherPaths = [], io = systemDockIO, tmpDir } = {}) {
  let status = null;
  editDock((_tmp, tiles) => {
    status = { hasApp: tiles.some((t) => t.path === appPath), hasLauncher: tiles.some((t) => launcherPaths.includes(t.path)) };
    return 'unchanged';
  }, { io, tmpDir });
  return status;
}

// Returns 'replaced' | 'added' | 'exists' | 'missing'.
// oldPaths: earlier launcher paths, retargeted in place. add: append a tile when neither the
// original app nor an old launcher is pinned ('missing' otherwise, Dock unchanged).
// The backup is written once, before the first change ever made by this tool.
export function dockInstall({ appPath, launcherPath, oldPaths = [], backupPath = null, add = false, io = systemDockIO, tmpDir } = {}) {
  return editDock((tmp, tiles) => {
    if (tiles.some((t) => t.path === launcherPath)) return 'exists';
    const orig = tiles.find((t) => t.path && oldPaths.includes(t.path)) || tiles.find((t) => t.path === appPath);
    if (!orig && !add) return 'missing';
    if (backupPath && !fs.existsSync(backupPath)) {
      fs.mkdirSync(path.dirname(backupPath), { recursive: true });
      fs.copyFileSync(tmp, backupPath);
    }
    if (orig) { retarget(tmp, orig.index, launcherPath); return 'replaced'; }
    appendTile(tmp, launcherPath);
    return 'added';
  }, { io, tmpDir, unchanged: ['exists', 'missing'] });
}

function extractTile(backup, index, out) {
  execFileSync('/usr/bin/plutil', ['-extract', `persistent-apps.${index}`, 'xml1', '-o', out, backup], { stdio: 'ignore' });
}

// Puts the original app back where the launcher tile is. Uses the original tile saved in a
// backup when available (exactly as before installation); otherwise retargets the tile.
// If the original app no longer exists, the launcher tile is removed.
// Returns 'restored' | 'removed' | 'none'.
export function dockRestore({ appPath, launcherPaths, backupPaths = [], io = systemDockIO, tmpDir = os.tmpdir() } = {}) {
  return editDock((tmp, tiles) => {
    const t = tiles.find((x) => x.path && launcherPaths.includes(x.path));
    if (!t) return 'none';
    if (!appPath || !fs.existsSync(appPath)) { pb(tmp, `Delete :persistent-apps:${t.index}`); return 'removed'; }
    for (const backup of backupPaths) {
      if (!backup || !fs.existsSync(backup)) continue;
      let original;
      try { original = readDockTiles(backup).find((x) => x.path === appPath); } catch { original = null; }
      if (!original) continue;
      const stamp = `${process.pid}-${Date.now()}`;
      const tileFile = path.join(tmpDir, `sidequota-dock-tile-${stamp}.plist`);
      const work = path.join(tmpDir, `sidequota-dock-work-${stamp}.plist`);
      try {
        // Work on a copy so a failure halfway leaves the exported Dock untouched.
        fs.copyFileSync(tmp, work);
        extractTile(backup, original.index, tileFile);
        pb(work, `Delete :persistent-apps:${t.index}`);
        pb(work, `Add :persistent-apps:${t.index} dict`);
        pb(work, `Merge ${tileFile} :persistent-apps:${t.index}`);
        if (readDockTiles(work)[t.index]?.path !== appPath) throw new Error('restore mismatch');
        fs.copyFileSync(work, tmp);
        return 'restored';
      } catch {
        // fall back to a plain retarget below
      } finally {
        fs.rmSync(tileFile, { force: true });
        fs.rmSync(work, { force: true });
      }
    }
    retarget(tmp, t.index, appPath);
    return 'restored';
  }, { io, tmpDir, unchanged: ['none'] });
}
