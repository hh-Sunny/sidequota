// Minimal CDP client on Node's built-in WebSocket (no third-party dependencies).
import { PAGE_GLOBAL, BINDING_REFRESH, BINDING_INSIGHTS } from './paths.js';
import { LEGACY_PAGE_CLEANUP } from './legacy.js';
import { MARK, withOnce } from './log.js';

export const SEND_TIMEOUT_MS = 5000;

function validatePort(port) {
  if ((typeof port !== 'number' && (typeof port !== 'string' || !/^\d+$/.test(port))) ||
      !Number.isInteger(Number(port)) || Number(port) < 1 || Number(port) > 65535) {
    throw new Error('invalid debug port');
  }
  return Number(port);
}

function validateEndpoint(url, port) {
  // Literal loopback addresses only; never resolve "localhost" (no DNS, no IPv4 aliases).
  const authority = typeof url === 'string' && url.match(/^ws:\/\/(127\.0\.0\.1|\[::1\]):(\d+)(?:\/|$)/);
  if (!authority || Number(authority[2]) !== validatePort(port)) throw new Error('untrusted CDP endpoint');
  const endpoint = new URL(url);
  if (endpoint.protocol !== 'ws:' || endpoint.username || endpoint.password ||
      !['127.0.0.1', '[::1]'].includes(endpoint.hostname)) throw new Error('untrusted CDP endpoint');
}

export async function listTargets(port) {
  const res = await fetch(`http://127.0.0.1:${validatePort(port)}/json/list`, {
    redirect: 'error', signal: AbortSignal.timeout(1500),
  });
  if (!res.ok) throw new Error(`debug port answered ${res.status}`);
  const targets = await res.json();
  if (!Array.isArray(targets) || !targets.every((target) => target && typeof target === 'object' &&
      typeof target.id === 'string' && target.id.length > 0 && typeof target.type === 'string' &&
      typeof target.url === 'string' &&
      (target.webSocketDebuggerUrl === undefined || typeof target.webSocketDebuggerUrl === 'string'))) {
    throw new Error('invalid CDP target list');
  }
  return targets;
}

export async function isPortOpen(port) {
  try {
    const res = await fetch(`http://127.0.0.1:${validatePort(port)}/json/version`, {
      redirect: 'error', signal: AbortSignal.timeout(1500),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export function pickMainTargets(targets, filter) {
  return targets.filter(
    (t) =>
      t.type === 'page' &&
      t.webSocketDebuggerUrl &&
      String(t.url).startsWith(filter.urlPrefix) &&
      !filter.excludeUrlIncludes.some((s) => String(t.url).includes(s)),
  );
}

// Is the debugger on this port Codex? (An unrelated browser or Electron app may own it.)
// Returns { open, codex, targets } and never throws.
export async function probeDebugPort(port, filter, { list = listTargets, open = isPortOpen } = {}) {
  if (!(await open(port))) return { open: false, codex: false, targets: [] };
  try {
    const targets = await list(port);
    return { open: true, codex: targets.some((t) => t.type === 'page' && String(t.url).startsWith(filter.urlPrefix)), targets };
  } catch {
    return { open: true, codex: false, targets: [] };
  }
}

export class CdpSession {
  constructor(ws, { timeoutMs = SEND_TIMEOUT_MS } = {}) {
    this.ws = ws;
    this.timeoutMs = timeoutMs;
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
    this.closed = false;
    ws.addEventListener('message', (ev) => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch { return; }
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject, timer } = this.pending.get(msg.id);
        clearTimeout(timer);
        this.pending.delete(msg.id);
        msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
      } else if (msg.method) {
        (this.listeners.get(msg.method) || []).forEach((fn) => { try { fn(msg.params || {}); } catch {} });
      }
    });
    ws.addEventListener('close', () => {
      if (this.closed) return;
      this.closed = true;
      for (const { reject, timer } of this.pending.values()) { clearTimeout(timer); reject(new Error('CDP connection closed')); }
      this.pending.clear();
      (this.listeners.get('close') || []).forEach((fn) => { try { fn(); } catch {} });
    });
  }

  static connect(url, port, options) {
    validateEndpoint(url, port);
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(url);
      const timer = setTimeout(() => { try { ws.close(); } catch {} reject(new Error(`connection to ${url} timed out`)); }, SEND_TIMEOUT_MS);
      ws.addEventListener('open', () => { clearTimeout(timer); resolve(new CdpSession(ws, options)); }, { once: true });
      ws.addEventListener('error', () => { clearTimeout(timer); reject(new Error(`cannot connect to ${url}`)); }, { once: true });
    });
  }

  // Every call has a timeout: a paused or frozen renderer must not pile up promises.
  send(method, params = {}, timeoutMs = this.timeoutMs) {
    if (this.closed) return Promise.reject(new Error('CDP connection closed'));
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      // Not unref'd: the timer is what guarantees a pending call settles, so it must keep the
      // process alive until then (it is cleared on the reply or when the connection closes).
      const timer = setTimeout(() => {
        if (this.pending.delete(id)) reject(new Error(`${method} timed out`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      try { this.ws.send(JSON.stringify({ id, method, params })); } catch (e) { clearTimeout(timer); this.pending.delete(id); reject(e); }
    });
  }

  on(event, fn) {
    if (!this.listeners.has(event)) this.listeners.set(event, []);
    this.listeners.get(event).push(fn);
  }

  async evaluate(expression, timeoutMs) {
    const r = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, timeoutMs);
    if (r?.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r?.result?.value;
  }

  close() {
    try { this.ws.close(); } catch {}
  }
}

const call = (method, arg = '') => `window.${PAGE_GLOBAL} && window.${PAGE_GLOBAL}.${method}(${arg})`;

// Tracks which execution contexts belong to the main frame's default world, so bindings
// called from iframes or isolated worlds can be ignored. Unknown contexts stay allowed
// (best effort: the binding only ever means "please refresh" and is throttled).
class ContextFilter {
  constructor() { this.mainFrameId = null; this.contexts = new Map(); }
  created(ctx) {
    if (!ctx || typeof ctx.id !== 'number') return;
    const aux = ctx.auxData || {};
    this.contexts.set(ctx.id, { isDefault: aux.isDefault === true, frameId: aux.frameId ?? null });
  }
  destroyed(id) { this.contexts.delete(id); }
  cleared() { this.contexts.clear(); }
  allows(id) {
    if (typeof id !== 'number' || !this.contexts.has(id)) return true;
    const c = this.contexts.get(id);
    if (!c.isDefault) return false;
    return !this.mainFrameId || !c.frameId || c.frameId === this.mainFrameId;
  }
}

// Manages all main windows: inject the widget, push data, re-inject after reloads.
export class Injector {
  constructor({ port, filter, widgetSource, getPayload, log, onRefresh, onInsights, connect }) {
    this.port = port;
    this.filter = filter;
    this.widgetSource = widgetSource;
    this.getPayload = getPayload;
    this.log = withOnce(log || (() => {}));
    this.onRefresh = onRefresh || (() => {});
    this.onInsights = onInsights || (() => {});
    this.connect = connect || ((url, port) => CdpSession.connect(url, port));
    this.sessions = new Map(); // targetId -> CdpSession
    this.connecting = new Set();
  }

  async scan() {
    let targets;
    try {
      targets = pickMainTargets(await listTargets(this.port), this.filter);
    } catch {
      return 0;
    }
    await Promise.all(targets.map((t) => this.#attach(t)));
    return this.sessions.size;
  }

  async #attach(t) {
    // One session per target, even if two scans overlap.
    if (this.sessions.has(t.id) || this.connecting.has(t.id)) return;
    this.connecting.add(t.id);
    let s = null;
    try {
      s = await this.connect(t.webSocketDebuggerUrl, this.port);
      const contexts = new ContextFilter();
      s.on('close', () => { if (this.sessions.get(t.id) === s) this.sessions.delete(t.id); });
      s.on('Page.loadEventFired', () => this.#pushTo(s).catch(() => {}));
      s.on('Runtime.executionContextCreated', (p) => contexts.created(p.context));
      s.on('Runtime.executionContextDestroyed', (p) => contexts.destroyed(p.executionContextId));
      s.on('Runtime.executionContextsCleared', () => contexts.cleared());
      // The widget's buttons call these bindings. The payload is never read: a call only
      // means "please refresh", and calls from other frames / worlds are ignored.
      s.on('Runtime.bindingCalled', (p) => {
        if (!contexts.allows(p.executionContextId)) return;
        if (p.name === BINDING_REFRESH) this.onRefresh();
        else if (p.name === BINDING_INSIGHTS) this.onInsights();
      });
      try { contexts.mainFrameId = (await s.send('Page.getFrameTree'))?.frameTree?.frame?.id || null; } catch {}
      await s.send('Runtime.enable');
      await s.send('Runtime.addBinding', { name: BINDING_REFRESH });
      await s.send('Runtime.addBinding', { name: BINDING_INSIGHTS });
      await s.send('Page.enable');
      await s.send('Page.addScriptToEvaluateOnNewDocument', { source: this.widgetSource });
      // Migration: an older widget must be gone before ours mounts (only one widget at a time).
      try { await s.evaluate(LEGACY_PAGE_CLEANUP); } catch {}
      await s.evaluate(this.widgetSource);
      await this.#pushTo(s);
      this.sessions.set(t.id, s);
      this.log.recover(`inject:${t.id}`);
      // Target id only: window titles may contain conversation names.
      this.log(`${MARK.injected} target=${t.id}`);
    } catch (e) {
      this.log.once(`inject:${t.id}`, `${MARK.injectFailed} target=${t.id}: ${e.message}`);
      if (s) s.close();
    } finally {
      this.connecting.delete(t.id);
    }
  }

  async #pushTo(s) {
    const payload = JSON.stringify(this.getPayload());
    await s.evaluate(call('update', payload));
  }

  async pushAll() {
    await Promise.all([...this.sessions.values()].map((s) => this.#pushTo(s).catch(() => {})));
  }

  // Mount status per window, for doctor and logs.
  async status() {
    const results = await Promise.all([...this.sessions.values()].map((s) =>
      s.evaluate(`window.${PAGE_GLOBAL} ? window.${PAGE_GLOBAL}.status() : null`, 2000).catch(() => undefined)));
    return results.filter((r) => r !== undefined);
  }

  async anyFocused() {
    const results = await Promise.all([...this.sessions.values()].map((s) => s.evaluate('document.hasFocus()', 2000).catch(() => false)));
    return results.some(Boolean);
  }

  async removeAll() {
    await Promise.all([...this.sessions.values()].map(async (s) => {
      try { await s.evaluate(call('destroy'), 2000); } catch {}
      s.close();
    }));
    this.sessions.clear();
  }
}

// One-off evaluation in every main window (doctor, uninstall). Returns per-window results.
export async function evaluateInMainWindows(port, filter, expression, { connect = (u, p) => CdpSession.connect(u, p) } = {}) {
  let targets;
  try { targets = pickMainTargets(await listTargets(port), filter); } catch { return null; }
  const out = [];
  for (const t of targets) {
    let s;
    try {
      s = await connect(t.webSocketDebuggerUrl, port);
      out.push({ id: t.id, value: await s.evaluate(expression, 3000) });
    } catch (e) {
      out.push({ id: t.id, error: e.message });
    } finally {
      s?.close();
    }
  }
  return out;
}

export const STATUS_EXPRESSION = `window.${PAGE_GLOBAL} ? window.${PAGE_GLOBAL}.status() : null`;
export const DESTROY_EXPRESSION = `(() => { try { ${call('destroy')}; } catch (e) {} })()`;
