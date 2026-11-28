// Command implementations: start (background process), relaunch, doctor.
// install / uninstall live in src/install.js, update in src/update.js.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import { buildConfig, sleep } from './cli.js';
import { hasAssignedPort, updateUserConfig } from './config.js';
import { findApp, isRunning, getAppPids } from './app.js';
import { findCodexBin, AppServerClient } from './appServer.js';
import { UsageSync } from './sync.js';
import { UsageInsights } from './insights.js';
import { Injector, isPortOpen, probeDebugPort, evaluateInMainWindows, STATUS_EXPRESSION } from './cdp.js';
import { launchWithPort, quitApp, findInstalledLaunchers, readLauncherInfo, relaunchLater } from './launcher.js';
import { codexBusy, askDialog, notify } from './busy.js';
import { readLatestFromSessions } from './sessions.js';
import { toDisplayWindows } from './normalize.js';
import { acquireLock, releaseLock, readLock, isAlive, isBackendPid, stopBackend } from './lock.js';
import { appDebugPorts, listeners, nonLoopbackListeners, pickFreePort, codexDebugSession, portOccupant } from './port.js';
import { ensureDebugApp, waitUntilIdle, Monitor, runLoop, acquireRunLock, throttle, CANCELLED, NOT_ATTACHED, SessionInsightsTrigger } from './lifecycle.js';
import { createLogger, MARK } from './log.js';
import { PACKAGE_ROOT, PAGE_CONFIG, paths, tildify } from './paths.js';
import { VERSION, compareVersions } from './version.js';
import { t, getLocale, normalizeLocale } from './i18n.js';
import { readInstallState } from './install.js';
import { maybeCheckForUpdate, readUpdateState } from './update.js';

const WIDGET_FILES = ['widgetStrings.js', 'insightsView.js', 'widget.js'];
const MANUAL_REFRESH_MIN_MS = 10000;

// Injected script: config prefix + page files that exist (strings, insights view, widget).
export function widgetSource(cfg, { dir = path.join(PACKAGE_ROOT, 'src') } = {}) {
  const minRefresh = Number.isFinite(cfg.insights?.minRefreshMs) ? cfg.insights.minRefreshMs : 30000;
  const locale = cfg.locale === 'auto' || !cfg.locale ? 'auto' : normalizeLocale(cfg.locale) || 'auto';
  const injectCfg = {
    mount: cfg.mount, thresholds: cfg.thresholds, staleAfterSec: cfg.staleAfterSec, style: cfg.style,
    timeDisplay: cfg.timeDisplay, insightsRefreshMs: Math.min(2147483647, Math.max(30000, minRefresh)),
    locale, version: VERSION,
  };
  // Display preferences the widget reads from its config. Passed only when the user's config sets
  // them (booleans or strings; the widget validates the values), so its own defaults apply otherwise.
  for (const key of ['today', 'pace', 'density']) {
    if (typeof cfg[key] === 'boolean' || typeof cfg[key] === 'string') injectCfg[key] = cfg[key];
  }
  const parts = WIDGET_FILES.map((f) => path.join(dir, f)).filter((f) => fs.existsSync(f)).map((f) => fs.readFileSync(f, 'utf8'));
  return [`window.${PAGE_CONFIG} = ${JSON.stringify(injectCfg)};`, ...parts].join('\n');
}

async function confirm(question, { yes = false } = {}) {
  if (yes) return true;
  if (!process.stdin.isTTY) return false;
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    const a = (await rl.question(`${question} (y/N) `)).trim().toLowerCase();
    return a === 'y' || a === 'yes';
  } finally {
    rl.close();
  }
}

const openApp = (app) => { if (app) spawnSync('/usr/bin/open', ['-a', app.path]); };

function persistPort(port) {
  updateUserConfig({ debugPort: port });
}

// Another program holding the debug port; Codex's own processes never count (QA-09).
const codexPids = (app) => (app ? [...(getAppPids(app.path) || []), ...(appDebugPorts(app.path) || []).map((x) => x.pid)] : []);
const occupant = (port, app) => portOccupant(port, { ownPids: codexPids(app) });

function sessionsDirExists(dir) {
  try { return fs.statSync(dir).isDirectory(); } catch { return false; }
}

// The background services wired together: rate-limit sync (app-server, then session logs),
// local insights and the page injector. start() uses this; tests run the same composition
// against a fake debugger without launching anything.
export function createServices({ cfg, port, codexBin, log, debug = false, connect }) {
  let injector;
  const insights = new UsageInsights({
    sessionsDir: cfg.sessionsDir, ...(cfg.insights || {}),
    minRefreshMs: Math.max(30000, Number.isFinite(cfg.insights?.minRefreshMs) ? cfg.insights.minRefreshMs : 30000),
  });
  const sync = new UsageSync({ cfg, codexBin, log, debug, isFocused: () => (injector ? injector.anyFocused() : Promise.resolve(true)) });
  const insightsTrigger = new SessionInsightsTrigger({ refresh: () => insights.refresh().catch(() => {}) });
  // The page may call the refresh binding in a loop: at most one manual refresh per 10 s (P2-8).
  const manualRefresh = throttle(() => sync.refresh('manual'), MANUAL_REFRESH_MIN_MS);
  injector = new Injector({
    port,
    filter: cfg.targetFilter,
    widgetSource: widgetSource(cfg),
    getPayload: () => ({ ...sync.payload(), insights: insights.payload() }),
    log,
    onRefresh: manualRefresh,
    onInsights: () => { insightsTrigger.requested(); insights.refresh().catch(() => {}); },
    connect,
  });
  sync.on('change', () => injector.pushAll());
  insights.on('change', () => injector.pushAll());
  sync.on('sessions', () => insightsTrigger.sessionsChanged());
  return { injector, sync, insights, insightsTrigger };
}

// ---------------------------------------------------------------------------------------------
// start: the background process (launched by the launcher with --with-app)
// overrides: system-facing steps of the early phase (tests replace them; see REG-23).
export async function start(parsed, overrides = {}) {
  const sys = { findApp, openApp, notify, pickFreePort, persistPort, acquireLock, ...overrides };
  const cfg = buildConfig(parsed);
  const P = paths();
  const log = overrides.log || createLogger({ file: parsed.opt('log-file') || null });
  const withApp = parsed.flag('with-app');
  const attach = parsed.flag('attach');
  const install = readInstallState();
  const locateApp = () => sys.findApp(cfg.appNames, { appPath: parsed.opt('app-path') || (parsed.opt('app') ? null : install?.appPath) });
  log(`${MARK.started} v${VERSION} pid=${process.pid} locale=${getLocale()}`);

  // Any failure before Codex is open still opens Codex normally and tells the user why the
  // widget did not start: a Dock click must never do nothing (P2-19).
  const fallbackOpen = (message) => {
    if (!withApp || attach) return;
    try { sys.openApp(locateApp()); } catch {}
    try { sys.notify(t('dlg.title'), message); } catch {}
  };

  let lock;
  try {
    if (!hasAssignedPort(cfg)) {
      cfg.debugPort = await sys.pickFreePort();
      sys.persistPort(cfg.debugPort);
      log(`${MARK.portSwitched} port=${cfg.debugPort} (first run)`);
    }
    lock = await acquireRunLock({
      withApp,
      deps: {
        acquire: () => sys.acquireLock(P.lock),
        lockCreatedAt: () => readLock(P.lock)?.createdAt ?? null,
        findApp: locateApp,
        debugSession: (app) => codexDebugSession(app, cfg.targetFilter),
        isRunning,
        stopBackend,
        sleep,
      },
    });
  } catch (e) {
    fallbackOpen(t('notify.startFailed', { reason: e.message }));
    throw e;
  }
  if (!lock.acquired) {
    // Already running (or waiting for tasks): just bring Codex to the front.
    if (withApp && !attach) sys.openApp(locateApp());
    log(t('log.alreadyRunning'));
    return;
  }

  let result;
  try {
    result = await ensureDebugApp(cfg, { withApp, attach }, {
      log,
      findApp: locateApp,
      isRunning,
      appDebugPorts,
      probe: (port) => probeDebugPort(port, cfg.targetFilter),
      listeners: (port) => listeners(port),
      occupant,
      pickFreePort: sys.pickFreePort,
      persistPort: sys.persistPort,
      codexBusy,
      askDialog,
      notify: sys.notify,
      waitUntilIdle: (app, c) => waitUntilIdle(app, c, { isRunning, codexBusy, log, sleep }),
      quitApp,
      launchWithPort: (app, port) => launchWithPort(app, port, {
        probe: (p) => probeDebugPort(p, cfg.targetFilter),
        occupant: (p) => occupant(p, app),
      }),
      openApp: sys.openApp,
      confirm: (q) => confirm(q, { yes: parsed.flag('yes') }),
    });
  } catch (e) {
    releaseLock(P.lock);
    fallbackOpen(t('notify.startFailed', { reason: e.message }));
    throw e;
  }
  if (result === CANCELLED || result === NOT_ATTACHED) {
    releaseLock(P.lock);
    log(result === CANCELLED ? t('log.notRestarted') : t('log.notAttached'));
    return;
  }
  const { app, port } = result;
  const codexBin = findCodexBin(cfg, app && app.path);
  if (!codexBin) log(t('log.noCodexBin'));
  if (!sessionsDirExists(cfg.sessionsDir)) log(t('log.noSessionsDir', { dir: cfg.sessionsDir }));

  const { injector, sync, insights, insightsTrigger } = createServices({ cfg, port, codexBin, log, debug: parsed.flag('debug') });

  let stopLoop = () => {};
  let shuttingDown = false;
  const shutdown = async (kind) => {
    if (shuttingDown) return;
    shuttingDown = true;
    stopLoop();
    insightsTrigger.stop();
    sync.stop();
    insights.stop();
    await injector.removeAll().catch(() => {});
    releaseLock(P.lock);
    if (kind === 'reopened') log(t('log.reopened'));
    // The debug port stays open until Codex quits; say so honestly (P1-2).
    if (kind !== 'quit' && app && (appDebugPorts(app.path) || []).length) log(t('log.portStillOpen'));
    log(`${MARK.stopped} reason=${kind}`);
    process.exit(kind === 'error' ? 1 : 0);
  };
  process.on('SIGINT', () => shutdown('signal'));
  process.on('SIGTERM', () => shutdown('signal'));
  process.on('uncaughtException', (e) => { log(`${MARK.fatal} ${e?.stack || e}`); shutdown('error'); });
  process.on('unhandledRejection', (e) => { log(`${MARK.fatal} ${e?.stack || e}`); shutdown('error'); });

  await sync.start();
  const monitor = new Monitor({
    app, port, withApp,
    deps: { isPortOpen, getAppPids, injector, sync, log, notify, shutdown },
  });
  await monitor.tick();
  stopLoop = runLoop(monitor, { onError: (e) => log(`loop error: ${e.message}`) });
  log(`${MARK.running} port=${port} ${withApp ? t('log.runningWithApp') : t('log.runningForeground')}`);
  maybeCheckForUpdate(cfg, { log }).catch(() => {});
}

// ---------------------------------------------------------------------------------------------
export async function relaunch(parsed) {
  const sec = Number(parsed.opt('delay') ?? 15);
  const state = readInstallState();
  const launchers = findInstalledLaunchers();
  const launcher = launchers.find((p) => p === state?.launcherPath) || launchers[0];
  if (!launcher) throw new Error(t('err.noLauncher'));
  relaunchLater(launcher, sec);
  console.log(t('cli.relaunchScheduled', { sec }));
  console.log('RELAUNCH_RESULT=scheduled');
}

// ---------------------------------------------------------------------------------------------
// Mount line for doctor from the widgets' status() (older widgets report no `shown`).
// Mounted but nothing rendered means the space-based tier hid the widget (PRD 6.1).
export function mountReport(list) {
  const invalidSelectors = Math.max(0, ...list.map((s) => Number(s.invalidSelectors) || 0));
  if (!list.length) return { ok: null, key: 'doc.noWidget', invalidSelectors };
  if (list.some((s) => s.mounted && s.shown !== false)) return { ok: true, key: 'doc.mounted', invalidSelectors };
  if (list.some((s) => s.mounted || s.anchorFound)) return { ok: false, key: 'doc.mountSpace', invalidSelectors };
  return { ok: false, key: 'doc.mountMissing', invalidSelectors };
}

const describe = (snap) =>toDisplayWindows(snap).map((w) => t('cli.windowLeft', { label: w.label, pct: Math.round(100 - w.usedPercent) })).join(t('cli.listSep')) || t('cli.noWindows');

// overrides: every system-facing lookup (tests run doctor against fakes in a sandbox HOME).
export async function doctor(parsed, overrides = {}) {
  const d = {
    out: (line) => console.log(line), findApp, findCodexBin, createClient: (bin, opts) => new AppServerClient(bin, opts),
    readLatestFromSessions, codexDebugSession, probeDebugPort, listeners, evaluateInMainWindows,
    backendAlive: (lock) => isAlive(lock.pid) && isBackendPid(lock.pid, { notAfter: lock.createdAt }),
    findInstalledLaunchers, readLauncherInfo, ...overrides,
  };
  const cfg = buildConfig(parsed);
  const P = paths();
  const ok = (b, m) => d.out(`${b === null ? '·' : b ? '✓' : '✗'} ${tildify(m)}`);
  const major = Number(process.versions.node.split('.')[0]);
  d.out(`SideQuota ${VERSION}`);
  ok(major >= 22, t('doc.node', { version: process.versions.node, path: process.execPath }));
  ok(process.platform === 'darwin', t('doc.os', { platform: process.platform }));
  const state = readInstallState();
  const app = d.findApp(cfg.appNames, { appPath: parsed.opt('app') ? null : state?.appPath });
  ok(!!app, app ? t('doc.app', { path: app.path }) : t('doc.noApp', { names: cfg.appNames.join(', ') }));
  const bin = d.findCodexBin(cfg, app && app.path);
  ok(!!bin, bin ? t('doc.codexBin', { path: bin }) : t('doc.noCodexBin'));
  if (bin) {
    const c = d.createClient(bin, { debug: parsed.flag('debug') });
    try {
      await c.start();
      ok(true, t('doc.appServerOk', { summary: describe(await c.readRateLimits()) }));
    } catch (e) {
      ok(false, t('doc.appServerFail', { reason: e.message }));
    } finally {
      c.stop();
    }
  }
  const fb = d.readLatestFromSessions(cfg.sessionsDir);
  ok(fb ? true : null, fb ? t('doc.sessions', { summary: describe(fb.snapshot) }) : t('doc.noSessions', { dir: cfg.sessionsDir }));

  // Debug port: number, open, listening address, owner, Codex or not.
  const port = hasAssignedPort(cfg) ? cfg.debugPort : null;
  const running = app ? await d.codexDebugSession(app, cfg.targetFilter) : null;
  if (!port) ok(null, t('doc.portUnassigned'));
  const checkPort = running?.port ?? port;
  if (checkPort) {
    const pr = await d.probeDebugPort(checkPort, cfg.targetFilter);
    const rows = d.listeners(checkPort);
    const addrs = rows ? [...new Set(rows.map((r) => r.address))].join(', ') || '-' : t('doc.unknown');
    const owners = rows ? [...new Set(rows.map((r) => `${r.command || '?'}(${r.pid})`))].join(', ') || '-' : t('doc.unknown');
    const bad = nonLoopbackListeners(rows);
    ok(pr.open ? pr.codex && !bad.length : null, t('doc.port', {
      port: checkPort,
      state: pr.open ? t('doc.portOpen') : t('doc.portClosed'),
      owner: pr.open ? (pr.codex ? t('doc.portCodex') : t('doc.portForeign')) : '-',
      addrs, owners,
    }));
    if (bad.length) ok(false, t('doc.nonLoopback'));
    if (running && port && running.port !== port) ok(null, t('doc.portTakeover', { port: running.port, configured: port }));
    if (pr.open && pr.codex) {
      const st = await d.evaluateInMainWindows(checkPort, cfg.targetFilter, STATUS_EXPRESSION);
      const list = (st || []).map((r) => r.value).filter(Boolean);
      const m = mountReport(list);
      ok(m.ok, t(m.key));
      if (m.invalidSelectors) ok(false, t('doc.badSelectors', { count: m.invalidSelectors }));
    }
  }
  ok(null, t('doc.securityNote'));

  // Background process and launcher.
  const lock = readLock(P.lock);
  const alive = lock && d.backendAlive(lock);
  ok(null, alive ? t('doc.backendRunning', { pid: lock.pid }) : t('doc.backendStopped'));
  const launchers = d.findInstalledLaunchers();
  if (!launchers.length) ok(null, t('doc.notInstalled'));
  for (const l of launchers) {
    const info = d.readLauncherInfo(l);
    const outdated = !info.current || !info.version || compareVersions(info.version, VERSION) !== 0;
    ok(!outdated, outdated ? t('doc.launcherOutdated', { path: l, version: info.version || '-' }) : t('doc.launcher', { path: l, version: info.version }));
  }
  if (state?.nodePath) ok(null, t('doc.launcherNode', { path: state.nodePath }));
  const upd = readUpdateState();
  if (upd?.latest && compareVersions(upd.latest, VERSION) > 0) ok(null, t('doc.updateAvailable', { latest: upd.latest }));
  d.out(`\n${t('doc.paths', { config: tildify(P.config), log: tildify(P.log) })}`);
}
