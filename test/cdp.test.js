import test from 'node:test';
import assert from 'node:assert/strict';
import { Injector, isPortOpen, listTargets } from '../src/cdp.js';

const port = 9222;
const target = (webSocketDebuggerUrl = `ws://127.0.0.1:${port}/devtools/page/window`) => ({
  id: 'window', type: 'page', url: 'app://desktop/main', title: 'Fixture', webSocketDebuggerUrl,
});

function mockNetwork(t, targets = [target()]) {
  const requests = [];
  const sockets = [];
  const messages = [];
  const instances = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    requests.push({ url, options });
    return { ok: true, json: async () => targets };
  });
  class FakeWebSocket extends EventTarget {
    constructor(url) {
      super();
      sockets.push(url);
      instances.push(this);
      queueMicrotask(() => this.dispatchEvent(new Event('open')));
    }
    send(data) {
      const message = JSON.parse(data);
      messages.push(message);
      queueMicrotask(() => this.dispatchEvent(new MessageEvent('message', {
        data: JSON.stringify({ id: message.id, result: { result: { value: null } } }),
      })));
    }
    close() { this.dispatchEvent(new Event('close')); }
  }
  t.mock.method(globalThis, 'WebSocket', function (url) { return new FakeWebSocket(url); });
  const injector = new Injector({
    port,
    filter: { urlPrefix: 'app://desktop/', excludeUrlIncludes: [] },
    widgetSource: 'void 0', getPayload: () => ({}), log: () => {},
  });
  return { requests, sockets, messages, instances, injector };
}

for (const endpoint of [
  `ws://example.invalid:${port}/devtools/page/window`,
  `ws://127.0.0.1.example.invalid:${port}/devtools/page/window`,
  `ws://127.0.0.2:${port}/devtools/page/window`,
  `ws://localhost:${port}/devtools/page/window`,
  `ws://127.1:${port}/devtools/page/window`,
  `ws://2130706433:${port}/devtools/page/window`,
  `ws://user:password@127.0.0.1:${port}/devtools/page/window`,
  'ws://127.0.0.1:9223/devtools/page/window',
  `wss://127.0.0.1:${port}/devtools/page/window`,
  `http://127.0.0.1:${port}/devtools/page/window`,
  'not a URL',
]) {
  test(`scan never connects or sends to an untrusted endpoint: ${endpoint}`, async (t) => {
    const { injector, sockets, messages } = mockNetwork(t, [target(endpoint)]);
    assert.equal(await injector.scan(), 0);
    assert.deepEqual(sockets, []);
    assert.deepEqual(messages, []);
  });
}

for (const endpoint of [
  `ws://127.0.0.1:${port}/devtools/page/window`,
  `ws://[::1]:${port}/devtools/page/window`,
]) {
  test(`scan still injects a literal loopback endpoint: ${endpoint}`, async (t) => {
    const { injector, sockets, messages } = mockNetwork(t, [target(endpoint)]);
    assert.equal(await injector.scan(), 1);
    assert.deepEqual(sockets, [endpoint]);
    assert.ok(messages.some((message) => message.method === 'Runtime.evaluate'));
  });
}

test('discovery requests disable redirects and have a bounded timeout', async (t) => {
  const { requests } = mockNetwork(t);
  const timeouts = [];
  t.mock.method(AbortSignal, 'timeout', (milliseconds) => {
    timeouts.push(milliseconds);
    return new AbortController().signal;
  });
  assert.equal((await listTargets(port)).length, 1);
  assert.equal(await isPortOpen(port), true);
  assert.deepEqual(requests.map(({ url }) => url), [
    `http://127.0.0.1:${port}/json/list`, `http://127.0.0.1:${port}/json/version`,
  ]);
  for (const { options } of requests) {
    assert.equal(options?.redirect, 'error');
    assert.ok(options.signal instanceof AbortSignal);
    assert.equal(options.signal.aborted, false);
  }
  assert.equal(timeouts.length, 2);
  assert.ok(timeouts.every((milliseconds) => milliseconds > 0 && milliseconds <= 2000));
});

test('discovery rejects HTTP redirects before processing targets', async (t) => {
  const { injector, sockets, messages } = mockNetwork(t);
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    if (options?.redirect === 'error') throw new TypeError('redirect rejected');
    return { ok: true, json: async () => [target()] };
  });
  await assert.rejects(listTargets(port), /redirect/);
  assert.equal(await isPortOpen(port), false);
  assert.equal(await injector.scan(), 0);
  assert.deepEqual(sockets, []);
  assert.deepEqual(messages, []);
});

for (const invalidPort of [0, 65536, -1, 1.5, NaN, Infinity, undefined, null, {}, '9222/path', ' 9222 ', '']) {
  test(`invalid port is rejected before discovery: ${String(invalidPort)}`, async (t) => {
    const { injector, requests, sockets, messages } = mockNetwork(t);
    injector.port = invalidPort;
    await assert.rejects(listTargets(invalidPort));
    assert.equal(await isPortOpen(invalidPort), false);
    assert.equal(await injector.scan(), 0);
    assert.deepEqual(requests, []);
    assert.deepEqual(sockets, []);
    assert.deepEqual(messages, []);
  });
}

test('decimal string ports retain compatibility', async (t) => {
  const { injector } = mockNetwork(t);
  injector.port = String(port);
  assert.equal(await injector.scan(), 1);
});

for (const targets of [null, {}, 'invalid', [null], [1], [{ ...target(), id: null }], [{ ...target(), webSocketDebuggerUrl: {} }]]) {
  test(`malformed target list is rejected safely: ${JSON.stringify(targets)}`, async (t) => {
    const { injector, sockets, messages } = mockNetwork(t, targets);
    await assert.rejects(listTargets(port));
    assert.equal(await injector.scan(), 0);
    assert.deepEqual(sockets, []);
    assert.deepEqual(messages, []);
  });
}

test('discovery failures never create a connection', async (t) => {
  const { injector, sockets } = mockNetwork(t);
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('fixture timeout'); });
  await assert.rejects(listTargets(port), /timeout/);
  assert.equal(await isPortOpen(port), false);
  assert.equal(await injector.scan(), 0);
  assert.deepEqual(sockets, []);
});


test('statistics and quota bindings request separate refreshes without consuming page-supplied arguments', async (t) => {
  const { injector, messages, instances } = mockNetwork(t);
  let quota = 0, insights = 0;
  injector.onRefresh = () => quota++;
  injector.onInsights = () => insights++;
  assert.equal(await injector.scan(), 1);
  assert.deepEqual(messages.filter(m => m.method === 'Runtime.addBinding').map(m => m.params.name), ['__sidequotaRefresh', '__sidequotaInsights']);
  const emit = (name) => instances[0].dispatchEvent(new MessageEvent('message', { data: JSON.stringify({ method: 'Runtime.bindingCalled', params: { name, payload: 'untrusted-page-text' } }) }));
  emit('__sidequotaInsights');
  assert.equal(insights, 1);
  assert.equal(quota, 0);
  emit('__sidequotaRefresh');
  assert.equal(insights, 1);
  assert.equal(quota, 1);
  emit('unrelatedBinding');
  assert.equal(insights, 1);
  assert.equal(quota, 1);
  await injector.removeAll();
});

// ---- P2-4 / P2-8 / P2-10 / migration (REG-10, REG-14, REG-15, MIG-06, MIG-10) ----
import { CdpSession } from '../src/cdp.js';
import { LEGACY_PAGE_CLEANUP } from '../src/legacy.js';
import { MARK } from '../src/log.js';

test('REG-10: a CDP call to a frozen renderer times out instead of piling up', async () => {
  const ws = new EventTarget();
  ws.send = () => {};
  ws.close = () => ws.dispatchEvent(new Event('close'));
  const s = new CdpSession(ws, { timeoutMs: 20 });
  const t0 = Date.now();
  await assert.rejects(s.send('Runtime.evaluate', {}), /timed out/);
  assert.ok(Date.now() - t0 < 1000);
  assert.equal(s.pending.size, 0);
  const late = s.send('Runtime.evaluate', {}, 5000);
  s.close();
  await assert.rejects(late, /closed/, 'closing rejects what is still pending');
  await assert.rejects(s.send('Page.enable'), /closed/);
});

test('REG-10: overlapping scans create one session per window; a replaced session closing keeps the new one', async (t) => {
  const { injector, sockets, instances } = mockNetwork(t);
  await Promise.all([injector.scan(), injector.scan(), injector.scan()]);
  assert.equal(sockets.length, 1);
  assert.equal(injector.sessions.size, 1);
  const replacement = { close() {}, evaluate: async () => null };
  injector.sessions.set('window', replacement);
  instances[0].close();
  assert.strictEqual(injector.sessions.get('window'), replacement);
});

test('MIG-06 / MIG-10: the old widget is destroyed before ours is evaluated; only the new bindings exist', async (t) => {
  const { injector, messages } = mockNetwork(t);
  injector.widgetSource = 'void "widget"';
  await injector.scan();
  const evaluated = messages.filter((m) => m.method === 'Runtime.evaluate').map((m) => m.params.expression);
  const cleanup = evaluated.indexOf(LEGACY_PAGE_CLEANUP);
  const widget = evaluated.indexOf('void "widget"');
  assert.ok(cleanup >= 0 && widget > cleanup, 'legacy cleanup runs first');
  assert.ok(messages.some((m) => m.method === 'Page.addScriptToEvaluateOnNewDocument' && m.params.source === 'void "widget"'));
  assert.ok(evaluated.some((e) => e.startsWith('window.__sidequota && window.__sidequota.update(')));
  assert.equal(messages.some((m) => JSON.stringify(m).includes('__codexUsage')
    && !(m.method === 'Runtime.evaluate' && m.params.expression === LEGACY_PAGE_CLEANUP)), false);
});

test('REG-14: binding calls from isolated worlds or other frames are ignored; the page argument is never read', async (t) => {
  const { injector, instances } = mockNetwork(t);
  let quota = 0;
  injector.onRefresh = () => quota++;
  await injector.scan();
  const emit = (method, params) => instances[0].dispatchEvent(new MessageEvent('message', { data: JSON.stringify({ method, params }) }));
  emit('Runtime.executionContextCreated', { context: { id: 5, auxData: { isDefault: false, frameId: 'main' } } });
  emit('Runtime.executionContextCreated', { context: { id: 6, auxData: { isDefault: true, frameId: 'main' } } });
  emit('Runtime.bindingCalled', { name: '__sidequotaRefresh', executionContextId: 5, payload: 'x' });
  assert.equal(quota, 0, 'isolated world');
  emit('Runtime.bindingCalled', { name: '__sidequotaRefresh', executionContextId: 6, payload: 'x' });
  assert.equal(quota, 1);
  emit('Runtime.executionContextsCleared', {});
  emit('Runtime.bindingCalled', { name: '__sidequotaRefresh', executionContextId: 5 });
  assert.equal(quota, 2, 'unknown contexts stay allowed (the binding only requests a refresh)');
  await injector.removeAll();
});

test('REG-15 / REG-16: logs name the window by id only, and a failing window is logged once until it recovers', async (t) => {
  const { injector } = mockNetwork(t, [{ ...target(), title: 'Secret conversation title' }]);
  const logs = [];
  injector.log = (await import('../src/log.js')).withOnce((m) => logs.push(m));
  const realConnect = injector.connect;
  injector.connect = async () => { throw new Error('refused'); };
  for (let i = 0; i < 10; i++) await injector.scan();
  assert.deepEqual(logs, [`${MARK.injectFailed} target=window: refused`]);
  injector.connect = realConnect;
  await injector.scan();
  assert.deepEqual(logs.slice(1), [`${MARK.injected} target=window`]);
  assert.equal(logs.join('\n').includes('Secret'), false);
  await injector.removeAll();
});
