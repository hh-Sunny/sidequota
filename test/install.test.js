// install / uninstall in a sandbox HOME with a fixture Dock (TEST-PLAN DOCK, INST, MIG, REG-02/18/25/28).
// Every system step is a fake: no real Dock, launchctl, codesign, osascript or background process.
import { HOME, tmp, writeJson, fakeApp, dockFixture, fixtureDockIO, plistValue } from './sandbox.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { install, uninstall, stableNodePath, resolveLauncherName, readInstallState, stopAllBackends, copyRuntime } from '../src/install.js';
import { installLauncherApp, launcherScript, launcherPlist, readLauncherInfo, findInstalledLaunchers } from '../src/launcher.js';
import { readDockTiles } from '../src/dock.js';
import { legacyPaths, LEGACY_LAUNCHER_IDS } from '../src/legacy.js';
import { paths, BUNDLE_ID, PACKAGE_ROOT, NAME } from '../src/paths.js';
import { VERSION, bundleVersion } from '../src/version.js';
import { PORT_MIN, PORT_MAX } from '../src/port.js';
import { MARK } from '../src/log.js';
import { setLocale } from '../src/i18n.js';

setLocale('en');

function reset() {
  for (const e of fs.readdirSync(HOME)) fs.rmSync(path.join(HOME, e), { recursive: true, force: true });
}

// A Dock I/O that fails the test if anything reads or writes the Dock.
const forbiddenDock = {
  exportTo() { assert.fail('the Dock must not be read'); },
  importFrom() { assert.fail('the Dock must not be written'); },
  restart() { assert.fail('the Dock must not be restarted'); },
};

function setup({ appName = 'Codex', appDir = tmp('sq-apps-'), pinned = null, dock = false } = {}) {
  reset();
  const app = fakeApp(path.join(appDir, `${appName}.app`));
  const dockFile = dock || pinned ? dockFixture(path.join(tmp('sq-dock-'), 'dock.plist'), pinned ?? []) : null;
  return { app, dockFile, io: dockFile ? fixtureDockIO(dockFile) : forbiddenDock };
}

function deps({ app, io = forbiddenDock, answers = [], debugSession = null, running = false, stopped = [], nodeMajor = 22, platform = 'darwin', findApp } = {}) {
  const out = [];
  const calls = { asked: [], started: [], relaunch: [], evaluated: [], purge: [] };
  const fakeRun = () => ({ status: 0, stdout: '' });
  return {
    out, calls,
    text: () => out.join('\n'),
    deps: {
      out: (l) => out.push(l),
      ask: async (q, def) => { calls.asked.push(q); return answers.length ? answers.shift() : def; },
      findApp: findApp || ((_names, { appPath } = {}) => {
        const p = appPath && fs.existsSync(appPath) ? appPath : app;
        return p ? { name: path.basename(p, '.app'), path: p } : null;
      }),
      isRunning: () => running,
      dockIO: io,
      installLauncher: (o) => installLauncherApp({ ...o, run: fakeRun, makeIcon: () => false, plainCopy: () => false }),
      pickFreePort: async () => 25001,
      stopBackends: async () => stopped,
      startBackend: (o) => calls.started.push(o),
      codexDebug: async () => debugSession,
      evaluate: async (port, _filter, expr) => { calls.evaluated.push({ port, expr }); return [{ id: 'w', value: true }]; },
      relaunchLater: (p, s) => calls.relaunch.push([p, s]),
      reveal: () => {},
      cleanupLegacyMenubar: () => false,
      purgeLegacy: (o) => { calls.purge.push(o); return { removed: [], kept: [] }; },
      platform, nodeMajor,
      nodePath: { path: '/opt/homebrew/bin/node', versioned: false },
      packageRoot: PACKAGE_ROOT,
    },
  };
}

const config = () => JSON.parse(fs.readFileSync(paths().config, 'utf8'));
const tilePaths = (file) => readDockTiles(file).map((t) => t.path);

// ---------- first install ----------
test('fresh non-interactive install: runtime copy, random port, launcher, no Dock access', async () => {
  const { app } = setup();
  const d = deps({ app });
  const r = await install({ interactive: false }, d.deps);
  assert.deepEqual(r, { code: 0, result: 'ok' });
  assert.match(d.text(), /INSTALL_RESULT=ok$/);
  assert.ok(d.out.includes('NEEDS_RELAUNCH=no'));
  const port = config().debugPort;
  assert.ok(Number.isInteger(port) && port >= PORT_MIN && port <= PORT_MAX, 'M3: port in 20000-39999');
  assert.ok(fs.existsSync(paths().runtimeEntry), 'M9: runtime copied to ~/.sidequota/runtime');
  assert.equal(JSON.parse(fs.readFileSync(path.join(paths().runtime, 'package.json'), 'utf8')).version, VERSION);
  const [launcher] = findInstalledLaunchers();
  assert.equal(path.basename(launcher), `Codex · ${NAME}.app`, 'DESIGN 15 A: distinguishable launcher name');
  const plist = path.join(launcher, 'Contents', 'Info.plist');
  assert.equal(plistValue(plist, ':CFBundleIdentifier'), BUNDLE_ID);
  assert.equal(plistValue(plist, ':CFBundleShortVersionString'), bundleVersion(VERSION), 'VER-01: launcher version from package.json');
  assert.equal(plistValue(plist, ':SideQuotaVersion'), VERSION);
  assert.equal(readInstallState().appPath, app, 'P2-13: the chosen app is recorded');
  assert.ok(d.out.includes(`· Open Codex from the launcher "Codex · ${NAME}" to show the widget in the sidebar`));
});

test('M10 / DOCK-01: --yes alone never changes the Dock; the user is told how to pin the launcher', async () => {
  const { app } = setup();
  const d = deps({ app });
  await install({ interactive: false, yes: true }, d.deps);
  assert.ok(d.out.some((l) => l.startsWith('· Dock not changed. Drag ')));
  const d2 = deps({ app });
  await install({ interactive: true, dock: false, yes: true }, d2.deps);
  assert.equal(d2.calls.asked.length, 0, '--no-dock: no question and no Dock read');
});

test('DOCK-02 / DOCK-05: --dock replaces the pinned app in place, clears cached identity, backs up once', async () => {
  const { app, dockFile, io } = setup({ dock: true });
  dockFixture(dockFile, ['/System/Applications/Mail.app', app]);
  const d = deps({ app, io });
  await install({ interactive: false, dock: true }, d.deps);
  const [launcher] = findInstalledLaunchers();
  assert.deepEqual(tilePaths(dockFile), ['/System/Applications/Mail.app', launcher]);
  for (const key of ['book', 'bundle-identifier', 'file-label']) assert.equal(plistValue(dockFile, `:persistent-apps:1:tile-data:${key}`), null, `${key} removed`);
  assert.equal(io.calls.imports, 1);
  assert.equal(io.calls.restarts, 1);
  assert.ok(fs.existsSync(paths().dockBackup));
  assert.equal(readInstallState().dock, 'replaced');

  // INST-08 / acceptance E: a second install changes nothing and keeps the first backup.
  const backup = fs.readFileSync(paths().dockBackup);
  const d2 = deps({ app, io });
  const r = await install({ interactive: false, dock: true }, d2.deps);
  assert.equal(r.result, 'ok');
  assert.deepEqual(tilePaths(dockFile), ['/System/Applications/Mail.app', launcher]);
  assert.equal(findInstalledLaunchers().length, 1);
  assert.equal(io.calls.imports, 1, 'DOCK-04: an existing tile is not rewritten and the Dock is not restarted');
  assert.deepEqual(fs.readFileSync(paths().dockBackup), backup);
  assert.equal(readInstallState().dock, 'replaced');
});

test('DOCK-03: app not pinned: non-interactive --dock leaves the Dock unchanged; interactive asks before adding', async () => {
  const { app, dockFile, io } = setup({ dock: true, pinned: ['/System/Applications/Mail.app'] });
  const d = deps({ app, io });
  await install({ interactive: false, dock: true }, d.deps);
  assert.equal(io.calls.imports, 0);
  assert.deepEqual(tilePaths(dockFile), ['/System/Applications/Mail.app']);

  reset();
  const d2 = deps({ app, io, answers: [true, true, true] });
  await install({ interactive: true }, d2.deps);
  assert.equal(d2.calls.asked.length, 3, 'risk notice, Dock replacement, add to Dock');
  const [launcher] = findInstalledLaunchers();
  assert.deepEqual(tilePaths(dockFile), ['/System/Applications/Mail.app', launcher]);
  assert.equal(plistValue(dockFile, ':persistent-apps:1:tile-type'), 'file-tile');
});

test('M13: declining the first-install risk notice installs nothing', async () => {
  const { app } = setup();
  const d = deps({ app, answers: [false] });
  const r = await install({ interactive: true }, d.deps);
  assert.deepEqual(r, { code: 1, result: 'cancelled' });
  assert.equal(fs.existsSync(paths().root), false);
  assert.deepEqual(findInstalledLaunchers(), []);
});

test('INST-05 / INST-01: no Codex, old Node and other systems give distinct results without writing anything', async () => {
  setup();
  for (const [opts, code, result] of [
    [{ app: null }, 4, 'no_app'],
    [{ nodeMajor: 20 }, 2, 'need_node'],
    [{ platform: 'linux' }, 3, 'unsupported_os'],
  ]) {
    const d = deps({ app: null, ...opts, findApp: () => null });
    assert.deepEqual(await install({ interactive: false }, d.deps), { code, result });
    assert.ok(d.out.includes(`INSTALL_RESULT=${result}`));
    assert.equal(fs.existsSync(paths().root), false);
  }
});

test('ports: --port is written; a reinstall keeps the assigned port', async () => {
  const { app } = setup();
  await install({ interactive: false, port: '31234' }, deps({ app }).deps);
  assert.equal(config().debugPort, 31234);
  await install({ interactive: false }, deps({ app }).deps);
  assert.equal(config().debugPort, 31234);
});

test('Codex states after install: debug mode is taken over without restart; normal mode needs a relaunch; --relaunch schedules it', async () => {
  const { app } = setup();
  const d = deps({ app, running: true, debugSession: { port: 9222 } });
  await install({ interactive: false }, d.deps);
  assert.deepEqual(d.calls.started, [{ appPath: app }]);
  assert.ok(d.out.includes('NEEDS_RELAUNCH=no'));
  const d2 = deps({ app, running: true });
  await install({ interactive: false }, d2.deps);
  assert.ok(d2.out.includes('NEEDS_RELAUNCH=yes'));
  assert.deepEqual(d2.calls.started, []);
  const d3 = deps({ app, running: true });
  await install({ interactive: false, relaunch: true, relaunchDelay: '5' }, d3.deps);
  assert.deepEqual(d3.calls.relaunch, [[findInstalledLaunchers()[0], 5]]);
  assert.ok(d3.out.includes('NEEDS_RELAUNCH=no'));
});

test('REG-28 / P2-24: Codex installed in ~/Applications never collides with the launcher name', async () => {
  const { app } = setup({ appDir: paths().launcherDir });
  const d = deps({ app });
  await install({ interactive: false, launcherName: 'Codex' }, d.deps);
  assert.deepEqual(findInstalledLaunchers().map((p) => path.basename(p)), [`Codex · ${NAME}.app`]);
  assert.ok(fs.existsSync(path.join(app, 'Contents', 'Info.plist')), 'the app itself is untouched');
  assert.equal(resolveLauncherName({ cliName: 'Codex', app: { name: 'Codex', path: app } }), `Codex · ${NAME}`);
});

test('launcher name order: --launcher-name > config > recorded launcher > existing launcher > "<App> · SideQuota"', () => {
  reset();
  const app = { name: 'Codex', path: '/Applications/Codex.app' };
  const L = (n) => path.join(paths().launcherDir, `${n}.app`);
  assert.equal(resolveLauncherName({ cliName: 'A', configName: 'B', app }), 'A');
  assert.equal(resolveLauncherName({ configName: 'B', app }), 'B');
  assert.equal(resolveLauncherName({ state: { launcherPath: L('C') }, existing: [L('D'), L('C')], app }), 'C');
  assert.equal(resolveLauncherName({ existing: [L('D')], app }), 'D');
  assert.equal(resolveLauncherName({ app }), `Codex · ${NAME}`);
});

// ---------- upgrade from older names ----------
for (const [era, legacyId, dirIndex] of [['chatgpt-usage-visualizer', LEGACY_LAUNCHER_IDS[0], 0], ['codex-usage-countdown', LEGACY_LAUNCHER_IDS[1], 1]]) {
  test(`acceptance A/D (${era}): old launcher, Dock tile, config and backup migrate; uninstall restores the original tile`, async () => {
    const { app } = setup();
    const oldLauncher = fakeApp(path.join(paths().launcherDir, 'Codex.app'), { id: legacyId, electron: false });
    const dockFile = dockFixture(path.join(tmp('sq-dock-'), 'dock.plist'), ['/System/Applications/Mail.app', oldLauncher]);
    const io = fixtureDockIO(dockFile);
    const legacyDir = legacyPaths().dirs[dirIndex];
    writeJson(path.join(legacyDir, 'config.json'), { style: 'hourglass' });
    dockFixture(path.join(legacyDir, 'dock-backup.plist'), ['/System/Applications/Mail.app', app]);
    const d = deps({ app, io, stopped: [{ pid: 4242, legacy: true }] });
    assert.equal((await install({ interactive: false, dock: true }, d.deps)).result, 'ok');

    assert.deepEqual(findInstalledLaunchers(), [oldLauncher], 'same path: the Dock tile keeps working');
    assert.equal(plistValue(path.join(oldLauncher, 'Contents', 'Info.plist'), ':CFBundleIdentifier'), BUNDLE_ID);
    assert.deepEqual(tilePaths(dockFile), ['/System/Applications/Mail.app', oldLauncher]);
    assert.equal(config().style, 'hourglass');
    assert.ok(Number.isInteger(config().debugPort));
    assert.ok(fs.existsSync(paths().dockBackup), 'legacy Dock backup copied');
    assert.ok(fs.existsSync(path.join(legacyDir, 'config.json')), 'old folder left in place');
    assert.ok(d.out.includes(`${MARK.migrate} stopped-legacy-backend pid=4242`));
    assert.ok(d.out.some((l) => l.startsWith(`${MARK.migrate} config`)));

    const u = deps({ app, io });
    await uninstall({}, u.deps);
    assert.deepEqual(tilePaths(dockFile), ['/System/Applications/Mail.app', app]);
    assert.equal(plistValue(dockFile, ':persistent-apps:1:tile-data:file-label'), 'Codex', 'the original tile comes back from the backup');
    assert.deepEqual(findInstalledLaunchers(), []);
  });
}

test('MIG-02: an old launcher under another name is replaced and its Dock tile retargeted, without a second tile', async () => {
  const { app } = setup();
  const oldLauncher = fakeApp(path.join(paths().launcherDir, 'ChatGPT.app'), { id: LEGACY_LAUNCHER_IDS[0], electron: false });
  const dockFile = dockFixture(path.join(tmp('sq-dock-'), 'dock.plist'), [oldLauncher, '/System/Applications/Mail.app']);
  const io = fixtureDockIO(dockFile);
  await install({ interactive: false, dock: true, launcherName: 'Codex Quota' }, deps({ app, io }).deps);
  const newLauncher = path.join(paths().launcherDir, 'Codex Quota.app');
  assert.deepEqual(findInstalledLaunchers(), [newLauncher]);
  assert.deepEqual(tilePaths(dockFile), [newLauncher, '/System/Applications/Mail.app']);
});

test('MIG-04: install stops verified background processes of current and older names (locks and process list)', async () => {
  reset();
  const [legacyLock] = legacyPaths().locks;
  fs.mkdirSync(path.dirname(legacyLock), { recursive: true });
  fs.writeFileSync(legacyLock, String(process.pid));
  const stops = [];
  const r = await stopAllBackends({
    stop: async (pid, opts) => { stops.push([pid, opts]); return pid !== 999; },
    list: () => [{ pid: 555, command: 'node /x/bin/sidequota.js start --with-app' }, { pid: 999, command: 'node /x/bin/codex-usage.js start' }],
  });
  assert.deepEqual(stops.map((s) => s[0]), [process.pid, 555, 999]);
  assert.deepEqual(r, [{ pid: process.pid, legacy: true }, { pid: 555, legacy: false }]);
});

// ---------- uninstall ----------
test('REG-25 / M16: uninstall stops the background process, restores the Dock, removes launchers, keeps config and log', async () => {
  const { app } = setup();
  const dockFile = dockFixture(path.join(tmp('sq-dock-'), 'dock.plist'), [app]);
  const io = fixtureDockIO(dockFile);
  await install({ interactive: false, dock: true }, deps({ app, io }).deps);
  fs.mkdirSync(path.dirname(paths().log), { recursive: true });
  fs.writeFileSync(paths().log, 'log');
  const u = deps({ app, io, stopped: [{ pid: 1234, legacy: false }] });
  assert.deepEqual(await uninstall({}, u.deps), { code: 0 });
  assert.deepEqual(tilePaths(dockFile), [app]);
  assert.deepEqual(findInstalledLaunchers(), []);
  assert.equal(readInstallState(), null);
  assert.ok(fs.existsSync(paths().config) && fs.existsSync(paths().log));
  assert.ok(u.out.includes('UNINSTALL_RESULT=ok'));
  assert.ok(u.text().includes('npm rm -g sidequota'));
  assert.equal(u.calls.evaluated.length, 0, 'Codex not reachable: nothing evaluated');
});

test('REG-18 / P2-13: uninstall restores the app recorded at install time, not the first configured name', async () => {
  const appDir = tmp('sq-apps-');
  const { app: codex } = setup({ appName: 'Codex', appDir });
  const chatgpt = fakeApp(path.join(appDir, 'ChatGPT.app'));
  const dockFile = dockFixture(path.join(tmp('sq-dock-'), 'dock.plist'), [chatgpt, codex]);
  const io = fixtureDockIO(dockFile);
  await install({ interactive: false, dock: true, app: 'Codex' }, deps({ app: codex, io }).deps);
  const [launcher] = findInstalledLaunchers();
  assert.deepEqual(tilePaths(dockFile), [chatgpt, launcher]);
  // Without --app, name order would find ChatGPT first.
  await uninstall({}, deps({ app: chatgpt, io }).deps);
  assert.deepEqual(tilePaths(dockFile), [chatgpt, codex]);
});

test('REG-02 / M16: with Codex reachable, widgets and our storage keys are removed and the open port is reported', async () => {
  const { app } = setup();
  await install({ interactive: false }, deps({ app }).deps);
  const u = deps({ app, debugSession: { port: 9222 } });
  await uninstall({}, u.deps);
  assert.equal(u.calls.evaluated.length, 1);
  assert.equal(u.calls.evaluated[0].port, 9222);
  assert.match(u.calls.evaluated[0].expr, /destroy\(\)/);
  assert.match(u.calls.evaluated[0].expr, /"sidequota:"/);
  assert.match(u.calls.evaluated[0].expr, /"chatgpt-usage-visualizer:"/);
  assert.ok(u.text().includes('9222'), 'P1-2: the user is told the port stays open until Codex quits');
});

test('uninstall --purge removes ~/.sidequota and logs, never follows a symlinked ~/.sidequota, and protects the running clone', async () => {
  const { app } = setup();
  await install({ interactive: false }, deps({ app }).deps);
  fs.mkdirSync(path.dirname(paths().log), { recursive: true });
  fs.writeFileSync(paths().log, 'log');
  fs.writeFileSync(`${paths().log}.1`, 'log');
  const u = deps({ app });
  await uninstall({ purge: true }, u.deps);
  for (const p of [paths().root, paths().log, `${paths().log}.1`]) assert.equal(fs.existsSync(p), false);
  assert.deepEqual(u.calls.purge, [{ keep: [PACKAGE_ROOT] }]);

  const elsewhere = tmp('sq-elsewhere-');
  fs.writeFileSync(path.join(elsewhere, 'keep.txt'), 'x');
  fs.symlinkSync(elsewhere, paths().root);
  await uninstall({ purge: true }, deps({ app }).deps);
  assert.ok(fs.existsSync(path.join(elsewhere, 'keep.txt')));
});

test('M-UNI-3: uninstall without an installation reports that nothing was installed', async () => {
  const { app } = setup();
  const u = deps({ app });
  await uninstall({}, u.deps);
  assert.ok(u.out.includes('UNINSTALL_RESULT=ok'));
});

// ---------- Node path and launcher contents (P1-4, PORT-09, INST-04) ----------
test('REG-04 / INST-02: the recorded Node is the stable PATH entry, never the versioned real path', () => {
  const execPath = '/opt/homebrew/Cellar/node/24.1.0/bin/node';
  const exec = (set) => (p) => set.includes(p);
  assert.deepEqual(stableNodePath({ env: { PATH: '/usr/bin:/opt/homebrew/bin' }, execPath, isExec: exec(['/opt/homebrew/bin/node']) }), { path: '/opt/homebrew/bin/node', versioned: false });
  assert.deepEqual(stableNodePath({ env: { PATH: '/usr/bin' }, execPath, isExec: exec(['/usr/local/bin/node']) }), { path: '/usr/local/bin/node', versioned: false });
  const nvm = '/synthetic/.nvm/versions/node/v22.11.0/bin';
  assert.deepEqual(stableNodePath({ env: { PATH: `${nvm}:/opt/homebrew/bin` }, execPath, isExec: exec([`${nvm}/node`]) }), { path: `${nvm}/node`, versioned: true });
  assert.deepEqual(stableNodePath({ env: { PATH: '' }, execPath, isExec: () => false }), { path: execPath, versioned: true });
});

test('PORT-09 / REG-04: the launcher script has no port, looks Node up at every launch and checks its major version', () => {
  const s = launcherScript({ appPath: '/Applications/Codex.app', nodePath: '/synthetic/.nvm/versions/node/v22.11.0/bin/node' });
  assert.doesNotMatch(s, /remote-debugging|--port/);
  const order = ['/synthetic/.nvm/versions/node/v22.11.0/bin/node', '/opt/homebrew/bin/node', '/usr/local/bin/node'].map((p) => s.indexOf(`'${p}'`));
  assert.ok(order.every((i) => i > 0) && order[0] < order[1] && order[1] < order[2], 'recorded path, then Homebrew (both chip types)');
  assert.match(s, /command -v node/, 'then the login shell');
  assert.match(s, />= 22 \?/, 'major version check');
  assert.match(s, /\.sidequota\/runtime\/bin\/sidequota\.js/);
  assert.match(s, /display alert/);
  assert.match(s, /npx -y sidequota@latest install/, 'the alert gives a repair command');
  assert.equal(spawnSync('/bin/bash', ['-n'], { input: s }).status, 0, 'valid bash');
});

test('INST-04: app paths with spaces, quotes and Chinese survive quoting in the launcher script and plist', () => {
  const appPath = `/Applications/我的 "工具" it's/Co dex.app`;
  const s = launcherScript({ appPath, nodePath: '/opt/homebrew/bin/node' });
  const line = s.split('\n').find((l) => l.startsWith('APP='));
  const r = spawnSync('/bin/bash', ['-c', `${line}\nprintf '%s' "$APP"`], { encoding: 'utf8' });
  assert.equal(r.stdout, appPath);
  const plist = launcherPlist({ name: 'A & <B> "C"', appPath, hasIcon: false });
  const file = path.join(tmp('sq-plist-'), 'Info.plist');
  fs.writeFileSync(file, plist);
  assert.equal(plistValue(file, ':CFBundleName'), 'A & <B> "C"');
  assert.equal(plistValue(file, ':SideQuotaAppPath'), appPath);
});

test('VER-06: launchers from older versions are reported as outdated', () => {
  reset();
  const dir = paths().launcherDir;
  const current = fakeApp(path.join(dir, 'New.app'), { id: BUNDLE_ID, electron: false, extra: { SideQuotaVersion: '0.9.0', SideQuotaAppPath: '/Applications/Codex.app' } });
  const legacy = fakeApp(path.join(dir, 'Old.app'), { id: LEGACY_LAUNCHER_IDS[0], electron: false });
  assert.deepEqual(readLauncherInfo(current), { version: '0.9.0', appPath: '/Applications/Codex.app', current: true });
  assert.deepEqual(readLauncherInfo(legacy), { version: null, appPath: null, current: false });
});

test('launcher icon: badge, then plain fallback, then none; a failure never blocks the launcher', () => {
  reset();
  const app = { name: 'Codex', path: fakeApp(path.join(tmp('sq-apps-'), 'Codex.app')) };
  const run = () => ({ status: 0 });
  // makeIcon succeeds only for the variants listed (badge: true / false) and writes the .icns.
  const icons = (...ok) => (o) => { if (!ok.includes(o.badge)) return false; fs.writeFileSync(o.outIcns, 'icns'); return true; };
  let r = installLauncherApp({ app, name: 'L1', nodePath: '/n', run, makeIcon: icons(true, false), plainCopy: () => false });
  assert.equal(r.icon, 'badge');
  r = installLauncherApp({ app, name: 'L1', nodePath: '/n', run, makeIcon: icons(false), plainCopy: () => false });
  assert.equal(r.icon, 'plain');
  r = installLauncherApp({ app, name: 'L1', nodePath: '/n', plainIcon: true, run, makeIcon: (o) => { assert.equal(o.badge, false, '--plain-icon skips the badge'); return false; }, plainCopy: () => false });
  assert.equal(r.icon, 'none');
  assert.equal(plistValue(path.join(r.path, 'Contents', 'Info.plist'), ':CFBundleIconFile'), null);
  assert.equal(fs.readdirSync(paths().launcherDir).filter((n) => n.includes('staging')).length, 0, 'no staging folder left behind');
});

test('copyRuntime swaps the runtime atomically and rejects an incomplete package', () => {
  reset();
  const to = paths().runtime;
  assert.equal(copyRuntime({ from: PACKAGE_ROOT, to }), 'copied');
  fs.writeFileSync(path.join(to, 'marker'), 'old');
  const bad = tmp('sq-bad-');
  writeJson(path.join(bad, 'package.json'), { name: 'something-else' });
  assert.throws(() => copyRuntime({ from: bad, to }));
  assert.ok(fs.existsSync(path.join(to, 'marker')), 'the previous runtime is kept on failure');
  assert.equal(copyRuntime({ from: PACKAGE_ROOT, to }), 'copied');
  assert.equal(fs.existsSync(path.join(to, 'marker')), false);
  for (const entry of ['bin', 'src', 'config', 'package.json', 'LICENSE']) assert.ok(fs.existsSync(path.join(to, entry)), entry);
  assert.equal(fs.existsSync(path.join(to, 'test')), false);
  assert.equal(fs.readdirSync(path.dirname(to)).filter((n) => n.startsWith('runtime.')).length, 0, 'no staging left');
});
