// Test harness: a small, dependency-free DOM for running the page scripts (widgetStrings.js, insightsView.js,
// widget.js) under node:vm. It implements only what those scripts use: elements and text, shadow
// roots, selectors, events with capture/bubble and composedPath, focus, popovers, innerHTML for the
// scripts' own static templates, and a fake clock with timers. Layout is supplied by the test.
import fs from 'node:fs';
import vm from 'node:vm';

const SVG_NS = 'http://www.w3.org/2000/svg';
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const kebab = (s) => s.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
const camel = (s) => s.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
const escText = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escAttr = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
const decode = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');

// ───── selectors: comma lists, descendant/child combinators, tag/#id/.class/[attr]/[attr=v]/:popover-open ─────
function splitTop(sel, sep) {
  const out = []; let depth = 0, quote = null, cur = '';
  for (const ch of sel) {
    if (quote) { if (ch === quote) quote = null; cur += ch; continue; }
    if (ch === '"' || ch === "'") { quote = ch; cur += ch; continue; }
    if (ch === '[' || ch === '(') depth++;
    if (ch === ']' || ch === ')') depth--;
    if (ch === sep && depth === 0) { out.push(cur); cur = ''; continue; }
    cur += ch;
  }
  out.push(cur);
  return out.map((s) => s.trim()).filter(Boolean);
}
function parseCompound(src) {
  const parts = [];
  const re = /^(\*|[a-zA-Z][\w-]*)|#([\w-]+)|\.([\w-]+)|\[\s*([\w:-]+)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|([^\]\s]+)))?\s*\]|:([\w-]+)/y;
  let i = 0;
  while (i < src.length) {
    re.lastIndex = i;
    const m = re.exec(src);
    if (!m || m[0] === '') throw new Error(`Unsupported selector: ${src}`);
    if (m[1]) parts.push({ tag: m[1].toLowerCase() });
    else if (m[2]) parts.push({ id: m[2] });
    else if (m[3]) parts.push({ cls: m[3] });
    else if (m[4]) parts.push({ attr: m[4], value: m[5] ?? m[6] ?? m[7] });
    else if (m[8]) parts.push({ pseudo: m[8] });
    i = re.lastIndex;
  }
  return parts;
}
const cache = new Map();
function parseSelector(sel) {
  if (cache.has(sel)) return cache.get(sel);
  const list = splitTop(sel, ',').map((complex) => {
    const tokens = complex.replace(/\s*>\s*/g, ' > ').split(/\s+/);
    const steps = [];
    let comb = ' ';
    for (const tok of tokens) {
      if (tok === '>') { comb = '>'; continue; }
      steps.push({ comb, parts: parseCompound(tok) });
      comb = ' ';
    }
    return steps;
  });
  cache.set(sel, list);
  return list;
}
function matchCompound(el, parts) {
  for (const p of parts) {
    if (p.tag && p.tag !== '*' && el.localName.toLowerCase() !== p.tag) return false;
    if (p.id && el.getAttribute('id') !== p.id) return false;
    if (p.cls && !el.classList.contains(p.cls)) return false;
    if (p.attr) { if (!el.hasAttribute(p.attr)) return false; if (p.value !== undefined && el.getAttribute(p.attr) !== p.value) return false; }
    if (p.pseudo === 'popover-open' && !el._popoverOpen) return false;
    if (p.pseudo && p.pseudo !== 'popover-open') return false;
  }
  return true;
}
function matchSteps(el, steps, i) {
  if (!matchCompound(el, steps[i].parts)) return false;
  if (i === 0) return true;
  const comb = steps[i].comb;
  let p = el.parentElement;
  if (comb === '>') return !!p && matchSteps(p, steps, i - 1);
  for (; p; p = p.parentElement) if (matchSteps(p, steps, i - 1)) return true;
  return false;
}
const matches = (el, sel) => parseSelector(sel).some((steps) => matchSteps(el, steps, steps.length - 1));

// ───── events ─────
export class FakeEvent {
  constructor(type, init = {}) {
    Object.assign(this, init);
    this.type = type; this.bubbles = !!init.bubbles; this.defaultPrevented = false;
    this._stop = false; this._stopNow = false; this._path = []; this.target = null; this.currentTarget = null;
  }
  preventDefault() { this.defaultPrevented = true; }
  stopPropagation() { this._stop = true; }
  stopImmediatePropagation() { this._stop = true; this._stopNow = true; }
  composedPath() { return this._path.slice(); }
}
class Target {
  constructor() { this._listeners = []; }
  addEventListener(type, fn, opts) {
    if (typeof fn !== 'function') return;
    const capture = opts === true || !!(opts && opts.capture);
    if (this._listeners.some((l) => l.type === type && l.fn === fn && l.capture === capture)) return;
    this._listeners.push({ type, fn, capture, once: !!(opts && opts.once) });
  }
  removeEventListener(type, fn, opts) {
    const capture = opts === true || !!(opts && opts.capture);
    this._listeners = this._listeners.filter((l) => !(l.type === type && l.fn === fn && l.capture === capture));
  }
  _invoke(event, capture) {
    for (const l of this._listeners.slice()) {
      if (l.type !== event.type || (capture !== null && l.capture !== capture)) continue;
      if (l.once) this.removeEventListener(l.type, l.fn, l.capture);
      event.currentTarget = this;
      l.fn.call(this, event);
      if (event._stopNow) return;
    }
  }
  dispatchEvent(event) {
    const path = [];
    for (let n = this; n; ) {
      path.push(n);
      if (n.nodeType === 11 && n.host) n = n.host;
      else if (n.nodeType === 9) n = n.defaultView || null;
      else n = n.parentNode || null;
    }
    event.target = this; event._path = path;
    for (let i = path.length - 1; i > 0 && !event._stop; i--) path[i]._invoke(event, true);
    if (!event._stop) this._invoke(event, null);
    if (event.bubbles) for (let i = 1; i < path.length && !event._stop; i++) path[i]._invoke(event, false);
    return !event.defaultPrevented;
  }
}

// ───── nodes ─────
class Node extends Target {
  constructor(doc) { super(); this.ownerDocument = doc; this.parentNode = null; this.childNodes = []; }
  get parentElement() { return this.parentNode && this.parentNode.nodeType === 1 ? this.parentNode : null; }
  get children() { return this.childNodes.filter((n) => n.nodeType === 1); }
  get childElementCount() { return this.children.length; }
  get firstChild() { return this.childNodes[0] || null; }
  get lastChild() { return this.childNodes[this.childNodes.length - 1] || null; }
  get firstElementChild() { return this.children[0] || null; }
  get previousElementSibling() { if (!this.parentNode) return null; const s = this.parentNode.children; return s[s.indexOf(this) - 1] || null; }
  get nextElementSibling() { if (!this.parentNode) return null; const s = this.parentNode.children; const i = s.indexOf(this); return i < 0 ? null : s[i + 1] || null; }
  get isConnected() {
    for (let n = this; n; n = n.nodeType === 11 && n.host ? n.host : n.parentNode) if (n.nodeType === 9) return true;
    return false;
  }
  getRootNode() { let n = this; while (n.parentNode) n = n.parentNode; return n; }
  get textContent() { return this.childNodes.map((n) => (n.nodeType === 8 ? '' : n.textContent)).join(''); }
  set textContent(v) { this.replaceChildren(); if (v !== null && v !== undefined && String(v) !== '') this.append(String(v)); }
  _adopt(nodes) {
    const out = [];
    for (const n of nodes) {
      if (n === null || n === undefined) continue;
      if (typeof n !== 'object') { out.push(this.ownerDocument.createTextNode(String(n))); continue; }
      if (n.nodeType === 11 && !n.host) { out.push(...n.childNodes.slice()); n.childNodes.forEach((c) => { c.parentNode = null; }); n.childNodes = []; continue; }
      out.push(n);
    }
    for (const n of out) if (n.parentNode) n.parentNode._detach(n);
    return out;
  }
  _detach(n) { const i = this.childNodes.indexOf(n); if (i >= 0) this.childNodes.splice(i, 1); n.parentNode = null; }
  _insertAt(index, nodes) { const list = this._adopt(nodes); for (const n of list) n.parentNode = this; this.childNodes.splice(index, 0, ...list); }
  append(...nodes) { this._insertAt(this.childNodes.length, nodes); }
  prepend(...nodes) { this._insertAt(0, nodes); }
  appendChild(n) { this.append(n); return n; }
  insertBefore(n, ref) { const i = ref ? this.childNodes.indexOf(ref) : this.childNodes.length; this._insertAt(i < 0 ? this.childNodes.length : i, [n]); return n; }
  removeChild(n) { this._detach(n); return n; }
  replaceChildren(...nodes) { for (const c of this.childNodes) c.parentNode = null; this.childNodes = []; this.append(...nodes); }
  remove() { if (this.parentNode) this.parentNode._detach(this); }
  before(...nodes) { const p = this.parentNode; if (!p) return; p._insertAt(p.childNodes.indexOf(this), nodes); }
  after(...nodes) { const p = this.parentNode; if (!p) return; p._insertAt(p.childNodes.indexOf(this) + 1, nodes); }
  replaceWith(...nodes) { const p = this.parentNode; if (!p) return; const i = p.childNodes.indexOf(this); p._detach(this); p._insertAt(i, nodes); }
  contains(n) { for (; n; n = n.parentNode) if (n === this) return true; return false; }
  *_descendants() { for (const c of this.childNodes) if (c.nodeType === 1) { yield c; yield* c._descendants(); } }
  querySelectorAll(sel) { const out = []; for (const e of this._descendants()) if (matches(e, sel)) out.push(e); return out; }
  querySelector(sel) { for (const e of this._descendants()) if (matches(e, sel)) return e; return null; }
  getElementById(id) { for (const e of this._descendants()) if (e.getAttribute('id') === id) return e; return null; }
}
class Text extends Node {
  constructor(doc, data) { super(doc); this.nodeType = 3; this.data = data; }
  get textContent() { return this.data; }
  set textContent(v) { this.data = String(v); }
  get nodeValue() { return this.data; }
}
function styleObject() {
  const props = {};
  const api = {
    setProperty(k, v) { props[k] = String(v); },
    removeProperty(k) { delete props[k]; },
    getPropertyValue(k) { return props[k] ?? ''; },
  };
  return new Proxy(props, {
    get(t, k) { if (k in api) return api[k]; return typeof k === 'string' ? (t[k] ?? '') : undefined; },
    set(t, k, v) { t[k] = v === null ? '' : String(v); return true; },
  });
}
const RECT0 = { top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0 };
const fullRect = (r) => {
  const top = r.top ?? 0, left = r.left ?? 0;
  const width = r.width ?? ((r.right ?? left) - left), height = r.height ?? ((r.bottom ?? top) - top);
  return { top, left, width, height, right: r.right ?? left + width, bottom: r.bottom ?? top + height, x: left, y: top };
};
class Element extends Node {
  constructor(doc, name, ns) {
    super(doc);
    this.nodeType = 1; this.namespaceURI = ns; this.localName = name;
    this.tagName = ns === SVG_NS ? name : name.toUpperCase();
    this._attrs = new Map(); this.style = styleObject(); this.shadowRoot = null; this._popoverOpen = false;
    const el = this;
    this.dataset = new Proxy({}, {
      get: (_, k) => (typeof k === 'string' && el.hasAttribute(`data-${kebab(k)}`) ? el.getAttribute(`data-${kebab(k)}`) : undefined),
      set: (_, k, v) => { el.setAttribute(`data-${kebab(k)}`, String(v)); return true; },
      has: (_, k) => el.hasAttribute(`data-${kebab(k)}`),
      deleteProperty: (_, k) => { el.removeAttribute(`data-${kebab(k)}`); return true; },
      ownKeys: () => [...el._attrs.keys()].filter((a) => a.startsWith('data-')).map((a) => camel(a.slice(5))),
      getOwnPropertyDescriptor: (_, k) => (el.hasAttribute(`data-${kebab(k)}`) ? { enumerable: true, configurable: true, value: el.getAttribute(`data-${kebab(k)}`) } : undefined),
    });
    this.classList = {
      contains: (c) => el.className.split(/\s+/).includes(c),
      add: (...cs) => { const s = new Set(el.className.split(/\s+/).filter(Boolean)); cs.forEach((c) => s.add(c)); el.className = [...s].join(' '); },
      remove: (...cs) => { el.className = el.className.split(/\s+/).filter((c) => c && !cs.includes(c)).join(' '); },
      toggle: (c, force) => { const on = force === undefined ? !el.classList.contains(c) : !!force; if (on) el.classList.add(c); else el.classList.remove(c); return on; },
    };
  }
  getAttribute(n) { return this._attrs.has(n) ? this._attrs.get(n) : null; }
  setAttribute(n, v) { this._attrs.set(String(n), String(v)); }
  hasAttribute(n) { return this._attrs.has(n); }
  removeAttribute(n) { this._attrs.delete(n); }
  toggleAttribute(n, force) { const on = force === undefined ? !this.hasAttribute(n) : !!force; if (on) { if (!this.hasAttribute(n)) this.setAttribute(n, ''); } else this.removeAttribute(n); return on; }
  get attributes() { return [...this._attrs].map(([name, value]) => ({ name, value })); }
  get className() { return this.getAttribute('class') || ''; }
  set className(v) { this.setAttribute('class', v); }
  get id() { return this.getAttribute('id') || ''; }
  set id(v) { this.setAttribute('id', v); }
  get title() { return this.getAttribute('title') || ''; }
  set title(v) { this.setAttribute('title', v); }
  get type() { return this.getAttribute('type') || ''; }
  set type(v) { this.setAttribute('type', v); }
  get lang() { return this.getAttribute('lang') || ''; }
  set lang(v) { this.setAttribute('lang', v); }
  get hidden() { return this.hasAttribute('hidden'); }
  set hidden(v) { this.toggleAttribute('hidden', !!v); }
  get disabled() { return this.hasAttribute('disabled'); }
  set disabled(v) { this.toggleAttribute('disabled', !!v); }
  get tabIndex() { const v = this.getAttribute('tabindex'); return v === null ? (/^(button|a|input|select|textarea)$/.test(this.localName) ? 0 : -1) : Number(v); }
  set tabIndex(v) { this.setAttribute('tabindex', String(v)); }
  matches(sel) { return matches(this, sel); }
  closest(sel) { for (let e = this; e; e = e.parentElement) if (matches(e, sel)) return e; return null; }
  attachShadow({ mode = 'open' } = {}) { this.shadowRoot = new ShadowRoot(this.ownerDocument, this, mode); return this.shadowRoot; }
  showPopover() { this._popoverOpen = true; }
  hidePopover() { this._popoverOpen = false; }
  getBBox() { return { x: 0, y: 0, width: 0, height: 0 }; }
  getBoundingClientRect() {
    const fn = this.ownerDocument._layout;
    const r = (typeof this.__rect === 'function' ? this.__rect() : this.__rect) || (fn && fn(this)) || null;
    return r ? fullRect(r) : { ...RECT0 };
  }
  get offsetWidth() { return this.__offsetWidth ?? this.getBoundingClientRect().width / (this.__scale || this.ownerDocument._scale || 1); }
  get offsetHeight() { return this.__offsetHeight ?? this.getBoundingClientRect().height / (this.__scale || this.ownerDocument._scale || 1); }
  get clientWidth() { return this.__clientWidth ?? this.offsetWidth; }
  get clientHeight() { return this.__clientHeight ?? this.offsetHeight; }
  get scrollHeight() { return this.__scrollHeight ?? this.clientHeight; }
  focus() {
    const doc = this.ownerDocument;
    if (doc._focused === this) return;
    doc._focused = this;
    this.dispatchEvent(new FakeEvent('focus', { bubbles: false }));
    this.dispatchEvent(new FakeEvent('focusin', { bubbles: true }));
  }
  blur() { if (this.ownerDocument._focused === this) this.ownerDocument._focused = null; }
  click() { this.dispatchEvent(new FakeEvent('click', { bubbles: true, button: 0 })); }
  get innerHTML() { return this.childNodes.map(serialize).join(''); }
  set innerHTML(markup) { this.replaceChildren(...parseMarkup(this.ownerDocument, String(markup), this.namespaceURI === SVG_NS)); }
  get outerHTML() { return serialize(this); }
}
class ShadowRoot extends Node {
  constructor(doc, host, mode) { super(doc); this.nodeType = 11; this.host = host; this.mode = mode; }
  get activeElement() {
    for (let f = this.ownerDocument._focused; f; ) {
      const r = f.getRootNode();
      if (r === this) return f;
      if (r.nodeType === 11 && r.host) f = r.host; else return null;
    }
    return null;
  }
  get innerHTML() { return this.childNodes.map(serialize).join(''); }
}
class Fragment extends Node { constructor(doc) { super(doc); this.nodeType = 11; this.host = null; } }
class Comment extends Node { constructor(doc, data) { super(doc); this.nodeType = 8; this.data = data; } get textContent() { return ''; } }

function serialize(n) {
  if (n.nodeType === 3) return escText(n.data);
  if (n.nodeType === 8) return `<!--${n.data}-->`;
  const attrs = n.attributes.map(({ name, value }) => ` ${name}="${escAttr(value)}"`).join('');
  if (VOID.has(n.localName) && n.namespaceURI !== SVG_NS) return `<${n.localName}${attrs}>`;
  return `<${n.localName}${attrs}>${n.childNodes.map(serialize).join('')}</${n.localName}>`;
}
// Parses the scripts' own static templates (well-formed HTML/SVG); not a general HTML parser.
function parseMarkup(doc, markup, inSvg) {
  const top = doc.createDocumentFragment();
  const stack = [{ node: top, svg: inSvg }];
  const re = /<!--([\s\S]*?)-->|<\/([a-zA-Z][\w:-]*)\s*>|<([a-zA-Z][\w:-]*)((?:\s+[^\s=>/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*(\/?)>|([^<]+)|</g;
  let m;
  while ((m = re.exec(markup))) {
    const cur = stack[stack.length - 1];
    if (m[1] !== undefined) cur.node.append(new Comment(doc, m[1]));
    else if (m[2]) { for (let i = stack.length - 1; i > 0; i--) if (stack[i].node.localName === m[2]) { stack.length = i; break; } }
    else if (m[3]) {
      const name = m[3];
      const svg = cur.svg || name === 'svg';
      const el = svg ? doc.createElementNS(SVG_NS, name) : doc.createElement(name);
      const attrRe = /([^\s=>/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
      let a;
      while ((a = attrRe.exec(m[4] || ''))) el.setAttribute(a[1], decode(a[2] ?? a[3] ?? a[4] ?? ''));
      cur.node.append(el);
      if (!m[5] && !(VOID.has(name.toLowerCase()) && !svg)) stack.push({ node: el, svg: svg && name !== 'foreignObject' });
    } else if (m[6] !== undefined) cur.node.append(doc.createTextNode(decode(m[6])));
    else cur.node.append(doc.createTextNode('<'));
  }
  return top.childNodes.slice();
}

class Document extends Node {
  constructor() {
    super(null);
    this.ownerDocument = this; this.nodeType = 9; this.readyState = 'complete'; this.hidden = false; this.defaultView = null;
    this._focused = null; this._layout = null; this._hasFocus = true;
    this.documentElement = this.createElement('html');
    this.head = this.createElement('head');
    this.body = this.createElement('body');
    this.documentElement.append(this.head, this.body);
    this.append(this.documentElement);
  }
  createElement(name) { return new Element(this, String(name).toLowerCase(), 'http://www.w3.org/1999/xhtml'); }
  createElementNS(ns, name) { return new Element(this, name, ns); }
  createTextNode(data) { return new Text(this, String(data)); }
  createDocumentFragment() { return new Fragment(this); }
  hasFocus() { return this._hasFocus; }
  get activeElement() {
    const f = this._focused;
    if (!f || !f.isConnected) return this.body;
    let e = f;
    while (e.getRootNode() !== this) { const r = e.getRootNode(); if (!r.host) return this.body; e = r.host; }
    return e;
  }
}

// ───── clock and timers ─────
export function createClock(start = Date.UTC(2026, 10, 27, 2, 0, 0)) {
  let now = start, seq = 0;
  const timers = new Map();
  const add = (fn, ms, every, args) => { const id = ++seq; timers.set(id, { at: now + Math.max(0, Number(ms) || 0), fn, every, args }); return id; };
  const clock = {
    now: () => now,
    setTimeout: (fn, ms, ...args) => add(fn, ms, 0, args),
    setInterval: (fn, ms, ...args) => add(fn, ms, Math.max(1, Number(ms) || 0), args),
    clearTimeout: (id) => { timers.delete(id); },
    clearInterval: (id) => { timers.delete(id); },
    // Run every timer that is due within `ms`, in time order; repeating timers fire once per due slot.
    advance(ms = 0) {
      const end = now + ms;
      for (let guard = 0; guard < 100000; guard++) {
        let next = null;
        for (const [id, t] of timers) if (t.at <= end && (!next || t.at < next[1].at || (t.at === next[1].at && id < next[0]))) next = [id, t];
        if (!next) break;
        const [id, t] = next;
        now = Math.max(now, t.at);
        if (t.every) t.at = now + t.every; else timers.delete(id);
        if (typeof t.fn === 'function') t.fn(...t.args);
      }
      now = Math.max(now, end);
    },
    // Move the wall clock without running timers, like a machine asleep or a frozen page.
    jump(ms) { now += ms; },
    pending: () => timers.size,
  };
  return clock;
}

// ───── a mock Codex page with an icon rail and a page-script loader ─────
export function createPage({ lang = 'zh-CN', navigatorLanguage = 'zh-CN', anchorLabel = '用量', stored = {}, storageThrows = false, color = 'rgb(20, 20, 20)', clock = createClock(), innerWidth = 1280, innerHeight = 900 } = {}) {
  const doc = new Document();
  doc.documentElement.setAttribute('lang', lang);
  const store = new Map(Object.entries(stored));
  const localStorage = {
    getItem(k) { if (storageThrows) throw new Error('Storage unavailable'); return store.has(k) ? store.get(k) : null; },
    setItem(k, v) { if (storageThrows) throw new Error('Storage unavailable'); store.set(k, String(v)); },
    removeItem(k) { if (storageThrows) throw new Error('Storage unavailable'); store.delete(k); },
  };
  const RealDate = Date;
  class FakeDate extends RealDate {
    constructor(...a) { if (a.length === 0) super(clock.now()); else super(...a); }
    static now() { return clock.now(); }
  }
  const observed = new Set();
  const mutationObservers = new Set();
  const win = {
    document: doc, localStorage, navigator: { language: navigatorLanguage }, Date: FakeDate,
    innerWidth, innerHeight, console,
    setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout, setInterval: clock.setInterval, clearInterval: clock.clearInterval,
    getComputedStyle: (el) => ({ color: el === doc.body ? color : 'rgb(0, 0, 0)', display: el.hidden ? 'none' : 'block', visibility: 'visible', position: el.__position || 'static', fontFamily: 'system-ui' }),
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    MutationObserver: class { constructor(cb) { this.cb = cb; } observe() { mutationObservers.add(this); } disconnect() { mutationObservers.delete(this); } },
    ResizeObserver: class { constructor(cb) { this.cb = cb; } observe(e) { observed.add(e); } disconnect() { observed.clear(); } },
    calls: { refresh: 0, insights: 0 },
  };
  const target = new Target();
  win._listeners = target._listeners;
  win._invoke = (e, capture) => target._invoke.call(win, e, capture);
  win.addEventListener = (...a) => target.addEventListener.apply(win, a);
  win.removeEventListener = (...a) => target.removeEventListener.apply(win, a);
  win.window = win;
  doc.defaultView = win;
  win.__sidequotaRefresh = () => { win.calls.refresh++; };
  win.__sidequotaInsights = () => { win.calls.insights++; };

  // Mock rail: a top block with navigation icons, a flexible spacer, and a bottom block holding the
  // native Usage button. The widget mounts before the bottom block (levelsUp: 1, position: before).
  const html = (tag, attrs = {}, ...kids) => { const e = doc.createElement(tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); e.append(...kids); return e; };
  const navIcons = Array.from({ length: 8 }, (_, i) => html('button', { 'aria-label': `Nav ${i}` }, doc.createElementNS(SVG_NS, 'svg')));
  const top = html('div', { class: 'top' }, ...navIcons);
  const spacer = html('div', { class: 'spacer' });
  const usage = html('button', { 'aria-label': anchorLabel }, doc.createElementNS(SVG_NS, 'svg'));
  const bottom = html('div', { class: 'bottom' }, usage, html('span', { class: 'avatar' }, 'AB'));
  const rail = html('nav', { id: 'rail' }, top, spacer, bottom);
  const app = html('div', { id: 'app' }, rail, html('main', {}, 'Conversation'));
  doc.body.append(app);

  const page = { doc, win, clock, store, observed, rail, top, spacer, bottom, usage, app, context: null };
  // Simulates a batch of DOM changes elsewhere on the page (e.g. a streaming reply).
  page.mutate = () => { for (const o of [...mutationObservers]) o.cb([], o); };
  page.load = (files, config) => {
    if (config) win.__sidequotaConfig = config;
    if (!page.context) page.context = vm.createContext(win);
    for (const f of files) {
      const src = typeof f === 'string' ? fs.readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8') : f.source;
      vm.runInContext(src, page.context, { filename: typeof f === 'string' ? f : f.name });
    }
    return win;
  };
  page.key = (target, key, init = {}) => { const e = new FakeEvent('keydown', { bubbles: true, key, ...init }); target.dispatchEvent(e); return e; };
  page.click = (target) => { const e = new FakeEvent('click', { bubbles: true }); target.dispatchEvent(e); return e; };
  return page;
}

export { SVG_NS };

// ───── widget loader: exposes closure internals to tests inside the VM only ─────
const HOOK = `
  globalThis.__sqTest = {
    get state() { return state; }, get tier() { return tier; }, get form() { return form; }, get density() { return density; },
    get compact() { return compact; }, get prefs() { return prefs; }, get L() { return L; }, get locale() { return locale; },
    get items() { return items; }, get popOpen() { return popOpen; }, get popView() { return popView; }, get activeTab() { return activeTab; },
    get host() { return host; }, get root() { return root; }, get pop() { return pop; }, get dock() { return dock; }, get live() { return live; },
    get tip() { return tip; }, get hostWidth() { return hostWidth; }, get graceUntil() { return graceUntil; }, get card() { return el; },
    view, windowsView, railPlan, tierHeight, chooseTier, measureFree, render, tick, openCard, closeCard, togglePop, activateItem,
    onDocClick, onKey, ensureMounted, manualRefresh, helperAlive, timeLabel, railTime, itemAria, availWidth, setPref, readPref,
    scheduleLayout, placePop, showTip, tipText,
    TH, STOP_MS, GRACE_MS, GAP_MS, HYST, SAFE, TODAY_MS, VERSION,
  };
  if (document.readyState === 'loading')`;
const widgetSource = fs.readFileSync(new URL('../src/widget.js', import.meta.url), 'utf8');
const hooked = widgetSource.replace(/\n {2}if \(document\.readyState === 'loading'\)/, HOOK);
if (hooked === widgetSource) throw new Error('widget.js test hook could not be installed');

export const DEFAULT_CONFIG = {
  mount: { anchorSelectors: ['button[aria-label="用量"]', 'button[aria-label="Usage"]'], levelsUp: 1, position: 'before' },
  thresholds: { warnRemainingPercent: 25, dangerRemainingPercent: 10 }, staleAfterSec: 600, insightsRefreshMs: 30000, version: '1.0.0-test',
};

// Icon-rail layout model: a column with [top block][flexible spacer][widget host][bottom block],
// like a flex column whose spacer shrinks to 0. The host's height comes from the widget's own
// intrinsic tier height (the stand-in for CSS layout). `scale` mimics an ancestor CSS zoom.
export function railLayout(page, { height = 800, top = 400, bottom = 84, width = 52, scale = 1, left = 0, y = 0, hostHeight } = {}) {
  const { doc, rail } = page;
  const api = () => page.win.__sqTest;
  const hostH = () => {
    if (typeof hostHeight === 'function') return hostHeight(api());
    const a = api();
    if (!a || !a.host || !a.host.isConnected || a.form !== 'rail') return 0;
    const h = a.tierHeight(a.tier, a.view());
    return h || 0;
  };
  const geo = () => {
    const hh = hostH();
    const spacer = Math.max(0, height - top - bottom - hh);
    return { hh, spacer, content: top + hh + bottom };
  };
  rail.__clientHeight = height;
  doc._scale = scale;
  Object.defineProperty(rail, '__scrollHeight', { configurable: true, get: () => Math.max(height, geo().content) });
  const icons = page.top.children;
  doc._layout = (el) => {
    const g = geo();
    const box = (t, h, w = width) => ({ top: y + t * scale, left, width: w * scale, height: h * scale });
    if (el === rail) return box(0, height);
    if (el === page.top) return box(0, top);
    const i = icons.indexOf(el.localName === 'svg' ? el.parentElement : el);
    if (i >= 0) { const step = top / icons.length; return box(step * i + 4, step - 8, 32); }
    if (el === page.spacer) return box(top, g.spacer);
    const a = api();
    const host = a && a.host;
    if (host && (el === host || el === a.dock)) return box(top + g.spacer, g.hh);
    if (el === page.bottom) return box(top + g.spacer + g.hh, bottom);
    if (el === page.usage || el.parentElement === page.usage) return box(top + g.spacer + g.hh + 8, 26, 26);
    return null;
  };
  // offsetWidth is unscaled while getBoundingClientRect is scaled, as with CSS zoom/transform.
  return {
    geo,
    set(next) {
      if (next.height !== undefined) height = next.height;
      if (next.top !== undefined) top = next.top;
      if (next.bottom !== undefined) bottom = next.bottom;
      if (next.width !== undefined) width = next.width;
      if (next.scale !== undefined) scale = next.scale;
      rail.__clientHeight = height;
      doc._scale = scale;
    },
  };
}

export function loadWidget(page, config = {}, { strings = true, insights = true } = {}) {
  const files = [];
  if (strings) files.push('widgetStrings.js');
  if (insights) files.push('insightsView.js');
  files.push({ name: 'widget.js', source: hooked });
  page.load(files, { ...DEFAULT_CONFIG, ...config });
  return page.win.__sqTest;
}
