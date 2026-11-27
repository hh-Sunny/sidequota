// install / uninstall, including migration from older names (PRD 4.4).
// Every system-level step is a dependency so tests can run against a temporary HOME.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline/promises';
import { findApp, isRunning } from './app.js';
import { hasAssignedPort, loadConfig, updateUserConfig } from './config.js';
import { dockInstall, dockRestore, dockStatus, systemDockIO } from './dock.js';
import { evaluateInMainWindows, DESTROY_EXPRESSION } from './cdp.js';
import { installLauncherApp, findInstalledLaunchers, uninstallLauncherApp, readLauncherInfo, relaunchLater } from './launcher.js';
import { cleanupLegacyMenubar, legacyPaths, legacyLeftovers, migrateConfig, migrateDockBackup, purgeLegacy, LEGACY_STORAGE_PREFIXES } from './legacy.js';
import { findBackendProcesses, isAlive, readLock, stopBackend } from './lock.js';
import { MARK, rotateIfNeeded } from './log.js';
import { codexDebugSession, pickFreePort } from './port.js';
import { NAME, PACKAGE_ROOT, STORAGE_PREFIX, paths, tildify } from './paths.js';
import { VERSION, PACKAGE_NAME, minNodeMajor } from './version.js';
import { t } from './i18n.js';

// ---------- install state (records what install did, so uninstall/update undo exactly that) ----------
export function readInstallState(file = paths().installState) {
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    return data && typeof data === 'object' && !Array.isArray(data) ? data : null;
  } catch {
    return null;
  }
}

export function writeInstallState(data, file = paths().installState) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n');
}

// ---------- Node path ----------
const VERSIONED_NODE = /\/(?:\.nvm|\.fnm|\.volta|\.asdf|\.local\/share\/(?:fnm|mise)|\.local\/state\/fnm_multishells|mise\/installs|n\/versions|Cellar)\/|\/v?\d+\.\d+\.\d+\//;
const isExecutable = (p) => { try { fs.accessSync(p, fs.constants.X_OK); return fs.statSync(p).isFile(); } catch { return false; } };

// The node to record in the launcher: the PATH entry itself (a stable symlink such as
// /opt/homebrew/bin/node), never process.execPath, which resolves into a versioned folder.
export function stableNodePath({ env = process.env, execPath = process.execPath, isExec = isExecutable } = {}) {
  for (const dir of String(env.PATH || '').split(':')) {
    if (!dir || !dir.startsWith('/')) continue;
    const p = path.join(dir, 'node');
    if (isExec(p)) return { path: p, versioned: VERSIONED_NODE.test(p) };
  }
  for (const p of ['/opt/homebrew/bin/node', '/usr/local/bin/node']) if (isExec(p)) return { path: p, versioned: false };
  return { path: execPath, versioned: VERSIONED_NODE.test(execPath) };
}

// ---------- runtime copy ----------
const RUNTIME_ENTRIES = ['bin', 'src', 'config', 'package.json', 'LICENSE'];

// Copies the files needed at runtime into ~/.sidequota/runtime and swaps them in atomically,
// so the launcher never depends on where the package was cloned or cached.
export function copyRuntime({ from = PACKAGE_ROOT, to = paths().runtime } = {}) {
  if (path.resolve(from) === path.resolve(to)) return 'same';
  const staging = `${to}.new-${process.pid}`;
  const old = `${to}.old-${process.pid}`;
  fs.rmSync(staging, { recursive: true, force: true });
  fs.mkdirSync(staging, { recursive: true });
  try {
    for (const entry of RUNTIME_ENTRIES) {
      const src = path.join(from, entry);
      if (!fs.existsSync(src)) continue;
      fs.cpSync(src, path.join(staging, entry), { recursive: true, filter: (p) => path.basename(p) !== '.DS_Store' });
    }
    const pkg = JSON.parse(fs.readFileSync(path.join(staging, 'package.json'), 'utf8'));
    if (pkg.name !== PACKAGE_NAME || !fs.existsSync(path.join(staging, 'bin', 'sidequota.js'))) throw new Error('incomplete package');
    if (fs.existsSync(to)) fs.renameSync(to, old);
    try {
      fs.renameSync(staging, to);
    } catch (e) {
      if (fs.existsSync(old)) fs.renameSync(old, to);
      throw e;
    }
    fs.rmSync(old, { recursive: true, force: true });
    return 'copied';
  } finally {
    fs.rmSync(staging, { recursive: true, force: true });
  }
}

// ---------- launcher name (DESIGN section 15, option A) ----------
// Explicit name > config > the existing launcher's name (upgrade in place: same path, the Dock
// tile keeps working) > "<App> · SideQuota" (distinguishable in Spotlight and the Dock).
export function resolveLauncherName({ cliName, configName, state, existing = [], app }) {
  const fallback = `${app.name} · ${NAME}`;
  let name = cliName || configName;
  if (!name && state?.launcherPath && existing.includes(state.launcherPath)) name = path.basename(state.launcherPath, '.app');
  if (!name && existing.length) name = path.basename(existing[0], '.app');
  if (!name) name = fallback;
  // The original app lives in ~/Applications under the same name: never collide with it (P2-24).
  if (path.resolve(path.join(paths().launcherDir, `${name}.app`)) === path.resolve(app.path)) name = fallback;
  return name;
}

// ---------- background processes ----------
// Stops every verified background process of ours, current and older names. Returns [{ pid, legacy }].
export async function stopAllBackends({ home = os.homedir(), stop = stopBackend, list = findBackendProcesses } = {}) {
  const found = new Map();
  const locks = [{ file: paths(home).lock, legacy: false }, ...legacyPaths(home).locks.map((file) => ({ file, legacy: true }))];
  for (const { file, legacy } of locks) {
    const l = readLock(file);
    if (l && isAlive(l.pid)) found.set(l.pid, { legacy, notAfter: l.createdAt });
  }
  for (const p of list()) if (!found.has(p.pid)) found.set(p.pid, { legacy: !/\/sidequota\.js\s/.test(p.command), notAfter: null });
  const stopped = [];
  for (const [pid, info] of found) if (await stop(pid, { notAfter: info.notAfter })) stopped.push({ pid, legacy: info.legacy });
  return stopped;
}

// Starts the background process detached, attaching only to a Codex that already runs with a
// debugger (never launches or restarts Codex).
export function spawnBackend({ nodePath = process.execPath, appPath } = {}) {
  const P = paths();
  fs.mkdirSync(path.dirname(P.log), { recursive: true });
  rotateIfNeeded(P.log);
  const fd = fs.openSync(P.log, 'a');
  try {
    const args = [P.runtimeEntry, 'start', '--yes', '--with-app', '--attach', '--log-file', P.log];
    if (appPath) args.push('--app-path', appPath);
    const child = spawn(nodePath, args, { detached: true, stdio: ['ignore', fd, fd], cwd: P.home });
    child.unref();
    return child.pid;
  } finally {
    fs.closeSync(fd);
  }
}

async function askYesNo(question, defaultYes) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    const a = (await rl.question(`${question} ${defaultYes ? '(Y/n)' : '(y/N)'} `)).trim().toLowerCase();
    if (!a) return defaultYes;
    return a === 'y' || a === 'yes' || a === '是';
  } finally {
    rl.close();
  }
}

export const isInteractive = () => !!(process.stdin.isTTY && process.stdout.isTTY);

function defaultInstallDeps() {
  return {
    out: (line) => console.log(tildify(line)),
    ask: askYesNo,
    findApp,
    isRunning,
    dockIO: systemDockIO,
    installLauncher: installLauncherApp,
    pickFreePort,
    stopBackends: () => stopAllBackends(),
    startBackend: spawnBackend,
    codexDebug: (app, cfg) => codexDebugSession(app, cfg.targetFilter),
    relaunchLater,
    reveal: (p) => spawnSync('/usr/bin/open', ['-R', p]),
    cleanupLegacyMenubar: () => cleanupLegacyMenubar(),
    platform: process.platform,
    nodeMajor: Number(process.versions.node.split('.')[0]),
    nodePath: stableNodePath(),
    packageRoot: PACKAGE_ROOT,
  };
}

// opts: { app, appPath, port, launcherName, dock (true|false|undefined), relaunch, relaunchDelay,
//         yes, plainIcon, reveal, interactive }
// Returns { code, result } and prints machine-readable INSTALL_RESULT / NEEDS_RELAUNCH lines.
export async function install(opts = {}, overrides = {}) {
  const deps = { ...defaultInstallDeps(), ...overrides };
  const { out } = deps;
  const P = paths();
  const interactive = opts.interactive ?? isInteractive();
  const finish = (code, result, extra = []) => { for (const l of extra) out(l); out(`INSTALL_RESULT=${result}`); return { code, result }; };

  if (deps.platform !== 'darwin') { out(`✗ ${t('inst.unsupportedOs')}`); return finish(3, 'unsupported_os'); }
  if (deps.nodeMajor < minNodeMajor()) { out(`✗ ${t('inst.needNode', { min: minNodeMajor(), version: process.versions.node })}`); return finish(2, 'need_node'); }

  const cfg0 = loadConfig(opts.app ? { appNames: [opts.app] } : {}, { warn: (m) => out(`! ${m}`) });
  const app = deps.findApp(cfg0.appNames, { appPath: opts.appPath || null });
  if (!app) { out(`✗ ${t('err.noApp', { names: cfg0.appNames.join(', ') })}`); return finish(4, 'no_app'); }
  out(`✓ ${t('inst.app', { path: app.path })}`);

  // Risk notice (M13). First install: interactive users confirm explicitly.
  const state = readInstallState();
  const firstInstall = !state;
  out('');
  for (const line of t('inst.risk').split('\n')) out(line);
  out('');
  if (firstInstall && interactive && !opts.yes) {
    if (!(await deps.ask(t('inst.riskConfirm'), false))) { out(t('inst.cancelled')); return finish(1, 'cancelled'); }
  }

  // ---- migration (idempotent; each step logs one line) ----
  const stopped = await deps.stopBackends();
  for (const s of stopped) out(`${MARK.migrate} ${s.legacy ? 'stopped-legacy-backend' : 'stopped-backend'} pid=${s.pid}`);
  const mc = migrateConfig(P.config);
  if (mc.from) out(`${MARK.migrate} config ${tildify(mc.from)} -> ${tildify(P.config)}${mc.debugPortKept ? ' (debugPort kept)' : ''}`);
  if (mc.skipped === 'invalid') out(`! ${t('inst.legacyConfigInvalid', { path: mc.from })}`);
  const mb = migrateDockBackup(P.dockBackup);
  if (mb) out(`${MARK.migrate} dock-backup ${tildify(mb)} -> ${tildify(P.dockBackup)}`);
  if (deps.cleanupLegacyMenubar()) out(`${MARK.migrate} removed-legacy-menubar`);

  // ---- runtime ----
  const copied = copyRuntime({ from: deps.packageRoot, to: P.runtime });
  out(`✓ ${t('inst.runtime', { path: P.runtime })}${copied === 'same' ? '' : ''}`);

  // ---- config: debug port ----
  let port;
  if (opts.port !== undefined) port = Number(opts.port);
  else {
    const cfg = loadConfig({}, { warn: () => {} });
    port = hasAssignedPort(cfg) && cfg.configFile === P.config ? cfg.debugPort : await deps.pickFreePort();
  }
  updateUserConfig({ debugPort: port });
  out(`✓ ${t('inst.port', { port })}`);
  const cfg = loadConfig({}, { warn: () => {} });

  // ---- Node ----
  const node = deps.nodePath;
  out(`✓ ${t('inst.node', { path: node.path })}`);
  if (node.versioned) out(`! ${t('inst.nodeVersioned')}`);

  // ---- launcher ----
  const existing = findInstalledLaunchers();
  const name = resolveLauncherName({ cliName: opts.launcherName, configName: cfg.launcherName, state, existing, app });
  let launcher;
  try {
    launcher = deps.installLauncher({ app, name, nodePath: node.path, plainIcon: !!opts.plainIcon });
  } catch (e) {
    out(`✗ ${e.message}`);
    return finish(1, 'error');
  }
  out(`✓ ${t('inst.launcher', { name: launcher.name, path: launcher.path })}`);
  out(`  ${launcher.icon === 'badge' ? t('inst.iconBadge') : launcher.icon === 'plain' ? t('inst.iconPlain') : t('inst.iconNone')}`);
  for (const old of launcher.removed) out(`${MARK.migrate} replaced-launcher ${tildify(old)}`);

  // ---- Dock (M10): explicit --dock / --no-dock; otherwise ask when interactive ----
  let dock = state?.dock || null;
  if (opts.dock === false) out(`· ${t('inst.dockSkipped')}`);
  else {
    let consent = opts.dock === true;
    if (opts.dock === undefined && interactive) consent = await deps.ask(t('inst.dockAsk', { app: app.name, launcher: launcher.name }), true);
    if (!consent) {
      out(`· ${t('inst.dockManual', { path: launcher.path })}`);
      if (launcher.removed.length) out(`! ${t('inst.dockStaleTile')}`);
    } else {
      try {
        const st = dockStatus({ appPath: app.path, launcherPaths: [launcher.path, ...launcher.removed], io: deps.dockIO });
        let add = false;
        if (!st.hasApp && !st.hasLauncher) add = interactive ? await deps.ask(t('inst.dockAskAdd', { launcher: launcher.name }), true) : false;
        const r = dockInstall({ appPath: app.path, launcherPath: launcher.path, oldPaths: launcher.removed, backupPath: P.dockBackup, add, io: deps.dockIO });
        if (r !== 'missing') dock = r === 'exists' ? (dock || 'exists') : r;
        out(`${r === 'missing' ? '·' : '✓'} ${t(`inst.dock.${r}`, { launcher: launcher.name, path: launcher.path })}`);
      } catch (e) {
        out(`✗ ${t('inst.dockFailed', { reason: e.message })}`);
      }
    }
  }

  writeInstallState({
    version: VERSION, appName: app.name, appPath: app.path, launcherName: launcher.name, launcherPath: launcher.path,
    nodePath: node.path, dock, plainIcon: !!opts.plainIcon, installedAt: state?.installedAt || new Date().toISOString(), updatedAt: new Date().toISOString(),
  });

  // ---- privacy note (M12) ----
  out(`· ${t('inst.privacy')}`);
  const leftovers = legacyLeftovers();
  if (leftovers.length) {
    out(`· ${t('inst.leftovers')}`);
    for (const p of leftovers) out(`    ${tildify(p)}`);
  }

  // ---- background process: take over a Codex already in debug mode, without restarting it ----
  const debugSession = await deps.codexDebug(app, cfg);
  let needsRelaunch = deps.isRunning(app.path) && !debugSession;
  if (debugSession) {
    deps.startBackend({ appPath: app.path });
    out(`✓ ${t('inst.attached', { port: debugSession.port })}`);
    if (debugSession.port !== port) out(`· ${t('inst.portNextLaunch', { port })}`);
  }
  if (opts.relaunch) {
    const sec = Number(opts.relaunchDelay ?? 15);
    deps.relaunchLater(launcher.path, sec);
    out(`✓ ${t('cli.relaunchScheduled', { sec })}`);
    needsRelaunch = false;
  } else if (needsRelaunch) out(`· ${t('inst.needsRelaunch', { app: app.name })}`);
  else if (!debugSession) out(`· ${t('inst.openFromLauncher', { launcher: launcher.name })}`);
  out(`  ${t('inst.logPath', { path: P.log })}`);
  if (opts.reveal) deps.reveal(launcher.path);
  out(`NEEDS_RELAUNCH=${needsRelaunch ? 'yes' : 'no'}`);
  return finish(0, 'ok');
}

// Regenerates the launcher in place (same name, path and app; Dock untouched). Used by update,
// so the launcher's Node lookup and version come from the newly installed runtime.
export function refreshLauncher({ out = (l) => console.log(tildify(l)), installLauncher = installLauncherApp } = {}) {
  const state = readInstallState();
  if (!state?.launcherPath) throw new Error(t('err.noLauncher'));
  const cfg = loadConfig({}, { warn: () => {} });
  const app = findApp(cfg.appNames, { appPath: state.appPath });
  if (!app) throw new Error(t('err.noApp', { names: cfg.appNames.join(', ') }));
  const node = stableNodePath();
  const launcher = installLauncher({ app, name: state.launcherName || path.basename(state.launcherPath, '.app'), nodePath: node.path, plainIcon: !!state.plainIcon });
  writeInstallState({ ...state, version: VERSION, appPath: app.path, launcherPath: launcher.path, nodePath: node.path, updatedAt: new Date().toISOString() });
  out(`✓ ${t('inst.launcher', { name: launcher.name, path: launcher.path })}`);
  out('REFRESH_RESULT=ok');
  return launcher;
}

// ---------- uninstall (M16) ----------
const LOCAL_STORAGE_CLEANUP = `(() => {
  try {
    const prefixes = ${JSON.stringify([STORAGE_PREFIX, ...LEGACY_STORAGE_PREFIXES])};
    Object.keys(localStorage).filter((k) => prefixes.some((p) => k.startsWith(p))).forEach((k) => localStorage.removeItem(k));
  } catch (e) {}
  return true;
})()`;

function defaultUninstallDeps() {
  return {
    out: (line) => console.log(tildify(line)),
    findApp,
    dockIO: systemDockIO,
    stopBackends: () => stopAllBackends(),
    codexDebug: (app, cfg) => codexDebugSession(app, cfg.targetFilter),
    evaluate: (port, filter, expr) => evaluateInMainWindows(port, filter, expr),
    cleanupLegacyMenubar: () => cleanupLegacyMenubar(),
    purgeLegacy: (opts) => purgeLegacy(opts),
    packageRoot: PACKAGE_ROOT,
  };
}

export async function uninstall(opts = {}, overrides = {}) {
  const deps = { ...defaultUninstallDeps(), ...overrides };
  const { out } = deps;
  const P = paths();
  const L = legacyPaths();
  const cfg = loadConfig(opts.app ? { appNames: [opts.app] } : {}, { warn: () => {} });
  const state = readInstallState();
  const launchers = findInstalledLaunchers();
  const recordedApp = state?.appPath || launchers.map((l) => readLauncherInfo(l).appPath).find(Boolean) || null;
  const app = deps.findApp(cfg.appNames, { appPath: recordedApp });

  const stopped = await deps.stopBackends();
  if (stopped.length) out(`✓ ${t('uninst.stopped', { count: stopped.length })}`);

  // Remove widgets and our two preference keys while Codex is reachable.
  const debugSession = app ? await deps.codexDebug(app, cfg) : null;
  if (debugSession) {
    const res = await deps.evaluate(debugSession.port, cfg.targetFilter, `${DESTROY_EXPRESSION};${LOCAL_STORAGE_CLEANUP}`);
    if (res && res.some((r) => !r.error)) out(`✓ ${t('uninst.storageCleared')}`);
    else out(`· ${t('uninst.storageKept')}`);
  } else out(`· ${t('uninst.storageKept')}`);

  // Dock: put the original app back where the launcher was (backup first).
  if (launchers.length) {
    try {
      const appPath = app?.path || recordedApp;
      const r = dockRestore({ appPath, launcherPaths: launchers, backupPaths: [P.dockBackup, ...L.dockBackups], io: deps.dockIO });
      if (r !== 'none') out(`✓ ${t(`uninst.dock.${r}`)}`);
    } catch (e) {
      out(`✗ ${t('inst.dockFailed', { reason: e.message })}`);
    }
  }
  const removed = uninstallLauncherApp();
  for (const p of removed) out(`✓ ${t('uninst.launcherRemoved', { path: p })}`);
  if (deps.cleanupLegacyMenubar()) out(`✓ ${t('uninst.menubarRemoved')}`);
  fs.rmSync(P.installState, { force: true });
  if (!stopped.length && !removed.length) out(`· ${t('uninst.nothing')}`);

  if (opts.purge) {
    const gone = [];
    try {
      const st = fs.lstatSync(P.root);
      if (st.isDirectory() && !st.isSymbolicLink()) { fs.rmSync(P.root, { recursive: true, force: true }); gone.push(P.root); }
    } catch {}
    for (const f of [P.log, `${P.log}.1`]) { try { if (fs.lstatSync(f).isFile()) { fs.rmSync(f); gone.push(f); } } catch {} }
    const legacy = deps.purgeLegacy({ keep: [deps.packageRoot] });
    for (const p of [...gone, ...legacy.removed]) out(`✓ ${t('uninst.purged', { path: p })}`);
    for (const p of legacy.kept) out(`! ${t('uninst.purgeKept', { path: p })}`);
  } else {
    out(`· ${t('uninst.kept', { config: P.config, log: P.log })}`);
  }
  // Honest about the debug port (P1-2): it closes only when Codex quits.
  if (debugSession) out(`! ${t('uninst.portStillOpen', { port: debugSession.port })}`);
  out(`· ${t('uninst.npmHint')}`);
  out('UNINSTALL_RESULT=ok');
  return { code: 0 };
}
