// PRD M12 (privacy) and M13 (security), process level. Synthetic session files carrying a marker
// string go through the real background services (test/services-child.js runs createServices()
// against test/fake-cdp.js), the `insights` command and the widget. The marker, window titles and
// conversation titles must never reach the log, the page or any output; paths in the log use "~";
// the background process opens no listening socket; page bindings only trigger throttled,
// parameterless refreshes; nothing on the page reaches the network.
import { HOME } from './sandbox.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startFakeCdp } from './fake-cdp.js';
import { createPage, railLayout, loadWidget } from './page-harness.js';
import { UsageInsights } from '../src/insights.js';
import { debugArgs } from '../src/launcher.js';
import { MARK as LOG } from '../src/log.js';
import { BINDING_REFRESH, BINDING_INSIGHTS } from '../src/paths.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MARKER = `qamark${randomBytes(6).toString('hex')}`;
const SESSIONS = path.join(HOME, '.codex', 'sessions');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 15000, step = 50) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { const v = await fn(); if (v) return v; await sleep(step); }
  throw new Error('timed out waiting for condition');
}

// One rollout file shaped like Codex's own: metadata, prompts, tool calls with secrets in their
// arguments, replies, token usage and a rate-limit snapshot. The marker sits in every free-text field.
function writeSessions() {
  const now = Date.now();
  const ts = (agoMin) => new Date(now - agoMin * 60000).toISOString();
  const day = new Date(now);
  const dir = path.join(SESSIONS, String(day.getFullYear()), String(day.getMonth() + 1).padStart(2, '0'), String(day.getDate()).padStart(2, '0'));
  fs.mkdirSync(dir, { recursive: true });
  const usage = (input, output) => ({ input_tokens: input, cached_input_tokens: 0, cache_write_input_tokens: 0, output_tokens: output, reasoning_output_tokens: 0 });
  const reset = Math.floor(now / 1000) + 7200;
  const rows = [
    { timestamp: ts(30), type: 'session_meta', payload: { id: 'thread-1', cwd: path.join(HOME, 'work', `${MARKER}-project`), instructions: `${MARKER} instructions`, title: `${MARKER} conversation title`, originator: 'codex_desktop' } },
    { timestamp: ts(29), type: 'turn_context', payload: { turn_id: 't1', model: 'model-qa', cwd: path.join(HOME, 'work'), user_instructions: `${MARKER} user instructions` } },
    { timestamp: ts(29), type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: `${MARKER} prompt <img src=x onerror=alert(1)>` }] } },
    { timestamp: ts(28), type: 'response_item', payload: { type: 'function_call', name: 'shell', call_id: 'c1', arguments: JSON.stringify({ command: ['curl', '-H', `Authorization: Bearer ${MARKER}`] }) } },
    { timestamp: ts(28), type: 'response_item', payload: { type: 'function_call', name: 'mcp__files__read', call_id: 'c2', arguments: JSON.stringify({ path: path.join(HOME, "notes", MARKER) }) } },
    { timestamp: ts(28), type: 'response_item', payload: { type: 'function_call_output', call_id: 'c1', output: `${MARKER} tool output` } },
    { timestamp: ts(27), type: 'event_msg', payload: { type: 'agent_message', message: `${MARKER} reply` } },
    { timestamp: ts(27), type: 'token_usage_record', payload: { response_id: 'r1', turn_id: 't1', usage: usage(1000, 200) } },
    { timestamp: ts(26), type: 'turn_context', payload: { turn_id: 't2', model: `${MARKER} <img src=x onerror=alert(1)>` } },
    { timestamp: ts(26), type: 'token_usage_record', payload: { response_id: 'r2', turn_id: 't2', usage: usage(500, 50) } },
    { timestamp: ts(25), type: 'event_msg', payload: { type: 'token_count', info: null, rate_limits: {
      primary: { used_percent: 12, window_minutes: 300, resets_at: reset },
      secondary: { used_percent: 40, window_minutes: 10080, resets_at: reset + 86400 },
      plan_type: `${MARKER}-plan` } } },
  ];
  fs.writeFileSync(path.join(dir, `rollout-${MARKER}.jsonl`), rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
}
writeSessions();

const childEnv = () => {
  const env = { ...process.env, HOME, PATH: `${path.dirname(process.execPath)}:/usr/bin:/bin:/usr/sbin:/sbin` };
  delete env.CODEX_HOME;
  return env;
};

// Listening sockets of a process (lsof is read-only). null when lsof is unavailable.
function listeningSockets(pid) {
  const rows = [];
  for (const args of [['-iTCP', '-sTCP:LISTEN'], ['-iUDP']]) {
    const r = spawnSync('/usr/sbin/lsof', ['-nP', '-a', '-p', String(pid), ...args, '-Fn'], { encoding: 'utf8', timeout: 10000 });
    if (r.error) return null;
    rows.push(...String(r.stdout || '').split('\n').filter((l) => l.startsWith('n')));
  }
  return rows;
}

const UPDATE_PREFIX = 'window.__sidequota && window.__sidequota.update(';
const pushedPayloads = (messages) => messages
  .filter((m) => m.method === 'Runtime.evaluate' && String(m.params?.expression).startsWith(UPDATE_PREFIX))
  .map((m) => JSON.parse(m.params.expression.slice(UPDATE_PREFIX.length, -1)));

for (const mode of ['app-server', 'sessions']) {
  test(`M12 / M13 (${mode}): marker text, titles and home paths never leave the background process; no listener; bindings are filtered and throttled`, async (t) => {
    const logFile = path.join(HOME, 'Library', 'Logs', `qa-${mode}.log`);
    fs.mkdirSync(path.dirname(logFile), { recursive: true });
    fs.rmSync(logFile, { force: true });
    // The fake app-server lives under HOME so its path must be logged as "~/...".
    const codexBin = path.join(HOME, 'bin', 'codex');
    fs.mkdirSync(path.dirname(codexBin), { recursive: true });
    fs.copyFileSync(path.join(ROOT, 'test', 'fake-codex.js'), codexBin);
    fs.chmodSync(codexBin, 0o755);
    const countFile = path.join(HOME, `reads-${mode}.txt`);
    fs.rmSync(countFile, { force: true });
    const reads = () => (fs.existsSync(countFile) ? fs.readFileSync(countFile, 'utf8').split('\n').filter(Boolean).length : 0);

    const cdp = await startFakeCdp({
      targets: [
        { id: 'T1', title: `${MARKER} window title`, url: 'app://-/index.html' },
        { id: 'T2', title: `${MARKER} settings`, url: 'app://-/index.html?initialRoute=/settings' },
      ],
      answer: (method) => (method === 'Page.getFrameTree' ? { frameTree: { frame: { id: 'main-frame' } } } : method === 'Runtime.evaluate' ? { result: { type: 'undefined' } } : {}),
    });
    t.after(() => cdp.close());
    const child = spawn(process.execPath, [path.join(ROOT, 'test', 'services-child.js'), String(cdp.port), logFile, mode === 'app-server' ? codexBin : ''],
      { env: { ...childEnv(), FAKE_COUNT_FILE: countFile }, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { out += d; });
    const exited = new Promise((r) => child.on('exit', r));
    t.after(() => { try { child.kill('SIGKILL'); } catch {} });

    await until(() => out.includes('READY'));
    await until(() => pushedPayloads(cdp.messages).length > 0);
    assert.deepEqual([...new Set(cdp.messages.map((m) => m.target))], ['T1'], 'only the main window is attached');
    const bindings = cdp.messages.filter((m) => m.method === 'Runtime.addBinding').map((m) => m.params.name).sort();
    assert.deepEqual(bindings, [BINDING_INSIGHTS, BINDING_REFRESH].sort(), 'exactly the two documented bindings');

    // M13: the background process itself listens on nothing. Positive control: lsof does see
    // the fake debugger's listener in this test process.
    const own = listeningSockets(process.pid);
    if (own === null) t.diagnostic('lsof unavailable: listener check skipped');
    else {
      assert.ok(own.some((l) => l.includes(`:${cdp.port}`)), 'lsof control: the fake debugger is visible');
      assert.deepEqual(listeningSockets(child.pid), [], 'the background process has no listening socket');
    }

    // Bindings: iframes and isolated worlds are ignored; unknown names do nothing; the page argument is never used.
    cdp.emit('Runtime.executionContextCreated', { context: { id: 1, auxData: { isDefault: true, frameId: 'main-frame' } } });
    cdp.emit('Runtime.executionContextCreated', { context: { id: 2, auxData: { isDefault: true, frameId: 'child-frame' } } });
    cdp.emit('Runtime.executionContextCreated', { context: { id: 3, auxData: { isDefault: false, frameId: 'main-frame' } } });
    await sleep(150);
    const r0 = reads();
    for (let i = 0; i < 5; i++) {
      cdp.emit('Runtime.bindingCalled', { name: BINDING_REFRESH, payload: `{"run":"${MARKER}"}`, executionContextId: 2 });
      cdp.emit('Runtime.bindingCalled', { name: BINDING_REFRESH, payload: '', executionContextId: 3 });
      cdp.emit('Runtime.bindingCalled', { name: '__somethingElse', payload: '', executionContextId: 1 });
    }
    await sleep(600);
    assert.equal(reads(), r0, 'calls from other frames, isolated worlds or unknown bindings never refresh');
    for (let i = 0; i < 100; i++) cdp.emit('Runtime.bindingCalled', { name: BINDING_REFRESH, payload: `${MARKER}`, executionContextId: 1 });
    await sleep(1000);
    if (mode === 'app-server') assert.equal(reads(), r0 + 1, '100 calls within a second reach app-server once');
    else assert.equal(reads(), 0, 'session-only mode never starts app-server');

    // Local insights, requested by the page.
    cdp.emit('Runtime.bindingCalled', { name: BINDING_INSIGHTS, payload: `${MARKER}`, executionContextId: 1 });
    const ready = await until(() => pushedPayloads(cdp.messages).find((p) => p.insights?.status === 'ready'));
    assert.ok(ready.insights.ranges.day.totals.totalTokens >= 1200, 'the synthetic usage was counted');
    assert.equal(ready.source, mode);
    assert.equal(ready.windows.length, 2);

    child.kill('SIGTERM');
    await exited;
    const log = fs.readFileSync(logFile, 'utf8');
    const sent = JSON.stringify(cdp.messages);
    for (const [name, text] of [['log', log], ['CDP traffic', sent], ['child output', out]]) {
      assert.ok(!text.includes(MARKER), `${name} must not contain session text, titles or tool arguments`);
      assert.ok(!text.includes(HOME), `${name} must not contain the home folder`);
      assert.ok(!text.includes('window title') && !text.includes('conversation title'), `${name} must not contain titles`);
    }
    for (const p of pushedPayloads(cdp.messages)) assert.ok(!('planType' in p), 'plan type stays in the background process');
    assert.ok(log.includes(`${LOG.injected} target=T1`), 'windows are logged by id');
    if (mode === 'app-server') assert.ok(log.includes(`${LOG.appServer} ~/bin/codex`), 'home paths are written as ~');
    else assert.ok(log.includes(LOG.fallback));
    // Uninstall-style cleanup ran on SIGTERM.
    assert.ok(cdp.messages.some((m) => m.method === 'Runtime.evaluate' && /__sidequota\.destroy\(/.test(m.params.expression)));
  });
}

test('M12: the insights command prints aggregates only; with insights.enabled=false nothing is scanned', { skip: process.getuid?.() === 0 && 'root ignores folder permissions' }, () => {
  const run = () => spawnSync(process.execPath, [path.join(ROOT, 'bin', 'sidequota.js'), 'insights'], { env: childEnv(), encoding: 'utf8', timeout: 30000 });
  const config = path.join(HOME, '.sidequota', 'config.json');
  fs.rmSync(config, { force: true });
  const on = run();
  assert.equal(on.status, 0, on.stderr);
  const report = JSON.parse(on.stdout);
  assert.equal(report.status, 'ready');
  assert.ok(report.ranges.all.totals.totalTokens >= 1650);
  assert.deepEqual(report.ranges.all.models.map((m) => m.name).sort(), ['Unknown', 'model-qa'], 'an unsafe model name is never echoed');
  for (const text of [on.stdout, on.stderr]) {
    assert.ok(!text.includes(MARKER));
    assert.ok(!text.includes(HOME));
  }

  // Disabled: the command returns "disabled" without touching the folder. A locked parent
  // folder proves it: any attempt to look at the sessions folder reports an error.
  fs.mkdirSync(path.dirname(config), { recursive: true });
  const codexHome = path.dirname(SESSIONS);
  fs.chmodSync(codexHome, 0o000);
  try {
    const blocked = JSON.parse(run().stdout);
    assert.equal(blocked.status, 'error', 'control: a scan of the unreadable folder fails');
    fs.writeFileSync(config, JSON.stringify({ insights: { enabled: false } }));
    const off = JSON.parse(run().stdout);
    assert.equal(off.status, 'disabled');
    assert.equal(off.ranges, null);
    assert.equal(off.coverage, null);
  } finally {
    fs.chmodSync(codexHome, 0o755);
    fs.rmSync(config, { force: true });
  }
});

test('M12: disabled insights in the background service never scan, whatever the page asks', { skip: process.getuid?.() === 0 && 'root ignores folder permissions' }, async () => {
  const blocked = path.join(HOME, 'blocked');
  const dir = path.join(blocked, 'sessions');
  fs.mkdirSync(dir, { recursive: true });
  fs.chmodSync(blocked, 0o000);
  try {
    const on = new UsageInsights({ sessionsDir: dir, minRefreshMs: 0 });
    assert.equal((await on.refresh()).status, 'error', 'control: an enabled scan reaches the folder');
    const off = new UsageInsights({ sessionsDir: dir, enabled: false, minRefreshMs: 0 });
    for (let i = 0; i < 3; i++) assert.equal((await off.refresh()).status, 'disabled');
    assert.equal(off.cache.size, 0);
    assert.equal(off.payload().ranges, null);
  } finally {
    fs.chmodSync(blocked, 0o755);
  }
});

test('M13 (static): the background code opens no server; debug flags, discovery and bindings stay on loopback', () => {
  const files = [...fs.readdirSync(path.join(ROOT, 'src')).map((f) => path.join('src', f)), ...fs.readdirSync(path.join(ROOT, 'bin')).map((f) => path.join('bin', f))]
    .filter((f) => f.endsWith('.js') && !/widget|insightsView/.test(f));
  for (const f of files) {
    const src = fs.readFileSync(path.join(ROOT, f), 'utf8');
    const servers = src.match(/\b(createServer|createSocket|\.listen\()/g) || [];
    if (f === path.join('src', 'port.js')) {
      // Only canBind: a probe that binds 127.0.0.1 and closes at once while choosing a free port.
      assert.equal(servers.length, 2, 'port.js: one createServer + one listen (canBind)');
      assert.match(src, /server\.listen\(\{ port, host, exclusive: true \}, \(\) => server\.close\(/);
      assert.match(src, /export function canBind\(port, host = '127\.0\.0\.1'\)/);
    } else assert.deepEqual(servers, [], `${f} must not open a server`);
    assert.ok(!/from 'node:(http|https|net|tls|dgram)'/.test(src) || f === path.join('src', 'port.js'), `${f} imports a network server module`);
    for (const m of src.matchAll(/fetch\(`([^`]*)`/g)) assert.ok(m[1].startsWith('http://127.0.0.1:'), `${f}: fetch target ${m[1]}`);
  }
  assert.deepEqual(debugArgs(24567), ['--remote-debugging-port=24567', '--remote-debugging-address=127.0.0.1']);
  const cdp = fs.readFileSync(path.join(ROOT, 'src', 'cdp.js'), 'utf8');
  assert.equal((cdp.match(/Runtime\.addBinding/g) || []).length, 2);
  const handler = cdp.slice(cdp.indexOf("s.on('Runtime.bindingCalled'"), cdp.indexOf('});', cdp.indexOf("s.on('Runtime.bindingCalled'")));
  assert.ok(!/\.payload\b/.test(handler), 'the binding handler never reads the page argument');
  assert.match(handler, /this\.onRefresh\(\)/);
  assert.match(handler, /this\.onInsights\(\)/);
});

// ───────── page side: payload strings never become markup (REG-09 / I18N-06), no network ─────────
const EVIL = '<img src=x onerror=window.__pwn=1>';
const SHORT_EVIL = '<img src=x onerror=a()>'; // fits the 24-character label limit unchanged
function evilPayload(now) {
  const s = now / 1000;
  const range = { totals: { totalTokens: 3000, inputTokens: 2000, cachedInputTokens: 0, outputTokens: 1000, unknownModelTokens: 0, unpricedTokens: 3000, estimatedUsd: null },
    daily: [{ date: new Date(now).toISOString().slice(0, 10), totalTokens: 3000 }],
    models: [{ name: EVIL, totalTokens: 2000 }, { name: '<script>window.__pwn=3</script>', totalTokens: 1000 }] };
  return {
    windows: [{ label: SHORT_EVIL, usedPercent: 10, resetsAt: s + 3600 }, { label: EVIL, usedPercent: 20, resetsAt: s + 7200 }],
    syncedAt: now - 5000, source: EVIL, error: EVIL,
    insights: { status: 'ready', scannedAt: now, timeZone: 'UTC', coverage: { partial: false }, error: EVIL, ranges: { day: range, week: range, month: range, all: range } },
  };
}

for (const lang of ['zh-CN', 'en']) {
  test(`REG-09 / I18N-06 (${lang}): labels, errors, sources and model names from the payload stay text; the page makes no network calls`, () => {
    const page = createPage({ lang, navigatorLanguage: lang, anchorLabel: lang === 'en' ? 'Usage' : '用量' });
    const net = [];
    const spy = (name) => function () { net.push(name); return {}; };
    Object.assign(page.win, {
      fetch: spy('fetch'), XMLHttpRequest: spy('XMLHttpRequest'), WebSocket: spy('WebSocket'), EventSource: spy('EventSource'), Image: spy('Image'),
    });
    page.win.navigator.sendBeacon = spy('sendBeacon');
    railLayout(page, { height: 900 });
    const api = loadWidget(page, { locale: lang });
    const sq = page.win.__sidequota;
    sq.update(evilPayload(page.clock.now()));
    page.clock.advance(1500);
    const imgs = () => api.root.querySelectorAll('img, script').length + page.doc.querySelectorAll('img, script').length;
    assert.equal(imgs(), 0);
    assert.ok(api.dock.textContent.includes('<img src=x onerror=a()>'), 'a short label is shown verbatim as text');
    // Card: quota page, then statistics with the model names, then settings.
    page.click(api.items[0].el);
    assert.equal(imgs(), 0);
    page.key(api.card.tabQuota, 'ArrowRight');
    assert.equal(api.activeTab, 'insights');
    page.clock.advance(1500);
    assert.ok(api.card.insights.textContent.includes(EVIL), 'model names are rendered as text');
    assert.equal(imgs(), 0);
    page.click(api.card.rf);
    page.clock.advance(20000);
    assert.equal(imgs(), 0);
    assert.equal(page.win.__pwn, undefined);
    assert.deepEqual(net, [], 'no network API is ever called from the page');
    sq.destroy();
  });
}
