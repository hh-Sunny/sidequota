// Regression tests added during v1.0 QA for audit fixes that had no test of their own
// (docs/qa/REPORT.md, "audit status"). Sandbox HOME, fakes only.
import { HOME, fakeApp } from './sandbox.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { UsageSync } from '../src/sync.js';
import { normalizeSnapshot } from '../src/normalize.js';
import { findApp } from '../src/app.js';
import { Injector } from '../src/cdp.js';
import { scanUsage } from '../src/insights.js';
import { BUNDLE_ID } from '../src/paths.js';
import { MARK } from '../src/log.js';

const SNAP = normalizeSnapshot({ primary: { used_percent: 10, window_minutes: 300, resets_at: 4102444800 }, secondary: { used_percent: 40, window_minutes: 10080, resets_at: 4102444800 } });
const flush = async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r)); };

// ---------- P2-4: a frozen renderer must not stop the polling ----------
test('P2-4 / REG-10: when the focus probe never answers, the next poll is still scheduled at the background interval', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  let reads = 0;
  const sync = new UsageSync({
    cfg: { sessionsDir: '/synthetic', pollFocusedSec: 60, pollBackgroundSec: 300 }, codexBin: null,
    isFocused: () => new Promise(() => {}), watch: () => () => {},
    readFallback: () => { reads++; return { snapshot: SNAP, mtime: 1000 + reads }; },
  });
  await sync.start();
  assert.equal(reads, 1);
  t.mock.timers.tick(3000); // the focus probe times out
  await flush();
  t.mock.timers.tick(299000);
  await flush();
  assert.equal(reads, 1, 'not before the background interval');
  t.mock.timers.tick(1000);
  await flush();
  assert.equal(reads, 2, 'the poll ran although the page never answered');
  sync.stop();
});

// ---------- P2-11: app-server reconnects back off exponentially and log once ----------
test('P2-11: app-server reconnects back off 10 s -> 5 min, are logged once, and reset after a success', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const starts = [];
  let failNext = false;
  const clients = [];
  const createClient = () => {
    const c = new EventEmitter();
    c.start = async () => { starts.push(Date.now()); if (failNext) throw new Error('spawn failed'); };
    c.stop = () => c.emit('exit', 'stopped');
    c.readRateLimits = async () => SNAP;
    clients.push(c);
    return c;
  };
  const logs = [];
  const sync = new UsageSync({ cfg: { sessionsDir: '/synthetic', pollFocusedSec: 60, pollBackgroundSec: 300 }, codexBin: '/synthetic/codex',
    createClient, log: (m) => logs.push(m), watch: () => () => {}, readFallback: () => null, isFocused: async () => true });
  await sync.start();
  assert.equal(starts.length, 1);
  failNext = true;
  clients[0].emit('exit', 'exit 1'); // app-server died
  const expected = [10, 20, 40, 80, 160, 300, 300].map((s) => s * 1000);
  for (const delay of expected) {
    t.mock.timers.tick(delay - 1);
    await flush();
    const before = starts.length;
    t.mock.timers.tick(1);
    await flush();
    assert.equal(starts.length, before + 1, `reconnect after ${delay / 1000} s`);
  }
  assert.equal(logs.filter((l) => l.startsWith(MARK.appServerDown)).length, 1, 'logged once until it recovers');
  failNext = false;
  t.mock.timers.tick(300000);
  await flush();
  assert.ok(logs.some((l) => l.startsWith(MARK.appServer)), 'recovery is logged');
  const n = starts.length;
  failNext = true;
  clients.at(-1).emit('exit', 'exit 1');
  t.mock.timers.tick(10000);
  await flush();
  assert.equal(starts.length, n + 1, 'after a success the delay starts again at 10 s');
  sync.stop();
});

// ---------- P2-13 (b): an Electron candidate wins over a same-name non-Electron app ----------
test('P2-13: findApp prefers the Electron candidate and skips launchers this tool generated', () => {
  const dir = path.join(HOME, 'Applications');
  fakeApp(path.join(dir, 'SqQaPlain.app'), { electron: false });
  fakeApp(path.join(dir, 'SqQaElectron.app'), { electron: true });
  fakeApp(path.join(dir, 'SqQaLauncher.app'), { id: BUNDLE_ID, electron: true });
  assert.equal(findApp(['SqQaPlain', 'SqQaElectron'], { home: HOME }).path, path.join(dir, 'SqQaElectron.app'));
  assert.equal(findApp(['SqQaLauncher', 'SqQaPlain'], { home: HOME }).path, path.join(dir, 'SqQaPlain.app'), 'our own launcher is never taken for Codex');
  assert.equal(findApp(['SqQaPlain'], { home: HOME, appPath: path.join(dir, 'SqQaLauncher.app') }).path, path.join(dir, 'SqQaPlain.app'), 'a recorded path that is our launcher is ignored');
  fs.rmSync(dir, { recursive: true, force: true });
});

// ---------- PORT-07: endpoint validation follows the dynamic port ----------
test('PORT-07: with a random debug port, a WebSocket URL on any other port (including 9222) is refused', async (t) => {
  const port = 27431;
  const make = (wsPort) => [{ id: 'w', type: 'page', url: 'app://-/index.html', title: 'x', webSocketDebuggerUrl: `ws://127.0.0.1:${wsPort}/devtools/page/w` }];
  for (const [wsPort, connects] of [[9222, false], [port + 1, false], [port, true]]) {
    const sockets = [];
    t.mock.method(globalThis, 'fetch', async () => ({ ok: true, json: async () => make(wsPort) }));
    // The real CdpSession.connect validates the endpoint before opening a socket.
    t.mock.method(globalThis, 'WebSocket', function (url) {
      sockets.push(url);
      const ws = new EventTarget();
      ws.close = () => {};
      queueMicrotask(() => ws.dispatchEvent(new Event('error')));
      return ws;
    });
    const injector = new Injector({ port, filter: { urlPrefix: 'app://-/index.html', excludeUrlIncludes: [] }, widgetSource: 'void 0', getPayload: () => ({}) });
    await injector.scan();
    assert.equal(sockets.length, connects ? 1 : 0, `ws port ${wsPort}`);
    t.mock.restoreAll();
  }
});

// ---------- REG-13 / P2-7: dates are computed once per 15-minute bucket, not per event and range ----------
test('REG-13 / P2-7: 100k records: date formatting is memoized and the final aggregation stays short', async (t) => {
  const dir = fs.mkdtempSync(path.join(HOME, 'perf-'));
  const NOW = Date.parse('2026-11-27T12:00:00Z');
  let n = 0;
  for (let f = 0; f < 8; f++) {
    const rows = [];
    for (let i = 0; i < 13000; i++, n++) {
      const ts = new Date(NOW - (n % (90 * 96)) * 15 * 60000).toISOString();
      if (i % 50 === 0) rows.push(JSON.stringify({ timestamp: ts, type: 'turn_context', payload: { turn_id: `t${n}`, model: `model-${n % 5}` } }));
      rows.push(JSON.stringify({ timestamp: ts, type: 'token_usage_record', payload: { response_id: `r${n}`, turn_id: `t${n - (n % 50)}`, usage: { input_tokens: 100, cached_input_tokens: 0, cache_write_input_tokens: 0, output_tokens: 20, reasoning_output_tokens: 0 } } }));
    }
    fs.writeFileSync(path.join(dir, `f${f}.jsonl`), rows.join('\n') + '\n');
  }
  const proto = Intl.DateTimeFormat.prototype;
  const original = proto.formatToParts;
  let calls = 0;
  proto.formatToParts = function (...a) { calls++; return original.apply(this, a); };
  let last = performance.now(), maxGap = 0;
  const iv = setInterval(() => { const now = performance.now(); maxGap = Math.max(maxGap, now - last); last = now; }, 1);
  let r;
  try {
    r = await scanUsage({ sessionsDir: dir, now: () => NOW, timeZone: 'Asia/Shanghai' });
    await new Promise((res) => setTimeout(res, 20));
  } finally {
    clearInterval(iv);
    proto.formatToParts = original;
    fs.rmSync(dir, { recursive: true, force: true });
  }
  assert.equal(r.status, 'ready');
  assert.ok(r.ranges.all.totals.responses > 95000);
  // 90 days x 96 quarter hours = 8640 buckets, plus "today" and the incomplete-range cut.
  assert.ok(calls <= 90 * 96 + 4, `formatToParts calls: ${calls} (per event and range it would be ~400000)`);
  t.diagnostic(`longest event-loop block during the scan: ${Math.round(maxGap)} ms`);
  assert.ok(maxGap < 2000, `event loop blocked for ${Math.round(maxGap)} ms`);
});

// ---------- M14: with "reduce motion" every animation in the page stylesheets stops ----------
test('M14: every animated selector in the widget and statistics stylesheets is stopped under prefers-reduced-motion', () => {
  for (const file of ['widget.js', 'insightsView.js']) {
    const src = fs.readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8');
    const at = src.indexOf('@media (prefers-reduced-motion: reduce)');
    assert.ok(at > 0, `${file}: reduced-motion block`);
    let depth = 0, end = src.indexOf('{', at);
    for (let i = end; i < src.length; i++) { if (src[i] === '{') depth++; else if (src[i] === '}' && --depth === 0) { end = i; break; } }
    const reduced = src.slice(at, end);
    const outside = src.slice(0, at) + src.slice(end);
    const animated = [...outside.matchAll(/([^{};]+)\{[^{}]*\banimation:\s*(?!none)[^;}]+/g)].map((m) => m[1].replace(/\/\*[\s\S]*?\*\//g, '').trim()).filter((sel) => !sel.startsWith('@') && !/^(from|to|\d+%)/.test(sel));
    assert.ok(animated.length > 0, `${file}: animated rules found`);
    for (const sel of animated) for (const part of sel.split(',').map((x) => x.trim())) {
      assert.ok(reduced.includes(part), `${file}: "${part}" keeps animating with reduced motion`);
    }
  }
});
