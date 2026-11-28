// Background lifecycle with fake dependencies: debug port ownership and takeover, exit
// detection, wake / heartbeat, run lock, throttling (TEST-PLAN REG / PORT groups).
import { HOME, fakeApp, writeJson } from './sandbox.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  ensureDebugApp, Monitor, runLoop, waitUntilIdle, acquireRunLock, throttle, SessionInsightsTrigger,
  CANCELLED, NOT_ATTACHED, LOOP_MS, HEARTBEAT_MS, REOPEN_GRACE_MS, STATUS_EVERY_MS,
} from '../src/lifecycle.js';
import { runningCommands } from '../src/busy.js';
import { MARK } from '../src/log.js';
import { parseArgs } from '../src/cli.js';
import { start } from '../src/commands.js';
import { paths } from '../src/paths.js';
import { setLocale, t as t_ } from '../src/i18n.js';
import { launchWithPort } from '../src/launcher.js';
import { portOccupant } from '../src/port.js';
import { probeDebugPort } from '../src/cdp.js';
import http from 'node:http';
import net from 'node:net';

setLocale('en');
const APP = { name: 'Synthetic', path: '/Applications/Synthetic.app' };

function debugDeps({ running = false, appPorts = [], answers = {}, listeners = {}, occupants = {}, occupant, launch = { ok: true }, app = APP } = {}) {
  const calls = { logs: [], launched: [], persisted: [], quits: 0, dialogs: 0, opened: 0, occupantChecks: [] };
  const deps = {
    log: (m) => calls.logs.push(m),
    findApp: () => app,
    isRunning: () => running,
    appDebugPorts: () => appPorts,
    probe: async (port) => answers[port] || { open: false, codex: false },
    listeners: (port) => listeners[port] || [{ pid: 1, command: 'Synthetic', address: '127.0.0.1' }],
    occupant: async (port, a) => { calls.occupantChecks.push(port); return occupant ? occupant(port, a) : occupants[port] || null; },
    pickFreePort: async ({ exclude = [] } = {}) => (exclude.includes(25001) ? 25002 : 25001),
    persistPort: (p) => calls.persisted.push(p),
    codexBusy: () => ({ busy: false, reason: '' }),
    askDialog: () => { calls.dialogs++; return 'later'; },
    notify() {},
    waitUntilIdle: async () => ({ result: 'idle' }),
    quitApp: async () => { calls.quits++; return true; },
    launchWithPort: async (_app, port) => { calls.launched.push(port); return typeof launch === 'function' ? launch(port) : launch; },
    openApp: () => { calls.opened++; },
    confirm: async () => true,
  };
  return { deps, calls };
}
const cfg = (extra = {}) => ({ appNames: ['Synthetic'], debugPort: 24567, ...extra });
const CODEX = { open: true, codex: true };
const FOREIGN = { open: true, codex: false };

// ---------- ensureDebugApp: port policy (M3) ----------
test('REG-01 / PORT-05: a port answered by another program is never used; a new port is chosen and Codex opens', async () => {
  const { deps, calls } = debugDeps({ answers: { 24567: FOREIGN } });
  const r = await ensureDebugApp(cfg(), { withApp: true }, deps);
  assert.equal(r.port, 25001);
  assert.deepEqual(calls.persisted, [25001]);
  assert.deepEqual(calls.launched, [25001]);
  assert.ok(calls.logs.some((l) => l.startsWith(MARK.portForeign)));
  assert.ok(calls.logs.some((l) => l.startsWith(`${MARK.portSwitched} port=25001`)));
});

test('PORT-03: an explicit --port that another program answers is refused, nothing is launched', async () => {
  const { deps, calls } = debugDeps({ answers: { 24567: FOREIGN } });
  await assert.rejects(ensureDebugApp(cfg({ portFromCli: true }), { withApp: true }, deps), /24567/);
  assert.deepEqual(calls.launched, []);
  assert.deepEqual(calls.persisted, []);
});

test('PORT-02: a port taken between choosing and launching is replaced for next time and reported', async () => {
  const { deps, calls } = debugDeps({ launch: { ok: false, foreign: true } });
  await assert.rejects(ensureDebugApp(cfg(), { withApp: true }, deps), /24567/);
  assert.deepEqual(calls.persisted, [25001]);
});

// QA-09: a program that holds the port without answering as a debugger (plain HTTP server,
// any TCP listener) is treated like another debugger. Real loopback listeners, real probe,
// real lsof / bind checks; launching is faked.
const FILTER = { urlPrefix: 'app://-/index.html', excludeUrlIncludes: [] };
async function listen(server) {
  await new Promise((r) => server.listen({ port: 0, host: '127.0.0.1' }, r));
  return server.address().port;
}
const closeServer = (server) => new Promise((r) => { server.closeAllConnections?.(); server.close(() => r()); });
const occupiers = {
  'a plain TCP listener': () => net.createServer((socket) => socket.destroy()),
  'an HTTP server answering 404': () => http.createServer((req, res) => { res.statusCode = 404; res.end('not found'); }),
};
const realPortDeps = (opts, ownPids = []) => {
  const r = debugDeps(opts);
  r.deps.probe = (p) => probeDebugPort(p, FILTER);
  r.deps.occupant = (p) => portOccupant(p, { ownPids });
  return r;
};

for (const [name, make] of Object.entries(occupiers)) {
  test(`QA-09: a configured port held by ${name} is replaced and saved before Codex opens`, async (t) => {
    const server = make();
    const busy = await listen(server);
    t.after(() => closeServer(server));
    assert.equal((await probeDebugPort(busy, FILTER)).open, false, 'the probe alone sees the port as closed');
    const { deps, calls } = realPortDeps();
    const r = await ensureDebugApp(cfg({ debugPort: busy }), { withApp: true }, deps);
    assert.equal(r.port, 25001);
    assert.deepEqual(calls.persisted, [25001]);
    assert.deepEqual(calls.launched, [25001], 'Codex never opens on the occupied port');
    const foreign = calls.logs.find((l) => l.startsWith(`${MARK.portForeign} port=${busy}`));
    assert.ok(foreign && foreign.includes(`pid=${process.pid}`), `the holder is named: ${foreign}`);
    assert.ok(calls.logs.some((l) => l === `${MARK.portSwitched} port=25001`));
  });

  test(`QA-09: an explicit --port held by ${name} is refused with a clear message, nothing is launched or saved`, async (t) => {
    const server = make();
    const busy = await listen(server);
    t.after(() => closeServer(server));
    const { deps, calls } = realPortDeps();
    await assert.rejects(ensureDebugApp(cfg({ debugPort: busy, portFromCli: true }), { withApp: true }, deps),
      (e) => e.message === t_('err.portForeign', { port: busy }));
    assert.deepEqual(calls.launched, []);
    assert.deepEqual(calls.persisted, []);
  });

  test(`QA-09: launchWithPort timing out on a port held by ${name} reports the holder; Codex's own process does not count`, async (t) => {
    const server = make();
    const busy = await listen(server);
    t.after(() => closeServer(server));
    const opened = [];
    const launchOpts = (ownPids) => ({
      probe: (p) => probeDebugPort(p, FILTER), occupant: (p) => portOccupant(p, { ownPids }),
      timeoutMs: 300, run: (...a) => { opened.push(a); return { status: 0 }; },
    });
    const taken = await launchWithPort(APP, busy, launchOpts([]));
    assert.equal(taken.ok, false);
    assert.equal(taken.foreign, true);
    assert.equal(taken.holder.pid, process.pid);
    assert.deepEqual(await launchWithPort(APP, busy, launchOpts([process.pid])), { ok: false, foreign: false }, 'held by Codex itself: not another program');
    assert.equal(opened.length, 2, 'open was faked');

    // ensureDebugApp turns it into a clear message instead of "did not open", and saves a new port.
    const { deps, calls } = debugDeps({ launch: taken });
    await assert.rejects(ensureDebugApp(cfg({ debugPort: busy }), { withApp: true }, deps), (e) => e.message === t_('err.portTaken', { port: busy }));
    assert.deepEqual(calls.persisted, [25001]);
    assert.ok(calls.logs.some((l) => l.startsWith(`${MARK.portForeign} port=${busy} listener=`)));
    assert.ok(calls.logs.some((l) => l === `${MARK.portSwitched} port=25001`));
    const cli = debugDeps({ launch: taken });
    await assert.rejects(ensureDebugApp(cfg({ debugPort: busy, portFromCli: true }), { withApp: true }, cli.deps), (e) => e.message === t_('err.portForeign', { port: busy }));
    assert.deepEqual(cli.calls.persisted, [], 'an explicit --port is never replaced');
  });
}

test('QA-09: a port held by Codex itself is not "another program"; nothing is checked when no program holds it', async (t) => {
  const server = net.createServer((socket) => socket.destroy());
  const busy = await listen(server);
  t.after(() => closeServer(server));
  const own = realPortDeps({}, [process.pid]);
  assert.deepEqual(await ensureDebugApp(cfg({ debugPort: busy }), { withApp: true }, own.deps), { app: APP, port: busy, takeover: false });
  assert.deepEqual(own.calls.persisted, []);
  // Codex started with this port (still starting up, not answering yet): never checked at all.
  const starting = debugDeps({ appPorts: [{ pid: 7, port: 24567 }], occupants: { 24567: { pid: 99, command: 'x' } } });
  assert.equal((await ensureDebugApp(cfg(), { withApp: true }, starting.deps)).port, 24567);
  assert.deepEqual(starting.calls.occupantChecks, []);
  // A free port: opened as configured.
  await closeServer(server);
  const free = realPortDeps();
  assert.equal((await ensureDebugApp(cfg({ debugPort: busy }), { withApp: true }, free.deps)).port, busy);
  assert.deepEqual(free.calls.persisted, []);
});

test('PORT-08 / PRD 4.4-5: Codex already in debug mode on an old port (9222) is taken over without a restart', async () => {
  const { deps, calls } = debugDeps({ running: true, appPorts: [{ pid: 7, port: 9222 }], answers: { 9222: CODEX } });
  const r = await ensureDebugApp(cfg(), { withApp: true }, deps);
  assert.deepEqual(r, { app: APP, port: 9222, takeover: true });
  assert.equal(calls.quits + calls.dialogs + calls.launched.length, 0);
  assert.ok(calls.logs.some((l) => l === `${MARK.takeover} port=9222`));
});

test('M3: a debug port listening on a non-loopback address is refused before injection', async () => {
  const { deps, calls } = debugDeps({ appPorts: [{ pid: 7, port: 24567 }], answers: { 24567: CODEX }, listeners: { 24567: [{ pid: 7, address: '*' }] } });
  await assert.rejects(ensureDebugApp(cfg(), { withApp: true }, deps), /24567/);
  assert.ok(calls.logs.some((l) => l.startsWith(MARK.portNonLoopback)));
  const after = debugDeps({ listeners: { 24567: [{ pid: 7, address: '0.0.0.0' }] } });
  await assert.rejects(ensureDebugApp(cfg(), { withApp: true }, after.deps), /24567/, 'checked again right after launching');
});

test('attach mode never launches or restarts Codex', async () => {
  const { deps, calls } = debugDeps({ running: true });
  assert.equal(await ensureDebugApp(cfg(), { attach: true }, deps), NOT_ATTACHED);
  assert.equal(calls.quits + calls.dialogs + calls.launched.length, 0);
});

test('Codex not running: opened with the configured port, no dialog; no Codex at all: clear error', async () => {
  const { deps, calls } = debugDeps();
  assert.deepEqual(await ensureDebugApp(cfg(), { withApp: true }, deps), { app: APP, port: 24567, takeover: false });
  assert.equal(calls.dialogs, 0);
  assert.deepEqual(calls.launched, [24567]);
  const none = debugDeps({ app: null });
  await assert.rejects(ensureDebugApp(cfg(), { withApp: true }, none.deps), /Synthetic/);
});

test('a dismissed restart dialog brings Codex forward and returns CANCELLED', async () => {
  const { deps, calls } = debugDeps({ running: true });
  assert.equal(await ensureDebugApp(cfg(), { withApp: true }, deps), CANCELLED);
  assert.equal(calls.opened, 1);
  assert.equal(calls.quits, 0);
});

// ---------- Monitor ----------
function monitorHarness({ app = APP, pids = [42], open = true, status = [] } = {}) {
  const calls = { pushes: 0, scans: 0, refresh: [], logs: [], stopped: [], order: [] };
  const state = { open, pids, status, now: 5_000_000 };
  const monitor = new Monitor({
    app, port: 24567, withApp: true, now: () => state.now,
    deps: {
      isPortOpen: async () => { calls.order.push('port'); return state.open; },
      getAppPids: () => state.pids,
      injector: {
        scan: async () => { calls.scans++; },
        status: async () => state.status,
        pushAll: async () => { calls.pushes++; calls.order.push('push'); },
      },
      sync: { refresh: (r) => calls.refresh.push(r) },
      log: (m) => calls.logs.push(m),
      notify() {},
      shutdown: (k) => calls.stopped.push(k),
    },
  });
  const step = async (ms = LOOP_MS, patch = {}) => { Object.assign(state, patch); state.now += ms; await monitor.tick(); };
  return { monitor, calls, state, step };
}

test('REG-01: Codex gone while another program keeps the port open still stops the loop', async () => {
  const h = monitorHarness();
  await h.monitor.tick();
  await h.step(LOOP_MS, { pids: [] });
  await h.step(LOOP_MS, { pids: [] });
  assert.deepEqual(h.calls.stopped, ['quit']);
});

test('REG-06 / P2-1: after a long pause the heartbeat is pushed at once, before any port check', async () => {
  const h = monitorHarness();
  await h.monitor.tick();
  h.calls.order.length = 0;
  await h.step(10 * 60000);
  assert.deepEqual(h.calls.order.slice(0, 2), ['push', 'port']);
  assert.deepEqual(h.calls.refresh, ['wake']);
  assert.ok(h.calls.logs.some((l) => l.startsWith(MARK.wake)));
});

test('interface 7: the heartbeat is pushed every 30 s even while the debugger HTTP endpoint is unreachable', async () => {
  const h = monitorHarness({ open: false });
  await h.monitor.tick();
  let pushes = 0;
  for (let elapsed = 0; elapsed < 3 * HEARTBEAT_MS; elapsed += LOOP_MS) await h.step(LOOP_MS);
  pushes = h.calls.pushes;
  assert.equal(pushes, 3);
  assert.equal(h.calls.scans, 0);
  assert.equal(h.calls.logs.filter((l) => l.startsWith(MARK.waiting)).length, 1, 'waiting is logged once');
});

test('M17: a missing mount point is logged once, and once more when it is found again', async () => {
  const h = monitorHarness({ status: [{ anchorFound: false, mounted: false }] });
  await h.monitor.tick();
  for (let i = 0; i < 20; i++) await h.step(STATUS_EVERY_MS);
  assert.equal(h.calls.logs.filter((l) => l.startsWith(MARK.mountMissing)).length, 1);
  h.state.status = [{ anchorFound: true, mounted: true }];
  await h.step(STATUS_EVERY_MS);
  assert.equal(h.calls.logs.filter((l) => l.startsWith(MARK.mountFound)).length, 1);
});

for (const baseline of [null, []]) {
  test(`REG-07: an unknown start baseline (${JSON.stringify(baseline)}) still releases the lock when Codex reopens without debugging`, async () => {
    const h = monitorHarness({ pids: baseline, open: false });
    await h.monitor.tick();
    await h.step(LOOP_MS, { pids: [84] });
    await h.step(REOPEN_GRACE_MS, { pids: [84] });
    assert.deepEqual(h.calls.stopped, ['reopened']);
  });
}

test('REG-07: a relaunch whose debug port opens 10 s later keeps the widget and adopts the new process', async () => {
  const h = monitorHarness();
  await h.monitor.tick();
  await h.step(LOOP_MS, { pids: [84], open: false });
  await h.step(10000);
  await h.step(LOOP_MS, { open: true });
  await h.step(REOPEN_GRACE_MS, { open: false });
  assert.deepEqual(h.calls.stopped, []);
  assert.deepEqual(h.monitor.baseline, [84]);
});

test('REG-10: the loop never overlaps; the next tick is scheduled only after the previous one ends', async () => {
  const timers = [];
  let running = 0, maxRunning = 0, release;
  const monitor = { stopped: false, tick: async () => { running++; maxRunning = Math.max(maxRunning, running); await new Promise((r) => { release = r; }); running--; } };
  const stop = runLoop(monitor, { setTimer: (fn) => { timers.push(fn); return timers.length; }, clearTimer() {} });
  assert.equal(timers.length, 1);
  const first = timers[0]();
  assert.equal(timers.length, 1, 'nothing new is scheduled while a tick is running');
  release(); await first;
  assert.equal(timers.length, 2);
  stop();
  const second = timers[1](); release(); await second;
  assert.equal(timers.length, 2, 'stopped: no further ticks');
  assert.equal(maxRunning, 1);
});

// ---------- waiting for idle (P2-12) ----------
test('REG-17: waiting for idle gives up after busy.maxWaitMin and names the busy executables', async () => {
  let now = 0;
  const r = await waitUntilIdle(APP, { busy: { pollSec: 60, maxWaitMin: 2 } }, {
    isRunning: () => true, codexBusy: () => ({ busy: true, logReason: 'running: worker(9)', names: ['worker'] }),
    log() {}, sleep: async (ms) => { now += ms; }, now: () => now,
  });
  assert.deepEqual(r, { result: 'timeout', names: ['worker'] });
  const idle = await waitUntilIdle(APP, { busy: { pollSec: 1 } }, { isRunning: () => true, codexBusy: () => ({ busy: false }), log() {}, sleep: async () => {} });
  assert.equal(idle.result, 'idle');
  const quit = await waitUntilIdle(APP, { busy: {} }, { isRunning: () => false, codexBusy: () => assert.fail(), log() {}, sleep: async () => {} });
  assert.equal(quit.result, 'quit');
});

test('REG-17: configured ignoreCommands (executable names) are not counted as busy', () => {
  const ps = [
    { pid: 1, ppid: 0, age: 100, command: '/Applications/Synthetic.app/Contents/MacOS/Synthetic' },
    { pid: 2, ppid: 1, age: 90, command: '/Applications/Synthetic.app/Contents/Resources/codex app-server' },
    { pid: 3, ppid: 2, age: 80, command: '/usr/local/bin/uvx my-mcp-server --token secret' },
  ];
  assert.deepEqual(runningCommands(APP.path, ps).map((p) => p.pid), [3]);
  assert.deepEqual(runningCommands(APP.path, ps, { ignore: ['uvx'] }), []);
});

// ---------- run lock (P2-3) ----------
function lockDeps({ results, healthy = () => false, running = () => true }) {
  const calls = { sleeps: 0, stopped: [] };
  const deps = {
    acquire: () => results.shift() ?? { acquired: false, holder: 77 },
    lockCreatedAt: () => 1234,
    findApp: () => APP,
    debugSession: async () => healthy(),
    isRunning: () => running(),
    stopBackend: async (pid, opts) => { calls.stopped.push([pid, opts]); return true; },
    sleep: async () => { calls.sleeps++; },
  };
  return { deps, calls };
}

test('REG-08: a holder serving a healthy Codex means "already running" at once, without waiting', async () => {
  const { deps, calls } = lockDeps({ results: [{ acquired: false, holder: 77 }], healthy: () => true });
  assert.equal((await acquireRunLock({ withApp: true, deps })).acquired, false);
  assert.equal(calls.sleeps, 0);
});

test('REG-08: Cmd+Q then an immediate click waits for the old holder instead of opening Codex without the widget', async () => {
  const { deps, calls } = lockDeps({ results: [{ acquired: false, holder: 77 }, { acquired: false, holder: 77 }, { acquired: true }] });
  assert.equal((await acquireRunLock({ withApp: true, deps })).acquired, true);
  assert.equal(calls.sleeps, 2);
  assert.deepEqual(calls.stopped, []);
});

test('REG-08: a holder that lingers after Codex has gone is stopped (verified) and the lock is taken over', async () => {
  const results = Array.from({ length: 21 }, () => ({ acquired: false, holder: 77 }));
  results.push({ acquired: true });
  const { deps, calls } = lockDeps({ results, running: () => false });
  assert.equal((await acquireRunLock({ withApp: true, deps })).acquired, true);
  assert.deepEqual(calls.stopped, [[77, { notAfter: 1234 }]]);
});

test('a foreground start never waits for the lock', async () => {
  const { deps, calls } = lockDeps({ results: [{ acquired: false, holder: 77 }] });
  assert.equal((await acquireRunLock({ withApp: false, deps })).acquired, false);
  assert.equal(calls.sleeps, 0);
});

// ---------- throttling and low-frequency insights (P2-8, DESIGN 13) ----------
test('REG-14: 100 refresh-binding calls within a second reach app-server once; again after 10 s', () => {
  let now = 0, calls = 0;
  const refresh = throttle(() => calls++, 10000, () => now);
  for (let i = 0; i < 100; i++) { refresh(); now += 10; }
  assert.equal(calls, 1);
  now = 10000;
  refresh();
  assert.equal(calls, 2);
});

test('interface 6: session changes refresh insights only while the page asked within 10 min, at most every 5 min', () => {
  let now = 0, refreshes = 0;
  const timers = [];
  const trig = new SessionInsightsTrigger({ refresh: () => refreshes++, now: () => now, setTimer: (fn, ms) => { timers.push({ fn, ms }); return { unref() {} }; }, clearTimer() {} });
  trig.sessionsChanged();
  assert.equal(refreshes, 0, 'no page request yet: sessions do not trigger insights');
  trig.requested();
  trig.sessionsChanged();
  assert.equal(refreshes, 1);
  now += 60000;
  trig.sessionsChanged(); trig.sessionsChanged();
  assert.equal(refreshes, 1);
  assert.equal(timers.length, 1, 'one trailing refresh is scheduled');
  assert.equal(timers[0].ms, 4 * 60000);
  now += 4 * 60000; timers[0].fn();
  assert.equal(refreshes, 2);
  now += 11 * 60000;
  trig.sessionsChanged();
  assert.equal(refreshes, 2, 'inactive after 10 minutes without a page request');
  trig.stop();
});

// ---------- start(): failures before Codex opens (P2-19) ----------
test('REG-23: when the state folder cannot be written, the click still opens Codex and explains why', async () => {
  const app = fakeApp(path.join(HOME, 'Apps', 'Synthetic.app'));
  fs.rmSync(path.join(HOME, '.sidequota'), { recursive: true, force: true });
  fs.writeFileSync(path.join(HOME, '.sidequota'), 'not a folder');
  const calls = { opened: [], notified: [] };
  const overrides = {
    findApp: () => ({ name: 'Synthetic', path: app }),
    openApp: (a) => calls.opened.push(a.path),
    notify: (title, msg) => calls.notified.push(msg),
    pickFreePort: async () => 25001,
    log() {},
  };
  await assert.rejects(start(parseArgs(['start', '--with-app', '--app-path', app]), overrides));
  assert.deepEqual(calls.opened, [app]);
  assert.equal(calls.notified.length, 1);

  // Same with a configured port but a state path that is a file (lock cannot be created).
  fs.rmSync(path.join(HOME, '.sidequota'), { force: true });
  writeJson(paths().config, { debugPort: 24567 });
  fs.writeFileSync(paths().state, 'not a folder');
  calls.opened.length = 0;
  await assert.rejects(start(parseArgs(['start', '--with-app', '--app-path', app]), overrides));
  assert.deepEqual(calls.opened, [app]);
  fs.rmSync(path.join(HOME, '.sidequota'), { recursive: true, force: true });
});

// ---------- doctor's mount line and the mount-missing log (PRD 6.1, M17, REG-27) ----------
test('doctor: mounted but hidden for lack of space is reported as such; invalid selectors are counted', async () => {
  const { mountReport } = await import('../src/commands.js');
  assert.deepEqual(mountReport([]), { ok: null, key: 'doc.noWidget', invalidSelectors: 0 });
  assert.deepEqual(mountReport([{ mounted: true, anchorFound: true, shown: true }]), { ok: true, key: 'doc.mounted', invalidSelectors: 0 });
  assert.deepEqual(mountReport([{ mounted: true, anchorFound: true, shown: false, tier: 'H' }]), { ok: false, key: 'doc.mountSpace', invalidSelectors: 0 });
  assert.deepEqual(mountReport([{ mounted: false, anchorFound: false, invalidSelectors: 2 }]), { ok: false, key: 'doc.mountMissing', invalidSelectors: 2 });
  // A widget from an older version has no `shown` field: mounted still counts as shown.
  assert.equal(mountReport([{ mounted: true, anchorFound: true }]).key, 'doc.mounted');
  // One shown window is enough.
  assert.equal(mountReport([{ mounted: true, shown: false }, { mounted: true, shown: true }]).key, 'doc.mounted');
});

test('REG-27 / M17: the mount-missing log line counts invalid configured selectors', async () => {
  const h = monitorHarness({ status: [{ anchorFound: false, mounted: false, invalidSelectors: 1 }] });
  await h.monitor.tick();
  const line = h.calls.logs.find((l) => l.startsWith(MARK.mountMissing));
  assert.ok(line && line.endsWith(' invalid-selectors=1'), line);
});
