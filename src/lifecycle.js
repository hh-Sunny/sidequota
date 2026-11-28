// Background process lifecycle with injected dependencies (testable without Codex):
// - ensureDebugApp(): find a Codex debugger we may use, or open Codex with one.
// - Monitor: the periodic loop (inject, heartbeat, wake detection, exit detection).
import { MARK } from './log.js';
import { t } from './i18n.js';

export const CANCELLED = Symbol('cancelled');
export const NOT_ATTACHED = Symbol('not-attached');

export const LOOP_MS = 3000;
export const WAKE_GAP_MS = 30000;
export const HEARTBEAT_MS = 30000;
export const STATUS_EVERY_MS = 18000;
export const REOPEN_GRACE_MS = 20000;

// Log suffix naming a program that holds the port without answering as a debugger.
const holderText = (h) => (h ? ` listener=${h.command || 'unknown'}${h.pid ? ` pid=${h.pid}` : ''}` : '');

const restartButtons = (busy) => [
  { key: 'later', label: t('dlg.later') },
  { key: 'now', label: t('dlg.restartNow') },
  ...(busy ? [{ key: 'wait', label: t('dlg.waitIdle') }] : []),
];

// Returns { app, port, takeover } | CANCELLED | NOT_ATTACHED. Throws with a user-facing message.
// deps: findApp, isRunning, appDebugPorts, probe, listeners, occupant, pickFreePort, persistPort,
//       codexBusy, askDialog, notify, waitUntilIdle, quitApp, launchWithPort, openApp, confirm, log
// occupant(port, app) -> { pid, command } | null: another program (not Codex) holding the port.
export async function ensureDebugApp(cfg, { withApp = false, attach = false } = {}, deps) {
  const { log } = deps;
  const app = deps.findApp();
  const codexPorts = (app && deps.appDebugPorts(app.path)) || [];
  const checkLoopback = (port) => {
    const bad = (deps.listeners?.(port) || []).filter((r) => !['127.0.0.1', '[::1]', '::1', 'localhost'].includes(String(r.address).replace(/%.*$/, '')));
    if (bad.length) {
      log(`${MARK.portNonLoopback} port=${port} address=${bad.map((r) => r.address).join(',')}`);
      throw new Error(t('err.nonLoopback', { port }));
    }
  };

  // 1. Codex already runs with a debug port (ours, or an older install's such as 9222):
  //    take over in this session without restarting it.
  if (app) {
    for (const { port } of codexPorts) {
      const pr = await deps.probe(port);
      if (pr.open && pr.codex) {
        checkLoopback(port);
        if (port !== cfg.debugPort) log(`${MARK.takeover} port=${port}`);
        return { app, port, takeover: port !== cfg.debugPort };
      }
    }
  }

  // 2. The configured port: use it only if Codex answers there. Another debugger answering, or
  //    another program holding it without answering (QA-09), means Codex cannot use it: an
  //    explicit --port is refused, a configured one is replaced and saved.
  let port = cfg.debugPort;
  const pr = await deps.probe(port);
  if (pr.open && pr.codex) { checkLoopback(port); return { app, port, takeover: false }; }
  // Codex itself started with this port (e.g. still starting up) is not "another program".
  const holder = pr.open || codexPorts.some((x) => x.port === port) ? null : await deps.occupant?.(port, app);
  if (pr.open || holder) {
    log(`${MARK.portForeign} port=${port}${holderText(holder)}`);
    if (cfg.portFromCli) throw new Error(t('err.portForeign', { port }));
    port = await deps.pickFreePort({ exclude: [cfg.debugPort] });
    deps.persistPort(port);
    log(`${MARK.portSwitched} port=${port}`);
  }

  if (attach) return NOT_ATTACHED;
  if (!app) throw new Error(t('err.noApp', { names: cfg.appNames.join(', ') }));

  if (deps.isRunning(app.path)) {
    const b = deps.codexBusy(app, cfg);
    if (withApp) {
      const choice = deps.askDialog({
        title: t('dlg.title'),
        message: t('dlg.restart', { app: app.name, detail: b.busy ? t('dlg.busyDetail', { reason: b.reason }) : t('dlg.idleDetail') }),
        buttons: restartButtons(b.busy),
        defaultKey: 'later',
        cancelKey: 'later',
      });
      log(`dialog choice: ${choice || 'dismissed'}`);
      if (choice === 'wait') {
        deps.notify(t('dlg.title'), t('notify.waiting', { app: app.name }));
        const r = await deps.waitUntilIdle(app, cfg);
        if (r.result === 'quit') { log('app quit while waiting'); return CANCELLED; }
        const ready = deps.askDialog({
          title: t('dlg.title'),
          message: r.result === 'timeout' ? t('dlg.waitTimeout', { app: app.name, names: (r.names || []).join(', ') || '-' }) : t('dlg.ready', { app: app.name }),
          buttons: restartButtons(false),
          defaultKey: 'later',
          cancelKey: 'later',
        });
        if (ready !== 'now') return CANCELLED;
      } else if (choice !== 'now') {
        deps.openApp(app);
        return CANCELLED;
      }
    } else {
      const ok = await deps.confirm(t('cli.confirmRestart', { app: app.name, detail: b.busy ? t('dlg.busyDetail', { reason: b.reason }) : '' }));
      if (!ok) throw new Error(t('err.cancelled'));
    }
    log(`quitting ${app.name}`);
    if (!(await deps.quitApp(app))) throw new Error(t('err.quitTimeout', { app: app.name }));
  }
  log(`opening ${app.name} with debug port ${port}`);
  const launched = await deps.launchWithPort(app, port);
  if (!launched.ok) {
    if (!launched.foreign) throw new Error(t('err.portNotOpen', { port }));
    // Another program took the port between choosing and launching: same rules as above, and
    // a configured port is replaced for next time.
    log(`${MARK.portForeign} port=${port}${holderText(launched.holder)}`);
    if (cfg.portFromCli) throw new Error(t('err.portForeign', { port }));
    const next = await deps.pickFreePort({ exclude: [port] });
    deps.persistPort(next);
    log(`${MARK.portSwitched} port=${next}`);
    throw new Error(t('err.portTaken', { port }));
  }
  checkLoopback(port);
  return { app, port, takeover: false };
}

// Single-instance lock for a start. When another instance holds it:
// - Codex answers on its debug port: that instance is serving it; the caller brings Codex forward.
// - otherwise the holder is most likely exiting together with Codex (Cmd+Q, then an immediate
//   Dock click; Codex still carries its debug arguments while quitting): wait for it, and take
//   over if it lingers after Codex is gone, instead of opening Codex without the widget (P2-3).
// deps: acquire() -> { acquired, holder }, lockCreatedAt(), findApp(), debugSession(app),
//       isRunning(path), stopBackend(pid, { notAfter }), sleep(ms)
export async function acquireRunLock({ withApp, deps, waitSteps = 20, stepMs = 500 }) {
  let lock = deps.acquire();
  if (lock.acquired || !withApp) return lock;
  const app = deps.findApp();
  for (let i = 0; i < waitSteps && !lock.acquired; i++) {
    if (app && (await deps.debugSession(app))) return lock;
    await deps.sleep(stepMs);
    lock = deps.acquire();
  }
  if (!lock.acquired && lock.holder && app && !deps.isRunning(app.path)) {
    await deps.stopBackend(lock.holder, { notAfter: deps.lockCreatedAt() });
    lock = deps.acquire();
  }
  return lock;
}

// At most one call per minMs; extra calls are dropped (the page may call a binding in a loop).
export function throttle(fn, minMs, now = Date.now) {
  let last = -Infinity;
  return () => {
    const at = now();
    if (at - last < minMs) return false;
    last = at;
    fn();
    return true;
  };
}

// Waits until Codex looks idle twice in a row, at most busy.maxWaitMin minutes (a custom
// long-lived MCP server would otherwise keep it "busy" forever).
// Returns { result: 'idle' | 'quit' | 'timeout', names } (names: executables seen as busy).
export async function waitUntilIdle(app, cfg, { isRunning, codexBusy, log, sleep, now = Date.now }) {
  const pollMs = (cfg.busy?.pollSec ?? 5) * 1000;
  const maxMs = Math.max(1, cfg.busy?.maxWaitMin ?? 30) * 60000;
  const t0 = now();
  let idleCount = 0, lastReason = '', names = [];
  while (true) {
    await sleep(pollMs);
    if (!isRunning(app.path)) return { result: 'quit', names };
    if (now() - t0 >= maxMs) return { result: 'timeout', names };
    const b = codexBusy(app, cfg);
    if (b.busy) {
      idleCount = 0;
      names = b.names || [];
      if (b.logReason !== lastReason) { log(`waiting for tasks: ${b.logReason}`); lastReason = b.logReason; }
    } else if (++idleCount >= 2) return { result: 'idle', names };
  }
}

// The background loop. tick() is called every LOOP_MS by the runner (or by tests).
// deps: probe(port) -> { open, codex } | isPortOpen(port), getAppPids(path), injector, sync,
//       log, notify, now, shutdown(reason, kind)
export class Monitor {
  constructor({ app, port, withApp, deps, now = Date.now }) {
    this.app = app;
    this.port = port;
    this.withApp = withApp;
    this.deps = deps;
    this.now = now;
    this.baseline = app ? deps.getAppPids(app.path) : null;
    this.lastTickAt = now();
    this.lastPushAt = now();
    this.lastStatusAt = 0;
    this.closedChecks = 0;
    this.replacedSince = null;
    this.waitingLogged = false;
    this.anchorWarned = false;
    this.stopped = false;
  }

  async tick() {
    if (this.stopped) return;
    const { deps } = this;
    const now = this.now();
    const gap = now - this.lastTickAt;
    this.lastTickAt = now;
    if (gap > WAKE_GAP_MS) {
      // Woke from sleep: confirm the heartbeat immediately (the widget would otherwise report a
      // stopped helper) and pull fresh data. Exit checks restart from zero.
      deps.log(`${MARK.wake} paused ~${Math.round(gap / 60000)} min`);
      this.closedChecks = 0;
      this.replacedSince = null;
      this.lastPushAt = now;
      deps.injector.pushAll().catch?.(() => {});
      deps.sync.refresh('wake');
    }
    const portOpen = await deps.isPortOpen(this.port);
    if (this.withApp && this.app) {
      const pids = deps.getAppPids(this.app.path);
      // null = process query failed: never infer an exit from it, and it breaks a run of
      // "gone" observations (two CONSECUTIVE confirmations are required).
      if (!pids) this.closedChecks = 0;
      else {
        if (pids.length === 0) {
          // Codex is gone, whatever answers on the port (P1-1: never wait on the port alone).
          if (++this.closedChecks >= 2) return this.#stop('quit');
          return;
        }
        this.closedChecks = 0;
        const known = this.baseline && this.baseline.length > 0;
        const replaced = !known || !pids.some((pid) => this.baseline.includes(pid));
        if (replaced) {
          if (portOpen) { this.baseline = pids; this.replacedSince = null; }
          else {
            // A new Codex without a debugger. Give a relaunch with debugging time to open its port.
            this.replacedSince ??= now;
            if (now - this.replacedSince >= REOPEN_GRACE_MS) return this.#stop('reopened');
            return;
          }
        } else this.replacedSince = null;
      }
    }
    if (portOpen) {
      if (this.waitingLogged) { deps.log('debugger reachable again'); this.waitingLogged = false; }
      await deps.injector.scan();
      if (now - this.lastStatusAt >= STATUS_EVERY_MS) {
        this.lastStatusAt = now;
        const st = await deps.injector.status();
        const lost = st.length > 0 && st.every((s) => s && !s.anchorFound && !s.mounted);
        if (lost && !this.anchorWarned) {
          const bad = Math.max(0, ...st.map((s) => Number(s && s.invalidSelectors) || 0));
          deps.log(`${MARK.mountMissing} ${t('log.mountMissing')}${bad ? ` invalid-selectors=${bad}` : ''}`);
          this.anchorWarned = true;
        } else if (!lost && this.anchorWarned && st.some((s) => s && s.mounted)) {
          deps.log(`${MARK.mountFound}`);
          this.anchorWarned = false;
        }
      }
    } else if (!this.waitingLogged) {
      deps.log(`${MARK.waiting} debugger not reachable; keeping the widget and waiting`);
      this.waitingLogged = true;
    }
    // Heartbeat every 30 s while sessions exist, independent of the HTTP port check.
    if (now - this.lastPushAt >= HEARTBEAT_MS) {
      this.lastPushAt = now;
      await deps.injector.pushAll();
    }
  }

  #stop(kind) {
    this.stopped = true;
    if (kind === 'reopened') this.deps.notify?.(t('dlg.title'), t('notify.reopened', { app: this.app.name }));
    return this.deps.shutdown(kind);
  }
}

// Runs tick() repeatedly without overlap (the next tick is scheduled after the previous ends).
export function runLoop(monitor, { intervalMs = LOOP_MS, setTimer = setTimeout, clearTimer = clearTimeout, onError = () => {} } = {}) {
  let timer = null, stopped = false;
  const step = async () => {
    try { await monitor.tick(); } catch (e) { onError(e); }
    if (!stopped && !monitor.stopped) timer = setTimer(step, intervalMs);
  };
  timer = setTimer(step, intervalMs);
  return () => { stopped = true; clearTimer(timer); };
}

// Low-frequency insights refresh for the sidebar's "today" figure (DESIGN section 13):
// while the page has asked for insights within the last 10 minutes, session file changes
// also refresh insights, at most once per 5 minutes (with a trailing run so the last change
// is not lost). UsageInsights keeps its own 30 s minimum on top of this.
export class SessionInsightsTrigger {
  constructor({ refresh, now = Date.now, setTimer = setTimeout, clearTimer = clearTimeout, activeMs = 10 * 60000, throttleMs = 5 * 60000 }) {
    Object.assign(this, { refresh, now, setTimer, clearTimer, activeMs, throttleMs });
    this.lastRequest = null;
    this.lastRun = null;
    this.timer = null;
    this.stopped = false;
  }
  requested() { this.lastRequest = this.now(); }
  isActive() { return this.lastRequest !== null && this.now() - this.lastRequest <= this.activeMs; }
  sessionsChanged() {
    if (this.stopped || !this.isActive() || this.timer) return;
    const wait = this.lastRun === null ? 0 : this.lastRun + this.throttleMs - this.now();
    if (wait <= 0) return this.#run();
    this.timer = this.setTimer(() => { this.timer = null; if (!this.stopped && this.isActive()) this.#run(); }, wait);
    this.timer?.unref?.();
  }
  #run() { this.lastRun = this.now(); this.refresh(); }
  stop() { this.stopped = true; if (this.timer) this.clearTimer(this.timer); this.timer = null; }
}
