// Dock editing against fixture plists only (TEST-PLAN DOCK-04..10, REG-24).
import { tmp, dockFixture, fixtureDockIO, plistValue, refused } from './sandbox.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { urlToPath, pathToDockUrl, readDockTiles, editDock, dockInstall, dockRestore, dockStatus, systemDockIO } from '../src/dock.js';

const MAIL = '/System/Applications/Mail.app';

function world(tiles) {
  const dir = tmp('sq-dock-');
  const file = dockFixture(path.join(dir, 'dock.plist'), tiles);
  return { dir, file, io: fixtureDockIO(file), work: fs.mkdtempSync(path.join(dir, 'work-')) };
}
const tilePaths = (file) => readDockTiles(file).map((t) => t.path);

test('DOCK-07: paths with spaces and Chinese round-trip through Dock URLs', () => {
  for (const p of ['/Applications/Co dex.app', '/synthetic/Applications/我的 工具.app', "/Applications/it's #1%.app"]) {
    assert.equal(urlToPath(pathToDockUrl(p)), p);
  }
  const { file } = world(['/Applications/我的 工具.app']);
  assert.deepEqual(tilePaths(file), ['/Applications/我的 工具.app']);
});

test('DOCK-08 / REG-24: file://localhost and malformed escapes are tolerated (no exception)', () => {
  assert.equal(urlToPath('file://localhost/Applications/Codex.app/'), '/Applications/Codex.app');
  assert.equal(urlToPath('file:///Applications/Bad%E0%A4.app/'), null);
  assert.equal(urlToPath('https://example.invalid/'), null);
  assert.equal(urlToPath(undefined), null);
});

test('DOCK-09 / REG-24: a failure while editing never imports, and the temporary copy is always removed', () => {
  const { io, work } = world([MAIL]);
  assert.throws(() => editDock(() => { throw new Error('PlistBuddy failed'); }, { io, tmpDir: work }), /PlistBuddy failed/);
  assert.equal(io.calls.imports, 0);
  assert.equal(io.calls.restarts, 0);
  assert.deepEqual(fs.readdirSync(work), []);
  assert.equal(editDock(() => 'unchanged', { io, tmpDir: work }), 'unchanged');
  assert.equal(io.calls.imports, 0);
  assert.deepEqual(fs.readdirSync(work), []);
});

test('DOCK-04: an existing launcher tile returns "exists" without importing or restarting the Dock', () => {
  const { file, io, work } = world([MAIL, '/x/Applications/Codex.app']);
  assert.equal(dockInstall({ appPath: '/Applications/Codex.app', launcherPath: '/x/Applications/Codex.app', io, tmpDir: work }), 'exists');
  assert.equal(io.calls.imports + io.calls.restarts, 0);
  assert.deepEqual(dockStatus({ appPath: '/Applications/Codex.app', launcherPaths: ['/x/Applications/Codex.app'], io, tmpDir: work }), { hasApp: false, hasLauncher: true });
  assert.deepEqual(tilePaths(file), [MAIL, '/x/Applications/Codex.app']);
});

test('DOCK-06: restore uses the backup tile, else retargets; a vanished app removes the launcher tile', () => {
  const app = path.join(tmp('sq-apps-'), 'Codex.app');
  fs.mkdirSync(app);
  const launcher = '/x/Applications/Codex.app';
  // With a backup: the original tile (incl. its label) is restored exactly.
  const a = world([MAIL, app]);
  const backup = path.join(a.dir, 'backup.plist');
  fs.copyFileSync(a.file, backup);
  assert.equal(dockInstall({ appPath: app, launcherPath: launcher, io: a.io, tmpDir: a.work }), 'replaced');
  assert.equal(plistValue(a.file, ':persistent-apps:1:tile-data:file-label'), null);
  assert.equal(dockRestore({ appPath: app, launcherPaths: [launcher], backupPaths: [path.join(a.dir, 'missing.plist'), backup], io: a.io, tmpDir: a.work }), 'restored');
  assert.deepEqual(tilePaths(a.file), [MAIL, app]);
  assert.equal(plistValue(a.file, ':persistent-apps:1:tile-data:file-label'), 'Codex');
  assert.deepEqual(fs.readdirSync(a.work), [], 'temporary tile files removed');

  // Without a usable backup: the tile is pointed back at the app.
  const b = world([launcher, MAIL]);
  fs.writeFileSync(path.join(b.dir, 'corrupt.plist'), 'not a plist');
  assert.equal(dockRestore({ appPath: app, launcherPaths: [launcher], backupPaths: [path.join(b.dir, 'corrupt.plist')], io: b.io, tmpDir: b.work }), 'restored');
  assert.deepEqual(tilePaths(b.file), [app, MAIL]);

  // The original app is gone: the launcher tile is removed rather than left dangling.
  const c = world([MAIL, launcher]);
  assert.equal(dockRestore({ appPath: '/Applications/Removed.app', launcherPaths: [launcher], io: c.io, tmpDir: c.work }), 'removed');
  assert.deepEqual(tilePaths(c.file), [MAIL]);

  // Nothing of ours in the Dock: untouched.
  const d = world([MAIL]);
  assert.equal(dockRestore({ appPath: app, launcherPaths: [launcher], io: d.io, tmpDir: d.work }), 'none');
  assert.equal(d.io.calls.imports, 0);
});

test('DOCK-10: the real Dock is never exported, imported or restarted during tests', () => {
  assert.throws(() => systemDockIO.exportTo(path.join(tmp('sq-x-'), 'x.plist')), /refused/);
  assert.throws(() => systemDockIO.importFrom('/nonexistent'), /refused/);
  assert.throws(() => systemDockIO.restart(), /refused/);
  assert.ok(refused.some((c) => c.includes('com.apple.dock')));
  assert.ok(refused.some((c) => c[0].endsWith('killall')));
});
