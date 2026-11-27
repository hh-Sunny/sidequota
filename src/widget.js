// SideQuota 侧栏组件：注入到 Codex 主窗口，在页面里运行（不能使用 Node API）。
// 注入时的拼接顺序：window.__sidequotaConfig = {...} + widgetStrings.js + insightsView.js + widget.js
// 安全约定：来自 payload 的字符串（窗口名、错误信息、模型名）和所有译文只通过 textContent 写入；
// innerHTML 只用于本文件内写死的 SVG 图标模板（只含数字）。
(function sidequotaWidget() {
  'use strict';
  const CFG = window.__sidequotaConfig || {};
  const VERSION = typeof CFG.version === 'string' && CFG.version.trim() ? CFG.version.trim() : 'dev';
  // 版本号 + 源码与配置的哈希：代码或配置变了就替换旧组件，完全相同时不重复挂载
  const BUILD = (() => {
    let src = '';
    try { src = sidequotaWidget.toString() + JSON.stringify(CFG); } catch { src = String(Math.random()); }
    let h = 0x811c9dc5;
    for (let i = 0; i < src.length; i++) { h ^= src.charCodeAt(i); h = Math.imul(h, 0x01000193); }
    return `${VERSION}+${(h >>> 0).toString(36)}`;
  })();
  if (window.__sidequota && window.__sidequota.build === BUILD) return;
  try { if (window.__sidequota && typeof window.__sidequota.destroy === 'function') window.__sidequota.destroy(); } catch {}
  // 旧名称的组件（迁移前注入的）：先销毁，保证侧栏里只有一个组件
  try { if (window.__codexUsageCountdown && typeof window.__codexUsageCountdown.destroy === 'function') window.__codexUsageCountdown.destroy(); } catch {}
  try { delete window.__codexUsageCountdown; } catch {}

  const S = window.__sidequotaStrings && typeof window.__sidequotaStrings.create === 'function' ? window.__sidequotaStrings : null;
  const makeI18n = (loc) => {
    if (S) return S.create(loc);
    const t = (k) => k;
    const none = () => '—';
    return { locale: 'zh-CN', t, parts: (k) => [k], fmt: { rail: none, full: none, long: none, deadline: none, ago: none, tokens: (n) => String(n), exact: (n) => String(n), clock: none } };
  };

  const DEFAULT_ANCHORS = ['button[aria-label="用量"]', 'button[aria-label="Usage"]'];
  const MOUNT = CFG.mount && typeof CFG.mount === 'object' ? CFG.mount : {};
  const ANCHORS = Array.isArray(MOUNT.anchorSelectors) && MOUNT.anchorSelectors.length ? MOUNT.anchorSelectors.filter((s) => typeof s === 'string') : DEFAULT_ANCHORS;
  // 配置里语法错误的选择器只检查一次：之后查找时跳过，并通过 status() 上报（doctor 和日志可见）
  const BAD_ANCHORS = ANCHORS.filter((s) => { try { document.querySelector(s); return false; } catch { return true; } });
  const GOOD_ANCHORS = ANCHORS.filter((s) => !BAD_ANCHORS.includes(s));
  const LEVELS_UP = Number.isInteger(MOUNT.levelsUp) && MOUNT.levelsUp >= 0 ? MOUNT.levelsUp : 1;
  const POSITION = MOUNT.position === 'after' ? 'after' : 'before';
  const num = (v, d) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
  const TH = { warn: num(CFG.thresholds && CFG.thresholds.warnRemainingPercent, 25), danger: num(CFG.thresholds && CFG.thresholds.dangerRemainingPercent, 10) };
  const STALE_MS = (num(CFG.staleAfterSec, 600) > 0 ? num(CFG.staleAfterSec, 600) : 600) * 1000;

  const STOP_MS = 120000; // 超过 120 秒没有收到推送才算"同步程序已停止"
  const GRACE_MS = 60000; // 页面计时器出现大间隔（睡眠唤醒、页面冻结）后，给心跳重新留出的宽限
  const GAP_MS = 10000; // 两次 tick 间隔超过它就认为页面刚恢复
  const TODAY_MS = 300000; // 今日 Token 最多每 5 分钟请求一次
  const TODAY_STALE_MS = 900000;
  const SAFE = 12, HYST = 16, NARROW_MAX = 120, COMPACT_MAX = 48, CARD_MAX = 340, CARD_MIN = 260;
  const TIERS = ['L', 'M', 'S', 'XS', 'P', 'H'];
  const STYLES = ['ring', 'hourglass', 'coffee', 'battery'];
  const RING_C = 2 * Math.PI * 15, INNER_C = 2 * Math.PI * 10;

  // ───────────────────────── 偏好（localStorage，失败静默） ─────────────────────────
  const KEY = (k) => `sidequota:${k}`, LEGACY = (k) => `chatgpt-usage-visualizer:${k}`;
  const store = () => { try { return typeof localStorage !== 'undefined' && localStorage ? localStorage : null; } catch { return null; } };
  const onOff = (v) => (v === true ? 'on' : v === false ? 'off' : v);
  const PREF_DEF = {
    style: { choices: STYLES, def: 'ring', cfg: () => CFG.style },
    time: { choices: ['countdown', 'deadline'], def: 'countdown', cfg: () => CFG.timeDisplay },
    density: { choices: ['auto', 'full', 'compact'], def: 'auto', cfg: () => CFG.density },
    today: { choices: ['on', 'off'], def: 'on', cfg: () => onOff(CFG.today) },
    pace: { choices: ['on', 'off'], def: 'on', cfg: () => onOff(CFG.pace) },
    lang: { choices: ['auto', 'zh-CN', 'en'], def: 'auto', cfg: () => null },
  };
  const validPref = (name, v) => typeof v === 'string' && PREF_DEF[name].choices.includes(v);
  // 旧键迁移（PRD 4.4 第 7 步）：新键不存在时复制旧值，确认写入成功后删除旧键；任何失败都静默
  function migrateStorage() {
    const ls = store();
    if (!ls) return;
    for (const k of ['style', 'time']) {
      try {
        if (ls.getItem(KEY(k)) !== null) continue;
        const old = ls.getItem(LEGACY(k));
        if (old === null || old === undefined) continue;
        ls.setItem(KEY(k), old);
        if (ls.getItem(KEY(k)) === old) ls.removeItem(LEGACY(k));
      } catch {}
    }
  }
  function readPref(name) {
    try {
      const ls = store();
      let v = ls ? ls.getItem(KEY(name)) : null;
      if (v === null && ls && (name === 'style' || name === 'time')) v = ls.getItem(LEGACY(name));
      if (name === 'style' && v === 'candle') v = 'battery'; // 旧版本的蜡烛样式已替换为电池
      if (validPref(name, v)) return v;
    } catch {}
    const c = PREF_DEF[name].cfg();
    return validPref(name, c) ? c : PREF_DEF[name].def;
  }
  migrateStorage();
  const prefs = {};
  for (const name of Object.keys(PREF_DEF)) prefs[name] = readPref(name);
  function writePref(name, v) {
    if (!validPref(name, v)) return;
    prefs[name] = v;
    try { const ls = store(); if (ls) ls.setItem(KEY(name), v); } catch {}
  }

  // ───────────────────────── 运行状态 ─────────────────────────
  let state = null; // { windows, syncedAt, source, error, insights }
  let lastInsights = null; // 最近一次 ready 的统计快照
  let lastPushAt = 0, lastTickAt = 0, graceUntil = 0;
  let host = null, root = null, dock = null, live = null, tip = null, pop = null;
  let insightsView = null, observer = null, timer = null, resizeObs = null, mountTimer = null, layoutPending = false, lastMountTry = 0;
  let widthTargets = [];
  let L = null, locale = null;
  let builtKey = null, baseKeyCache = null, tier = null, form = 'rail', density = 'full', compact = false;
  let items = []; // 当前看板里的可聚焦块：{ key, el, update }
  let rovingKey = null, ariaAt = 0;
  let popOpen = false, popView = 'quota', activeTab = 'quota', openerKey = null, popAnchorRatio = 0.5;
  let cardKey = null, cardParts = [];
  let refreshing = false, refreshTimer = null;
  let lastTodayRequestAt = 0, lastRailSize = '';
  // 本征高度估小了（例如字体行高与预期不同）时，guardOverflow 会降档；记下放不下的档位，
  // 侧栏尺寸变化前不再升回去，避免宿主 ResizeObserver 触发"升档 → 溢出 → 降档"的来回跳
  let capTier = null, capSize = '';
  let uid = 0;
  const sev = new Map(), resetMark = new Map(), prevRemain = new Map(), flowUntil = new Map(), pulseAt = new Map();
  let wasStopped = false;
  let tipTimer = null;
  let ctx2d, fontFamily = '';

  const now = () => Date.now();
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const helperAlive = () => !lastPushAt || now() - lastPushAt < STOP_MS || now() < graceUntil;
  const pushOverdue = () => !!lastPushAt && now() - lastPushAt >= STOP_MS;

  // ───────────────────────── DOM 小工具（只用 textContent 写文字） ─────────────────────────
  const NS = 'http://www.w3.org/2000/svg';
  function h(tag, attrs, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === null || v === undefined || v === false) continue;
      if (k === 'class') e.className = v;
      else if (k === 'text') e.textContent = v;
      else e.setAttribute(k, v === true ? '' : String(v));
    }
    for (const k of kids) if (k !== null && k !== undefined && k !== false) e.append(k);
    return e;
  }
  function sv(tag, attrs, ...kids) {
    const e = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs || {})) if (v !== null && v !== undefined) e.setAttribute(k, String(v));
    for (const k of kids) if (k) e.append(k);
    return e;
  }
  function setText(el, text) { if (el && el.textContent !== text) el.textContent = text; }
  function setAttr(el, name, value) {
    if (!el) return;
    if (value === null || value === undefined) { if (el.hasAttribute(name)) el.removeAttribute(name); return; }
    if (el.getAttribute(name) !== String(value)) el.setAttribute(name, String(value));
  }
  function setCls(el, cls) { if (el && el.getAttribute('class') !== cls) el.setAttribute('class', cls); }
  const hidden = (el) => { el.setAttribute('aria-hidden', 'true'); return el; };

  function isDark() {
    try {
      const c = getComputedStyle(document.body).color.match(/\d+(\.\d+)?/g);
      if (!c) return matchMedia('(prefers-color-scheme: dark)').matches;
      const [r, g, b] = c.map(Number);
      return (0.299 * r + 0.587 * g + 0.114 * b) > 140; // 文字偏亮 => 深色主题
    } catch { return false; }
  }

  // 文字宽度：浏览器里用 canvas 实测（跟随 Codex 字体），否则用文案表里的估算
  const measured = new Map();
  function measure(text, size, weight = 400) {
    const mk = `${weight}|${size}|${fontFamily}|${text}`;
    if (measured.has(mk)) return measured.get(mk);
    if (measured.size > 400) measured.clear();
    const w = measureRaw(text, size, weight);
    measured.set(mk, w);
    return w;
  }
  function measureRaw(text, size, weight) {
    if (ctx2d === undefined) {
      try { const c = document.createElement('canvas'); ctx2d = c && c.getContext ? c.getContext('2d') : null; } catch { ctx2d = null; }
    }
    const lines = String(text).split('\n');
    if (ctx2d) {
      ctx2d.font = `${weight} ${size}px ${fontFamily || 'system-ui, -apple-system, sans-serif'}`;
      return Math.max(...lines.map((l) => ctx2d.measureText(l).width));
    }
    return Math.max(...lines.map((l) => (S ? S.textWidth(l, size, weight) : l.length * size * 0.6)));
  }
  // 窄栏宽度红线：文字超过宿主内容宽度时缩小字号（不低于 8.5px）
  function fitText(el, text, size, weight = 400) {
    setText(el, text);
    const avail = availWidth();
    const sig = `${form}|${avail}|${size}|${weight}|${text}`;
    if (el.__sqFit === sig) return;
    el.__sqFit = sig;
    if (form !== 'rail') { if (el.style.fontSize) el.style.fontSize = ''; return; }
    const w = measure(text, size, weight);
    const next = w > avail ? `${Math.max(8.5, Math.floor(size * avail / w * 10) / 10)}px` : '';
    if (el.style.fontSize !== next) el.style.fontSize = next;
  }
  let hostWidth = 48, scale = 1;
  const availWidth = () => Math.max(24, hostWidth - 2);

  // ───────────────────────── 语言 ─────────────────────────
  function safeQuery(sel) { try { return document.querySelector(sel); } catch { return null; } }
  function findAnchor() {
    for (const sel of GOOD_ANCHORS) { const el = safeQuery(sel); if (el) return el; }
    return null;
  }
  function resolveLocale() {
    const a = findAnchor();
    const label = a ? (a.getAttribute && a.getAttribute('aria-label')) || '' : '';
    const docLang = document.documentElement && document.documentElement.lang;
    let navLang = '';
    try { navLang = typeof navigator !== 'undefined' && navigator ? navigator.language : ''; } catch {}
    if (!S) return 'zh-CN';
    return S.resolve({ preference: prefs.lang, config: CFG.locale, anchorLabel: label, documentLang: docLang, navigatorLanguage: navLang });
  }
  function applyLocale() {
    const next = resolveLocale();
    if (L && next === locale) return false;
    locale = next;
    L = makeI18n(locale);
    return true;
  }
  applyLocale();

  // ───────────────────────── 视图模型 ─────────────────────────
  function dataState() {
    if (!state) return 'loading';
    if (!state.syncedAt) return state.error ? 'failedNoData' : 'loading';
    if (now() - state.syncedAt > STALE_MS) return 'stale';
    if (state.error) return 'failed';
    return 'ok';
  }
  function windowLabel(w) {
    const m = Number(w.windowMinutes);
    if (Number.isFinite(m) && m > 0) {
      if (m >= 10000 && m <= 10200) return L.t('window.weekly');
      if (m % 1440 === 0) return L.t('window.days', { n: m / 1440 });
      if (m % 60 === 0) return L.t('window.hours', { n: m / 60 });
      return L.t('window.minutes', { n: m });
    }
    return typeof w.label === 'string' && w.label.trim() ? w.label.trim().slice(0, 24) : L.t('window.generic');
  }
  function windowsView(data) {
    const list = state && Array.isArray(state.windows) ? state.windows.filter((w) => w && typeof w === 'object') : [];
    const stale = data === 'stale';
    const seen = new Set();
    return list.map((w, i) => {
      const used = clamp(Number(w.usedPercent) || 0, 0, 100);
      const resetsAt = Number(w.resetsAt);
      const hasReset = Number.isFinite(resetsAt) && resetsAt > 0;
      const secs = hasReset ? Math.floor(resetsAt - now() / 1000) : null;
      const minutes = Number(w.windowMinutes) > 0 ? Number(w.windowMinutes) : null;
      const usedUp = used >= 100;
      const rem = 100 - used;
      const resetting = secs !== null && secs <= 0;
      const pctNum = usedUp ? 0 : rem > 0 && rem < 1 ? '<1' : Math.round(rem);
      const lv = stale ? 'stale' : resetting ? 'reset' : usedUp || rem <= TH.danger ? 'danger' : rem <= TH.warn ? 'warn' : 'ok';
      const severity = stale || resetting ? 0 : usedUp ? 3 : lv === 'danger' ? 2 : lv === 'warn' ? 1 : 0;
      let pace = null, hot = false, exhaustIn = null;
      if (minutes && secs !== null && secs > 0 && !usedUp && !stale) {
        const span = minutes * 60, elapsed = span - secs;
        if (elapsed > span * 0.1 && used >= 3) {
          pace = clamp(secs / span, 0, 1);
          exhaustIn = rem / (used / elapsed);
          hot = exhaustIn < secs;
        }
      }
      let key = minutes ? `m${minutes}` : `i${i}`;
      if (seen.has(key)) key += `-${i}`;
      seen.add(key);
      const label = windowLabel(w);
      return {
        key, label, generic: label === L.t('window.generic'), used, rem, f: usedUp || resetting ? 0 : clamp(rem, 0, 100) / 100,
        pctNum, pctText: resetting ? '—' : `${pctNum}%`, lv, severity, usedUp, resetting, secs,
        resetsAt: hasReset ? resetsAt : null, minutes, pace, hot, exhaustIn,
      };
    });
  }
  const titleOf = (w) => (w.generic ? w.label : L.t('window.title', { label: w.label }));
  const ariaName = (w) => (w.generic ? '' : w.label);
  function railTime(w) {
    if (w.resetting) return L.t('rail.resetting');
    if (prefs.time === 'deadline' && w.resetsAt) return L.fmt.deadline(w.resetsAt, { narrow: true, nowMs: now() });
    return L.fmt.rail(w.secs);
  }
  function rowTime(w) {
    if (w.resetting) return `${L.t('rail.resetting')}…`;
    const verb = L.t(`verb.${prefs.style}`);
    if (w.usedUp) return L.t('row.usedUp', { t: L.fmt.rail(w.secs) });
    if (prefs.time === 'deadline' && w.resetsAt) return L.t('row.at', { t: L.fmt.deadline(w.resetsAt, { row: true, nowMs: now() }), verb });
    return L.t('row.in', { t: L.fmt.rail(w.secs), verb });
  }
  function shortTime(w) { return railTime(w).replace('\n', ' '); }
  function whenPhrase(w) {
    const verb = L.t(`verb.${prefs.style}`);
    if (prefs.time === 'deadline' && w.resetsAt) return L.t('rail.when.at', { t: L.fmt.deadline(w.resetsAt, { nowMs: now() }), verb });
    return L.t('rail.when.in', { t: L.fmt.long(w.secs), verb });
  }
  function shortAria(w) { return L.t('rail.item.short', { label: ariaName(w), pct: w.pctNum, when: whenPhrase(w) }).trim(); }
  function itemAria(w) {
    if (w.resetting) return L.t('rail.item.resetting', { label: ariaName(w) }).trim();
    if (w.usedUp) return L.t('rail.item.usedUp', { label: ariaName(w), t: L.fmt.long(w.secs) }).trim();
    return L.t('rail.item.aria', { label: ariaName(w), pct: w.pctNum, when: whenPhrase(w) }).trim();
  }
  function timeLabel() {
    const full = L.t(`label.${prefs.style}.${prefs.time}`);
    if (form === 'rail' && measure(full, compact ? 10 : 11) > availWidth()) return L.t(`label.short.${prefs.time}`);
    return full;
  }
  function tightest(ws) {
    return ws.slice().sort((a, b) => (a.usedUp ? 0 : a.rem) - (b.usedUp ? 0 : b.rem) || (a.minutes || 0) - (b.minutes || 0))[0];
  }
  function todayData() {
    const ins = state && state.insights;
    if (prefs.today !== 'on' || !ins || typeof ins !== 'object' || ins.status === 'disabled') return null;
    const snap = ins.status === 'ready' ? ins : lastInsights;
    const day = snap && snap.ranges && snap.ranges.day;
    const week = snap && snap.ranges && snap.ranges.week;
    const total = day && day.totals && typeof day.totals.totalTokens === 'number' ? day.totals.totalTokens : null;
    const daily = week && Array.isArray(week.daily) ? week.daily.slice(-7).map((d) => (d && Number(d.totalTokens) > 0 ? Number(d.totalTokens) : 0)) : [];
    const age = snap && snap.scannedAt ? now() - snap.scannedAt : null;
    return { total, daily, stale: age !== null && age > TODAY_STALE_MS, scannedAt: snap ? snap.scannedAt : null };
  }
  function pipLevel(v) {
    if (v.stopped || v.data === 'failedNoData') return 'danger';
    const worst = Math.max(0, ...v.ws.map((w) => w.severity));
    if (worst >= 2) return 'danger';
    if (worst === 1 || v.data === 'failed') return 'warn';
    if (v.data === 'stale') return 'stale';
    return null;
  }
  function view() {
    const data = dataState();
    const stopped = !!lastPushAt && !helperAlive();
    const ws = windowsView(data);
    const today = todayData();
    return { data, stopped, ws, today, tight: ws.length ? tightest(ws) : null };
  }

  // ───────────────────────── 档位：本征高度（与 CSS 保持一致） ─────────────────────────
  const small = (t) => t === 'S' || t === 'XS';
  function ringSize(t) { return small(t) ? (compact ? 24 : 28) : compact ? 30 : 36; }
  function iconHeight(t) {
    if (prefs.style === 'ring') return ringSize(t);
    if (small(t)) return compact ? 26 : 30;
    return compact ? { hourglass: 35, coffee: 35, battery: 40 }[prefs.style] : { hourglass: 42, coffee: 41, battery: 48 }[prefs.style];
  }
  const lblH = (t) => (small(t) ? 12 : compact ? 13 : 14);
  const linesOf = (text) => String(text).split('\n').length;
  function statusText(kind) {
    return kind === 'failed' ? L.t('rail.syncFailed') : kind === 'staleEmpty' ? L.t('rail.stale') : kind === 'unlimited' ? L.t('rail.unlimited') : L.t('rail.syncing');
  }
  function itemHeight(it, t) {
    const B = (x) => Math.max(44, x);
    switch (it.kind) {
      case 'sep': return 1;
      case 'stop': return 13;
      case 'pip': return 12;
      case 'today': return B(6 + lblH(t) + 2 + 14 + 2 + 14);
      case 'skel': return B(6 + 6 + 2 + ringSize(t) + 2 + 6);
      case 'status': return B(6 + lblH(t) + 2 + ringSize(t) + 2 + 13 * (measure(statusText(it.status), 10) > availWidth() ? 2 : 1));
      case 'single': {
        // 百分比都在图标下方单独一行（双环的内圈放不下，见 dualRing）
        const icon = prefs.style === 'ring' ? (compact ? 30 : 34) : iconHeight('S');
        return B(6 + icon + 2 + 15 + 13 * linesOf(railTime(it.w)));
      }
      case 'win': {
        const pct = prefs.style === 'ring' && ringPctInside(ringSize(t)) ? 0 : 15;
        const cd = 13 * linesOf(railTime(it.w));
        return B(small(t) ? 6 + lblH(t) + 2 + iconHeight(t) + 2 + pct + cd : 6 + lblH(t) + 2 + iconHeight(t) + 2 + pct + lblH(t) + 2 + cd);
      }
      default: return 0;
    }
  }
  function heightOf(list, t) {
    if (!list.length) return 0;
    const gap = small(t) ? 8 : t === 'P' ? 3 : 12;
    const pad = t === 'P' ? 4 : 14;
    return pad + list.reduce((s, it) => s + itemHeight(it, t), 0) + gap * (list.length - 1);
  }
  function emptyKind(v) {
    return v.data === 'loading' ? 'loading' : v.data === 'failedNoData' ? 'failed' : v.data === 'stale' ? 'staleEmpty' : 'unlimited';
  }
  // 返回某个档位要渲染的条目；该档位不适用时返回 null
  function railPlan(t, v) {
    const list = [];
    if (t === 'H') return list;
    if (t === 'P') {
      const lv = pipLevel(v);
      if (lv) list.push({ kind: 'pip', lv }, { kind: 'sep' });
      return list;
    }
    if (v.stopped) list.push({ kind: 'stop' });
    if (v.ws.length) {
      if (t === 'XS') list.push({ kind: 'single', w: v.tight, other: v.ws.find((w) => w !== v.tight) || null });
      else for (const w of v.ws) list.push({ kind: 'win', w });
      if (t === 'L') { if (!v.today) return null; list.push({ kind: 'today' }); }
    } else {
      const kind = emptyKind(v);
      if (kind === 'loading') { list.push({ kind: 'skel', n: 0 }); if (t !== 'XS') list.push({ kind: 'skel', n: 1 }); }
      else list.push({ kind: 'status', status: kind });
      if (t === 'L') { if (kind !== 'unlimited' || !v.today) return null; list.push({ kind: 'today' }); }
    }
    list.push({ kind: 'sep' });
    return list;
  }
  function tierHeight(t, v) { const p = railPlan(t, v); return p ? heightOf(p, t) : null; }
  function railSize() {
    const rail = railContainer();
    return rail ? `${rail.clientHeight}x${Math.round(hostWidth)}` : '';
  }
  function chooseTier(free, v, current) {
    const cap = prefs.density === 'compact' ? 2 : 0; // 设置为"紧凑"时窄栏最多到 S 档
    if (capTier && capSize !== railSize()) capTier = null;
    const ceiling = capTier ? TIERS.indexOf(capTier) + 1 : 0;
    const order = TIERS.filter((t, i) => i >= Math.max(cap, ceiling) && tierHeight(t, v) !== null);
    const fits = (t, extra = 0) => tierHeight(t, v) + extra <= free;
    if (current && order.includes(current) && fits(current)) {
      for (const t of order) { if (t === current) break; if (fits(t, HYST)) return t; }
      return current;
    }
    for (const t of order) if (fits(t)) return t;
    return 'H';
  }
  function lowerTier(t) { const i = TIERS.indexOf(t); return TIERS[Math.min(TIERS.length - 1, i + 1)]; }

  // ───────────────────────── 空白测量（不改宿主布局） ─────────────────────────
  function railContainer() {
    if (!host) return null;
    return (host.closest && host.closest('nav, aside, [role="navigation"]')) || host.parentElement;
  }
  const CONTENT_SEL = 'svg, img, canvas, video, button, a, input, select, textarea, [role="button"], [role="link"]';
  function hasOwnText(el) {
    for (const n of el.childNodes || []) if (n.nodeType === 3 && n.textContent.trim()) return true;
    return false;
  }
  function contentBottom(el, depth, budget) {
    if (!el || el === host || el.nodeType !== 1 || budget.n-- <= 0) return -Infinity;
    const r = el.getBoundingClientRect ? el.getBoundingClientRect() : null;
    if (!r || (r.width <= 0 && r.height <= 0)) return -Infinity;
    let cs = null;
    try { cs = getComputedStyle(el); } catch {}
    if (cs && (cs.display === 'none' || cs.visibility === 'hidden' || cs.position === 'absolute' || cs.position === 'fixed')) return -Infinity;
    const kids = Array.from(el.children || []);
    if (depth > 0 && kids.length && !(el.matches && el.matches(CONTENT_SEL))) {
      let b = -Infinity;
      for (const k of kids) b = Math.max(b, contentBottom(k, depth - 1, budget));
      if (b > -Infinity) return b;
      return hasOwnText(el) ? r.bottom : -Infinity;
    }
    const content = (el.matches && el.matches(CONTENT_SEL)) || (el.textContent || '').trim().length > 0 || (el.querySelector && el.querySelector(CONTENT_SEL));
    return content ? r.bottom : -Infinity;
  }
  function measureScale() {
    const r = host.getBoundingClientRect();
    const s = host.offsetWidth > 0 ? r.width / host.offsetWidth : 1;
    return Number.isFinite(s) && s > 0 ? s : 1;
  }
  // 返回缩放前的可用高度（px）：上方最后一个有内容的元素底边到宿主底边之间，减去安全边距。
  // 侧栏已经溢出时（spacer 被压到 0，原生按钮被挤出可视区），宿主上方的空隙为 0，
  // 只看"空隙 + 当前高度"会得出"当前档正好放得下"的错误结论，所以要再减去溢出量；
  // 溢出量最多按宿主自身高度计（超出部分不是组件造成的，组件也无能为力）。
  function measureFree() {
    const rail = railContainer();
    if (!rail) return null;
    const hr = host.getBoundingClientRect();
    const rr = rail.getBoundingClientRect();
    if (!rr || rr.height <= 0) return null;
    let bottom = rr.top;
    const budget = { n: 600 };
    let node = host;
    while (node && node !== rail) {
      let sib = node.previousElementSibling;
      while (sib) { bottom = Math.max(bottom, contentBottom(sib, 4, budget)); sib = sib.previousElementSibling; }
      node = node.parentElement;
    }
    const own = hr.height / scale;
    const over = Math.min(railOverflow(), own);
    return (hr.top - bottom) / scale + own - over - SAFE;
  }
  function railOverflow() {
    const rail = railContainer();
    if (!rail) return 0;
    return Math.max(0, (rail.scrollHeight || 0) - (rail.clientHeight || 0));
  }

  // ───────────────────────── CSS ─────────────────────────
  const LIGHT = '--fg:#2f3432;--muted:#5f6663;--track:#dde2df;--ok:#5e7f6b;--ok-text:#4a6a57;--warn:#a8731f;--warn-text:#8f6116;--danger:#c0533f;--danger-text:#b0442f;--stale:#878d8a;--line:#e3e6e4;--card:#ffffff;--cardborder:#e6e8e7;--btnhover:rgba(0,0,0,.05);--cardhover:#f1f3f2;--chip:#f1f3f2;--focus:#3d6b52;--shadow:0 8px 28px rgba(0,0,0,.14);--bolt:#EF9F27;--sand:#4A98E6;--sand2:#2A74C6;--wood1:#D7A56F;--wood2:#97683B;--glass:rgba(120,160,200,.10);--glassline:#9CAAB8;';
  const DARK = '--fg:#e6e9e7;--muted:#9aa29e;--track:#3a3f3d;--ok:#86b097;--ok-text:#86b097;--warn:#d9a65a;--warn-text:#e2b36b;--danger:#e07d6a;--danger-text:#ef8a76;--stale:#6c7370;--line:#3a3f3d;--card:#232625;--cardborder:#363a38;--btnhover:rgba(255,255,255,.06);--cardhover:#2e3230;--chip:#2e3230;--focus:#86b097;--shadow:0 8px 28px rgba(0,0,0,.45);--bolt:#FAC775;--sand:#8CC2F2;--sand2:#5A9BDA;--wood1:#C9965F;--wood2:#86592F;--glass:rgba(160,190,225,.10);--glassline:#6F7C89;';
  const CSS = `
    :host { all: initial; display: block; width: 100%; font-family: inherit; color: var(--fg); -webkit-font-smoothing: antialiased; ${LIGHT} }
    :host([data-theme="dark"]) { ${DARK} }
    * { box-sizing: border-box; }
    [hidden] { display: none !important; }
    .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); clip-path: inset(50%); white-space: nowrap; }
    button { font: inherit; color: inherit; margin: 0; }
    button:focus { outline: none; }
    button:focus-visible { outline: 2px solid var(--focus); outline-offset: 1px; }

    /* 窄栏看板 */
    .dock { position: relative; display: flex; flex-direction: column; align-items: center; gap: 12px; padding: 6px 0 8px; }
    .dock:empty { display: none; }
    .dock[data-tier="S"], .dock[data-tier="XS"] { gap: 8px; }
    .dock[data-tier="P"] { gap: 3px; padding: 0 0 4px; }
    .dock.fade { animation: sq-fade .12s ease-out; }
    @keyframes sq-fade { from { opacity: 0; } }
    .it { position: relative; display: flex; flex-direction: column; align-items: center; gap: 2px; width: calc(100% - 6px); min-height: 44px; padding: 3px 0; border: 0; border-radius: 8px; background: transparent; cursor: pointer; color: var(--fg); transition: background-color .12s; }
    .it:hover, .it:focus-visible { background: var(--btnhover); }
    .dock.dim > .it { opacity: .55; }
    .lbl { font-size: 11px; line-height: 14px; color: var(--muted); white-space: nowrap; }
    .lbl:empty::before { content: '\\200b'; }
    :host([data-compact]) .lbl { font-size: 10px; line-height: 13px; }
    .dock[data-tier="S"] .lbl, .dock[data-tier="XS"] .lbl { font-size: 10px; line-height: 12px; }
    .cd { font-size: 10px; line-height: 13px; letter-spacing: -.2px; font-variant-numeric: tabular-nums; white-space: pre; text-align: center; color: var(--fg); }
    :host([data-compact]) .cd { font-size: 9.5px; }
    .cd.bold { font-weight: 700; }
    .st { font-size: 10px; line-height: 13px; text-align: center; color: var(--muted); max-width: 100%; overflow-wrap: anywhere; }
    .st.err { color: var(--danger-text); }
    .ring { position: relative; flex-shrink: 0; width: 36px; height: 36px; }
    .ring svg { display: block; width: 100%; height: 100%; overflow: visible; }
    .ring .pct { position: absolute; inset: 0; display: grid; place-items: center; font-size: 10.5px; font-weight: 500; font-variant-numeric: tabular-nums; color: var(--fg); }
    .ring.r28 { width: 28px; height: 28px; } .ring.r28 .pct { font-size: 10px; }
    .ring.r30 { width: 30px; height: 30px; } .ring.r30 .pct { font-size: 9.5px; }
    .ring.r24 { width: 24px; height: 24px; } .ring.r24 .pct { font-size: 9.5px; }
    .ring.r34 { width: 34px; height: 34px; }
    .ring.r34.c { width: 30px; height: 30px; }
    .ring .pct.sym { font-size: 14px; }
    .val { transition: stroke-dashoffset .6s ease, stroke .2s; }
    .s-ok { stroke: var(--ok); } .s-warn { stroke: var(--warn); } .s-danger { stroke: var(--danger); } .s-stale { stroke: var(--stale); } .s-reset { stroke: var(--muted); }
    .b-ok { background: var(--ok); } .b-warn { background: var(--warn); } .b-danger { background: var(--danger); } .b-stale { background: var(--stale); } .b-reset { background: var(--stale); }
    .t-warn { color: var(--warn-text) !important; font-weight: 600 !important; }
    .t-danger { color: var(--danger-text) !important; font-weight: 600 !important; }
    .t-stale, .t-muted, .t-reset { color: var(--muted) !important; }
    .trk { stroke: var(--track); }
    .tick { stroke: var(--fg); stroke-opacity: .55; }
    .spin { transform-box: view-box; transform-origin: 18px 18px; animation: sq-spin 1.2s linear 25; }
    @keyframes sq-spin { to { transform: rotate(360deg); } }
    .pct2 { font-size: 10.5px; line-height: 13px; font-weight: 500; font-variant-numeric: tabular-nums; color: var(--fg); }
    :host([data-compact]) .pct2, .dock[data-tier="S"] .pct2, .dock[data-tier="XS"] .pct2 { font-size: 10px; }
    .ico { display: flex; justify-content: center; flex-shrink: 0; }
    .ico svg { display: block; overflow: visible; }
    .ico-hourglass svg { width: 29px; height: 42px; } .ico-coffee svg { width: 36px; height: 41px; } .ico-battery svg { width: 29px; height: 48px; }
    :host([data-compact]) .ico-hourglass svg { width: 24px; height: 35px; } :host([data-compact]) .ico-coffee svg { width: 30px; height: 35px; } :host([data-compact]) .ico-battery svg { width: 24px; height: 40px; }
    .ico.sm.ico-hourglass svg { width: 21px; height: 30px; } .ico.sm.ico-coffee svg { width: 26px; height: 30px; } .ico.sm.ico-battery svg { width: 18px; height: 30px; }
    :host([data-compact]) .ico.sm.ico-hourglass svg { width: 18px; height: 26px; } :host([data-compact]) .ico.sm.ico-coffee svg { width: 23px; height: 26px; } :host([data-compact]) .ico.sm.ico-battery svg { width: 16px; height: 26px; }
    .pulse { animation: sq-pulse .6s ease 1; }
    @keyframes sq-pulse { 50% { transform: scale(1.06); } }
    .sep { width: 70%; height: 1px; background: var(--line); flex-shrink: 0; }
    .sdot { position: absolute; top: 3px; right: 5px; width: 6px; height: 6px; border-radius: 50%; pointer-events: none; }
    .sdot.warn { background: var(--warn); } .sdot.danger { background: var(--danger); } .sdot.stale { border: 1.5px solid var(--stale); }
    .stopline { font-size: 10px; line-height: 13px; font-weight: 600; color: var(--danger-text); white-space: nowrap; }
    .tv { font-size: 11px; line-height: 14px; font-weight: 600; font-variant-numeric: tabular-nums; color: var(--fg); white-space: nowrap; }
    :host([data-compact]) .tv { font-size: 10px; }
    .tv.muted { color: var(--muted); font-weight: 500; }
    .spark { display: block; flex-shrink: 0; }
    .spark rect { fill: var(--ok); }
    .skel { width: 24px; height: 6px; border-radius: 3px; background: var(--track); flex-shrink: 0; }
    .breath { animation: sq-breath 1.6s ease-in-out 6; }
    @keyframes sq-breath { 50% { opacity: .45; } }
    .it.pipb { min-height: 0; height: 12px; padding: 0; display: grid; place-items: center; }
    .pip { width: 20px; height: 4px; border-radius: 2px; }
    .pip.warn { background: var(--warn); } .pip.danger { background: var(--danger); } .pip.stale { background: var(--stale); }

    /* 图标样式的装饰动画 */
    .sand { transition: y .6s ease, height .6s ease; }
    .stream { stroke-dasharray: 1.2 1.8; opacity: 0; transition: opacity .3s; }
    .stream.on { opacity: 1; stroke-width: 1.2; animation: sq-flow .4s linear infinite; }
    @keyframes sq-flow { to { stroke-dashoffset: -6; } }
    .grain { transform-box: view-box; opacity: 0; }
    .grains.on .grain { animation: sq-fall 1s linear infinite; }
    .grains.on .grain:nth-child(2) { animation-delay: .33s; } .grains.on .grain:nth-child(3) { animation-delay: .66s; }
    @keyframes sq-fall { 0% { transform: translateY(0); opacity: 0; } 12% { opacity: 1; } 88% { opacity: 1; } 100% { transform: translateY(var(--fall)); opacity: 0; } }
    .hgg { transform-box: fill-box; transform-origin: center; }
    .hgg.flip { animation: sq-flip .9s cubic-bezier(.6,0,.3,1); }
    @keyframes sq-flip { from { transform: rotate(0deg); } to { transform: rotate(180deg); } }
    .liq { transition: y .6s ease, height .6s ease; }
    .wisp { transform-box: fill-box; transform-origin: center bottom; opacity: 0; animation: sq-rise 2.6s ease-in 3 forwards; }
    .wisp:nth-of-type(2) { animation-delay: .85s; } .wisp:nth-of-type(3) { animation-delay: 1.7s; }
    @keyframes sq-rise { 0% { opacity: 0; transform: translateY(5px) scaleX(1); } 25% { opacity: 1; } 60% { transform: translateY(-3px) scaleX(-1); } 100% { opacity: 0; transform: translateY(-10px) scaleX(1); } }
    .bfill { transition: y .8s ease, height .8s ease, fill .4s; }
    .bfill.charging { animation: sq-charge 1.6s ease-in-out infinite; }
    @keyframes sq-charge { 50% { opacity: .55; } }
    .bolt { transition: opacity .3s; }
    :host([data-idle]) .stream.on, :host([data-idle]) .grains.on .grain, :host([data-idle]) .wisp, :host([data-idle]) .bfill.charging { animation-play-state: paused; }

    /* 展开侧栏 */
    .dock.side { align-items: stretch; gap: 2px; margin: 4px 8px 2px; padding: 6px 0 4px; border-top: 1px solid var(--line); }
    .xr { display: block; width: 100%; text-align: left; border: 0; border-radius: 8px; background: transparent; padding: 3px 6px; cursor: pointer; color: var(--fg); position: relative; }
    .xr:hover, .xr:focus-visible { background: var(--btnhover); }
    .dock.dim .xr { opacity: .6; }
    .xrow { display: flex; align-items: center; gap: 6px; font-size: 12px; line-height: 18px; white-space: nowrap; }
    .xrow .xn { flex: 1; min-width: 0; color: var(--fg); overflow: hidden; text-overflow: ellipsis; }
    .xrow .xp { font-weight: 600; font-variant-numeric: tabular-nums; color: var(--fg); }
    .xrow .xt { font-size: 11px; color: var(--muted); font-variant-numeric: tabular-nums; }
    .xr.c .xrow { line-height: 22px; }
    .xr.c .xt { min-width: 42px; text-align: right; }
    .xi { width: 16px; display: flex; justify-content: center; flex-shrink: 0; }
    .xi svg { display: block; overflow: visible; }
    .xbar { position: relative; height: 4px; border-radius: 2px; background: var(--track); margin: 4px 0 6px 22px; }
    .xbar i { position: absolute; left: 0; top: 0; bottom: 0; border-radius: 2px; transition: width .6s ease; }
    .xbar s, .cbar s { position: absolute; width: 2px; border-radius: 1px; background: var(--fg); opacity: .55; }
    .xbar s { top: -2px; height: 8px; }
    .xd { width: 6px; height: 6px; border-radius: 50%; flex-shrink: 0; }
    .xd.warn { background: var(--warn); } .xd.stale { border: 1.5px solid var(--stale); } .xd.danger { background: var(--danger); }
    .xtoday { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 11.5px; line-height: 18px; color: var(--muted); padding-left: 28px; }
    .xtoday b { color: var(--fg); font-weight: 600; }
    .xtoday.muted b { color: var(--muted); }
    .xmin { display: flex; gap: 6px; }
    .xmin .xr { flex: 1; display: flex; align-items: center; justify-content: center; gap: 5px; font-size: 11.5px; line-height: 20px; color: var(--muted); padding: 3px 0; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .xmin b { color: var(--fg); font-weight: 600; }
    .xstat { font-size: 11px; line-height: 16px; display: flex; align-items: center; gap: 5px; padding: 0 6px 2px; color: var(--muted); }
    .xstat.danger { color: var(--danger-text); } .xstat.warn { color: var(--warn-text); }
    .xstat .xd { margin-right: 1px; }
    .xstat .rt { margin-left: auto; font-size: 11px; color: var(--fg); background: transparent; border: 1px solid var(--cardborder); border-radius: 7px; padding: 1px 8px; cursor: pointer; }
    .xskel { display: flex; align-items: center; gap: 8px; padding: 6px; }
    .xskel i { display: block; height: 6px; border-radius: 3px; background: var(--track); }

    /* 悬停提示 */
    .tip { position: fixed; inset: auto; margin: 0; z-index: 2147483001; max-width: min(320px, calc(100vw - 16px)); background: var(--card); color: var(--fg); border: 1px solid var(--cardborder); box-shadow: var(--shadow); font-size: 11px; line-height: 1.4; padding: 5px 8px; border-radius: 7px; pointer-events: none; animation: sq-fade .1s ease-out; }

    /* 详情卡片 */
    .pop { --btnhover: var(--cardhover); position: fixed; inset: auto; margin: 0; z-index: 2147483000; width: ${CARD_MIN}px; max-width: calc(100vw - 16px); max-height: calc(100vh - 16px); overflow: auto; background: var(--card); border: 1px solid var(--cardborder); border-radius: 14px; padding: 10px 12px 12px; box-shadow: var(--shadow); color: var(--fg); font-size: 12px; line-height: 1.5; animation: sq-open .14s ease-out; }
    @keyframes sq-open { from { opacity: 0; transform: translateY(4px); } }
    :host([data-view="insights"]) .pop { display: flex; flex-direction: column; max-height: min(460px, calc(100vh - 16px)); overflow: hidden; }
    :host([data-view="insights"]) .pop[hidden] { display: none; }
    :host([data-view="insights"]) .chd { flex-shrink: 0; }
    .chd { display: flex; align-items: center; gap: 4px; margin-bottom: 10px; }
    .seg { flex: 1; display: flex; gap: 4px; padding: 3px; background: var(--chip); border-radius: 9px; min-width: 0; }
    .seg button { flex: 1; border: 0; border-radius: 6px; background: transparent; color: var(--muted); font-size: 12px; line-height: 16px; padding: 5px 0; cursor: pointer; white-space: nowrap; }
    .seg button[aria-selected="true"], .seg button[aria-checked="true"] { color: var(--fg); background: var(--card); box-shadow: 0 1px 4px rgba(0,0,0,.08); font-weight: 500; }
    .seg.sm button { font-size: 11px; padding: 4px 0; }
    .ib { width: 26px; height: 26px; display: grid; place-items: center; border: 0; border-radius: 7px; background: transparent; color: var(--muted); font-size: 16px; line-height: 1; cursor: pointer; flex-shrink: 0; padding: 0; }
    .ib:hover { background: var(--btnhover); color: var(--fg); }
    .ib svg { width: 15px; height: 15px; fill: none; stroke: currentColor; stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; }
    .sth { flex: 1; font-size: 13px; font-weight: 600; }
    .cblk + .cblk { margin-top: 12px; }
    .btop { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; font-size: 13px; }
    .big { font-size: 22px; font-weight: 600; font-variant-numeric: tabular-nums; line-height: 1.15; white-space: nowrap; }
    .big small { font-size: 11px; font-weight: 400; color: var(--muted); margin-left: 3px; }
    .cbar { position: relative; height: 6px; border-radius: 3px; background: var(--track); margin: 7px 0; }
    .cbar i { position: absolute; left: 0; top: 0; bottom: 0; border-radius: 3px; transition: width .6s ease; }
    .cbar s { top: -2px; height: 10px; opacity: .5; }
    .crow { display: flex; justify-content: space-between; gap: 8px; font-size: 12px; color: var(--muted); margin-top: 2px; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .crow b { color: var(--fg); font-weight: 500; }
    .pace { font-size: 11px; line-height: 1.45; color: var(--muted); margin-top: 4px; }
    .pace.hot { color: var(--warn-text); }
    .pace.err { color: var(--danger-text); }
    .cmsg { padding: 14px 4px 6px; text-align: center; }
    .cmsg .ring { margin: 0 auto 10px; width: 40px; height: 40px; }
    .cmsg .ring .pct { font-size: 13px; }
    .cmsg p { margin: 0; font-size: 12px; color: var(--muted); line-height: 1.5; }
    .cmsg .rt, .xstat .rt { font: inherit; }
    .cmsg .rt { margin-top: 10px; font-size: 12px; color: var(--fg); background: transparent; border: 1px solid var(--cardborder); border-radius: 8px; padding: 4px 16px; cursor: pointer; }
    .rt:hover { background: var(--btnhover); }
    .cft { display: flex; align-items: center; gap: 7px; border-top: 1px solid var(--line); padding-top: 9px; margin-top: 12px; font-size: 11px; line-height: 1.4; color: var(--muted); }
    .cft .d { width: 6px; height: 6px; border-radius: 50%; background: var(--ok); flex-shrink: 0; }
    .cft .d.warn { background: var(--warn); } .cft .d.danger { background: var(--danger); } .cft .d.stale { background: var(--stale); } .cft .d.muted { background: var(--track); }
    .cft .ft { flex: 1; min-width: 0; }
    .cft .ft.err { color: var(--danger-text); } .cft .ft.warn { color: var(--warn-text); }
    .rf { width: 28px; height: 28px; border: 1px solid var(--cardborder); border-radius: 8px; }
    .rf:disabled { opacity: .5; cursor: default; background: transparent; }
    .rf[data-busy] svg { animation: sq-spin2 1s linear infinite; }
    @keyframes sq-spin2 { to { transform: rotate(360deg); } }
    .insights-pane { display: flex; flex-direction: column; min-height: 0; }

    /* 设置页 */
    .sett { display: flex; flex-direction: column; gap: 12px; }
    .sett .k { font-size: 11px; color: var(--muted); margin-bottom: 5px; }
    .tiles { display: grid; grid-template-columns: repeat(4, 1fr); gap: 5px; }
    .tile { display: flex; flex-direction: column; align-items: center; gap: 3px; padding: 6px 0 5px; border: 1px solid var(--cardborder); border-radius: 8px; background: transparent; font-size: 10.5px; color: var(--fg); cursor: pointer; }
    .tile:hover { background: var(--btnhover); }
    .tile[aria-checked="true"] { border-color: var(--ok); color: var(--ok-text); box-shadow: inset 0 0 0 1px var(--ok); }
    .tile svg { height: 22px; width: auto; overflow: visible; }
    .sw2 { display: flex; align-items: center; justify-content: space-between; gap: 10px; font-size: 12px; text-align: left; width: 100%; border: 0; background: transparent; padding: 0; cursor: pointer; color: var(--fg); }
    .sw2 small { display: block; font-size: 10.5px; color: var(--muted); margin-top: 2px; line-height: 1.35; }
    .tog { width: 30px; height: 18px; border-radius: 9px; background: var(--track); position: relative; flex-shrink: 0; transition: background .15s; }
    .tog::after { content: ""; position: absolute; left: 2px; top: 2px; width: 14px; height: 14px; border-radius: 50%; background: #fff; transition: left .15s; box-shadow: 0 1px 2px rgba(0,0,0,.2); }
    .sw2[aria-checked="true"] .tog { background: var(--ok); }
    .sw2[aria-checked="true"] .tog::after { left: 14px; }
    .about { font-size: 10.5px; color: var(--muted); border-top: 1px solid var(--line); padding-top: 9px; }

    @media (prefers-contrast: more) {
      :host { --muted: var(--fg); --track: #c3cac6; }
      :host([data-theme="dark"]) { --track: #59605d; }
      button:focus-visible { outline-width: 3px; }
    }
    @media (forced-colors: active) {
      .s-ok, .s-warn, .s-danger, .s-stale { stroke: Highlight; }
      .b-ok, .b-warn, .b-danger, .b-stale, .pip, .skel { background: Highlight; forced-color-adjust: none; }
      .trk { stroke: GrayText; }
      .lbl, .cd, .pct, .pct2, .tv, .st { color: CanvasText; }
      button:focus-visible { outline: 2px solid Highlight; }
    }
    @media (prefers-reduced-motion: reduce) {
      *, *::before, *::after { transition: none !important; }
      .stream.on, .grains.on .grain, .hgg.flip, .wisp, .bfill.charging, .breath, .pulse, .dock.fade, .pop, .tip, .rf[data-busy] svg { animation: none !important; }
      .spin { animation: none !important; stroke-dasharray: 3 3; }
      .wisp { opacity: .6; }
    }
  `;

  // ───────────────────────── 图标 ─────────────────────────
  const pt = (r, frac) => { const a = frac * 2 * Math.PI; return [18 + r * Math.sin(a), 18 - r * Math.cos(a)]; };
  // 圆环中心的文字（QA-10）：文字框的四个角都要落在环的内圈以内，并留 0.5px。
  // 宽度按等宽数字实测（数字换成 0 再量，canvas 不认 tabular-nums），高度取 0.8em（数字高约 0.72em，另含基线偏移）。
  // 放不下时依次：缩小字号（不低于下限）→ 去掉百分号 → 字距收紧 0.06em。一位数按两位数估，
  // 同一尺寸的环格式一致（不会一个"9%"、一个"42"）；完整数值始终在 aria-label 和悬停提示里。
  const RING_HOLE = 15 - 3.2 / 2; // 单环内圈半径（viewBox 36 单位）
  const pctFloor = () => (compact ? 9.5 : 10); // DESIGN §7.2 最小 10px；极窄栏按 §3.4 为 9.5px
  function ringLabel(text, size, cls = '') {
    const floor = pctFloor();
    const nominal = Math.max(floor, /\bsym\b/.test(cls) ? 14 : size >= 36 ? 10.5 : 10);
    const weight = /\bt-(warn|danger)\b/.test(cls) ? 600 : 500;
    const r = RING_HOLE * size / 36 - 0.5;
    const probe = (s) => s.replace(/<?\d+/, (m) => '0'.repeat(Math.max(2, m.length)));
    const fits = (s, fs, track) => { const p = probe(s); return Math.hypot((measure(p, fs, weight) + track * fs * p.length) / 2, 0.4 * fs) <= r; };
    const forms = text.length > 1 && text.endsWith('%') ? [text, text.slice(0, -1)] : [text];
    for (const f of forms) for (let fs = nominal; fs >= floor; fs -= 0.5) if (fits(f, fs, 0)) return { text: f, size: fs, track: 0, fits: true };
    const last = forms[forms.length - 1];
    return { text: last, size: floor, track: -0.06, fits: fits(last, floor, -0.06) };
  }
  // 某个尺寸的环能否容纳所有可能的百分比（最宽的是 "100" 和告急加粗的两位数）。
  // 不能时（XS 双环的内圈、极窄栏 S 档 24px 的环）百分比固定放到环下方一行，布局不随数值跳动。
  const ringPctInside = (size) => ringLabel('100%', size).fits && ringLabel('88%', size, 't-danger').fits;
  // 圆环：填充 = 剩余，刻度 = 节奏；fit 为真时中心文字按上面的规则排版（窄栏）
  function ringIcon(size, extraCls = '', fit = false) {
    const sw = 3.2;
    const track = sv('circle', { class: 'trk', cx: 18, cy: 18, r: 15, fill: 'none', 'stroke-width': sw });
    const val = sv('circle', { class: 'val s-ok', cx: 18, cy: 18, r: 15, fill: 'none', 'stroke-width': sw, 'stroke-linecap': 'round', 'stroke-dasharray': RING_C.toFixed(2), 'stroke-dashoffset': RING_C.toFixed(2), transform: 'rotate(-90 18 18)' });
    const tick = sv('line', { class: 'tick', 'stroke-width': 1.5, 'stroke-linecap': 'round', visibility: 'hidden' });
    const svg = sv('svg', { viewBox: '0 0 36 36', 'aria-hidden': 'true', focusable: 'false' }, track, val, tick);
    const pct = h('span', { class: 'pct' });
    const el = h('div', { class: `ring r${size}${extraCls}`, 'aria-hidden': 'true' }, svg, pct);
    let spin = null;
    return {
      el, pct,
      fill(f, lv) {
        setCls(val, `val s-${lv}`);
        setAttr(val, 'stroke-dashoffset', (RING_C * (1 - clamp(f, 0, 1))).toFixed(2));
        setAttr(val, 'visibility', f > 0.001 ? 'visible' : 'hidden');
      },
      pace(frac) {
        if (frac === null || frac === undefined) { setAttr(tick, 'visibility', 'hidden'); return; }
        const [x1, y1] = pt(12.6, frac), [x2, y2] = pt(17.4, frac);
        setAttr(tick, 'x1', x1.toFixed(2)); setAttr(tick, 'y1', y1.toFixed(2)); setAttr(tick, 'x2', x2.toFixed(2)); setAttr(tick, 'y2', y2.toFixed(2));
        setAttr(tick, 'visibility', 'visible');
      },
      spin(on) {
        if (on && !spin) {
          spin = sv('g', { class: 'spin' }, sv('circle', { cx: 18, cy: 18, r: 15, fill: 'none', stroke: 'var(--muted)', 'stroke-width': sw, 'stroke-linecap': 'round', 'stroke-dasharray': `${(RING_C * 0.25).toFixed(2)} ${RING_C.toFixed(2)}`, transform: 'rotate(-90 18 18)' }));
          svg.append(spin);
        } else if (!on && spin) { spin.remove(); spin = null; }
      },
      text(value, cls = '') {
        const lab = fit ? ringLabel(value, size, cls) : null;
        setText(pct, lab ? lab.text : value);
        setCls(pct, `pct${cls ? ` ${cls}` : ''}`);
        if (!lab) return;
        const fs = `${lab.size}px`, ls = lab.track ? `${lab.track}em` : '';
        if (pct.style.fontSize !== fs) pct.style.fontSize = fs;
        if (pct.style.letterSpacing !== ls) pct.style.letterSpacing = ls;
      },
    };
  }
  // 双环（XS 档）：外环较长的窗口，内环较短的窗口。内圈直径只有约 16px，10px 字号连 "100" 都放不下，
  // 所以中心不放文字，百分比在环下方单独一行（与其他三种样式的 XS 档一致，QA-10）。
  function dualRing() {
    const mk = (r, C) => ({
      trk: sv('circle', { class: 'trk', cx: 18, cy: 18, r, fill: 'none', 'stroke-width': 3 }),
      val: sv('circle', { class: 'val s-ok', cx: 18, cy: 18, r, fill: 'none', 'stroke-width': 3, 'stroke-linecap': 'round', 'stroke-dasharray': C.toFixed(2), 'stroke-dashoffset': C.toFixed(2), transform: 'rotate(-90 18 18)' }),
      C,
    });
    const outer = mk(15, RING_C), inner = mk(10, INNER_C);
    const svg = sv('svg', { viewBox: '0 0 36 36', 'aria-hidden': 'true', focusable: 'false' }, outer.trk, inner.trk, outer.val, inner.val);
    const el = h('div', { class: `ring r34${compact ? ' c' : ''}`, 'aria-hidden': 'true' }, svg);
    const set = (ring, w) => {
      if (!w) { setAttr(ring.val, 'visibility', 'hidden'); return; }
      setCls(ring.val, `val s-${w.lv}`);
      setAttr(ring.val, 'stroke-dashoffset', (ring.C * (1 - w.f)).toFixed(2));
      setAttr(ring.val, 'visibility', w.f > 0.001 ? 'visible' : 'hidden');
    };
    return { el, update(outerW, innerW) { set(outer, outerW); set(inner, innerW); } };
  }
  // 沙漏玻璃是收腰的，沙子高度和体积不成正比：按玻璃截面积换算沙面高度
  const SAND_LEVEL = (() => {
    const P0 = [27.5, 4.5], P1 = [27, 15.5], P2 = [20, 19.5], P3 = [18, 26];
    const pts = [];
    for (let k = 0; k <= 400; k++) {
      const t = k / 400, u = 1 - t;
      const x = u * u * u * P0[0] + 3 * u * u * t * P1[0] + 3 * u * t * t * P2[0] + t * t * t * P3[0];
      const y = u * u * u * P0[1] + 3 * u * u * t * P1[1] + 3 * u * t * t * P2[1] + t * t * t * P3[1];
      pts.push([y, x - 18]);
    }
    const area = new Array(pts.length).fill(0);
    for (let k = pts.length - 2; k >= 0; k--) area[k] = area[k + 1] + (pts[k + 1][0] - pts[k][0]) * (pts[k][1] + pts[k + 1][1]);
    const lut = [];
    for (let i = 0; i <= 100; i++) {
      const target = area[0] * i / 100;
      let k = pts.length - 1;
      while (k > 0 && area[k] < target) k--;
      const k1 = Math.min(k + 1, pts.length - 1);
      const r = (area[k] - target) / (area[k] - area[k1] || 1);
      lut.push(pts[k][0] + r * (pts[k1][0] - pts[k][0]));
    }
    return (f) => lut[Math.round(clamp(f, 0, 1) * 100)];
  })();
  // 写死的 SVG 模板，只含数字和本组件生成的 id
  function iconMarkup(style, i, plain) {
    if (style === 'hourglass') return `<svg viewBox="0 0 36 52" aria-hidden="true" focusable="false"><defs>
      <linearGradient id="wd${i}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:var(--wood1)"/><stop offset="1" style="stop-color:var(--wood2)"/></linearGradient>
      <linearGradient id="sd${i}" x1="0" y1="0" x2="1" y2="0"><stop offset="0" style="stop-color:var(--sand2)"/><stop offset=".45" style="stop-color:var(--sand)"/><stop offset="1" style="stop-color:var(--sand2)"/></linearGradient>
      <clipPath id="ht${i}"><path d="M8.5 4.5h19c-.5 11-7.5 15-9.5 21.5-2-6.5-9-10.5-9.5-21.5z"/></clipPath>
      <clipPath id="hb${i}"><path d="M8.5 47.5h19c-.5-11-7.5-15-9.5-21.5-2 6.5-9 10.5-9.5 21.5z"/></clipPath></defs>
      <g class="hgg"><path d="M8 4c0 11 7.5 15.5 10 22-2.5 6.5-10 11-10 22h20c0-11-7.5-15.5-10-22 2.5-6.5 10-11 10-22z" fill="var(--glass)"/>
      <rect class="sand st" x="0" width="36" clip-path="url(#ht${i})"/><rect class="sand sb" x="0" width="36" clip-path="url(#hb${i})"/>
      <path class="mound" clip-path="url(#hb${i})"/><line class="stream" x1="18" y1="26" x2="18" stroke-width="1"/>
      <g class="grains"><circle class="grain" cx="18" cy="26.6" r=".75"/><circle class="grain" cx="18" cy="26.6" r=".75"/><circle class="grain" cx="18" cy="26.6" r=".75"/></g>
      <path d="M8 4c0 11 7.5 15.5 10 22-2.5 6.5-10 11-10 22M28 4c0 11-7.5 15.5-10 22 2.5 6.5 10 11 10 22" fill="none" stroke="var(--glassline)" stroke-width="1.1"/>
      ${plain ? '' : '<path d="M10.6 7.5c.6 5.2 2.6 8.6 4.6 11.2M10.6 44.5c.6-5.2 2.6-8.6 4.6-11.2" fill="none" stroke="#fff" stroke-opacity=".6" stroke-width="1" stroke-linecap="round"/>'}
      <rect x="3.2" y="3.6" width="1.9" height="44.8" rx=".95" fill="url(#wd${i})"/><rect x="30.9" y="3.6" width="1.9" height="44.8" rx=".95" fill="url(#wd${i})"/>
      <rect x="1.5" y="1" width="33" height="3.6" rx="1.8" fill="url(#wd${i})"/><rect x="1.5" y="47.4" width="33" height="3.6" rx="1.8" fill="url(#wd${i})"/></g></svg>`;
    if (style === 'coffee') return `<svg viewBox="0 0 40 46" aria-hidden="true" focusable="false">
      <g fill="none" stroke="var(--muted)" stroke-width="1.8" stroke-linecap="round">${plain ? '' : '<path class="wisp" d="M14 12c-3-3 3-5 0-9"/><path class="wisp" d="M20 12.5c-3-3 3-5 0-9"/><path class="wisp" d="M26 12c-3-3 3-5 0-9"/>'}</g>
      <clipPath id="cp${i}"><path d="M7.5 15h25l-2.2 21a4 4 0 0 1-4 3.6H13.7a4 4 0 0 1-4-3.6z"/></clipPath>
      <rect class="liq" x="0" width="40" clip-path="url(#cp${i})"/><rect class="liq crema" x="0" width="40" height="2" fill="#C8996B" clip-path="url(#cp${i})"/>
      <path class="cup" d="M7.5 15h25l-2.2 21a4 4 0 0 1-4 3.6H13.7a4 4 0 0 1-4-3.6z" fill="none" stroke-width="1.6" stroke-linejoin="round"/>
      <path class="cup" d="M32 19.5h2.5a4 4 0 0 1 0 8H31" fill="none" stroke-width="1.6"/><path class="cup" d="M5 43h30" stroke-width="1.6" stroke-linecap="round"/></svg>`;
    return `<svg viewBox="0 0 30 50" aria-hidden="true" focusable="false">
      <clipPath id="bc${i}"><rect x="6" y="9" width="18" height="35" rx="3.5"/></clipPath>
      <rect x="10.5" y="1.5" width="9" height="4" rx="1.6" fill="var(--fg)" opacity=".55"/>
      <rect x="3" y="5.5" width="24" height="42" rx="6.5" fill="none" stroke="var(--fg)" stroke-width="2"/>
      <rect class="bfill" x="6" width="18" clip-path="url(#bc${i})"/>
      <path class="bolt" d="M16.8 16 10.5 28.2h4.6L13.2 37.5 19.5 25.3h-4.6z" fill="var(--bolt)" stroke="var(--fg)" stroke-width=".7" stroke-linejoin="round" opacity="0"/></svg>`;
  }
  const lvColor = (lv) => (lv === 'stale' || lv === 'reset' ? 'var(--stale)' : lv === 'danger' ? 'var(--danger)' : lv === 'warn' ? 'var(--warn)' : null);
  function styleIcon(style, smallSize) {
    const i = ++uid;
    const plain = smallSize || compact;
    const el = h('div', { class: `ico ico-${style}${smallSize ? ' sm' : ''}`, 'aria-hidden': 'true' });
    el.innerHTML = iconMarkup(style, i, plain);
    return {
      el,
      update(w) {
        const f = w.f;
        const color = lvColor(w.lv);
        if (style === 'hourglass') {
          const sand = color || `url(#sd${i})`;
          const st = el.querySelector('.st'), sb = el.querySelector('.sb'), stream = el.querySelector('.stream'), mound = el.querySelector('.mound'), grains = el.querySelector('.grains');
          const topY = SAND_LEVEL(f), botY = 52 - SAND_LEVEL(f);
          setAttr(st, 'y', topY); setAttr(st, 'height', Math.max(0.01, 26 - topY)); setAttr(st, 'fill', sand);
          setAttr(sb, 'y', botY); setAttr(sb, 'height', Math.max(0.01, 48 - botY)); setAttr(sb, 'fill', sand);
          setAttr(mound, 'd', f < 0.98 ? `M8 ${botY + 0.2}Q18 ${botY - 2.6} 28 ${botY + 0.2}Z` : '');
          setAttr(mound, 'fill', sand);
          // 沙流只在额度被消耗后的 4 秒内流动，平时静止
          const flowing = f > 0.005 && now() < (flowUntil.get(w.key) || 0);
          const fallTo = Math.max(27.5, (f < 0.98 ? botY - 1.6 : botY) - 0.5);
          setAttr(stream, 'y2', fallTo);
          setAttr(stream, 'stroke', color || 'var(--sand)');
          stream.classList.toggle('on', flowing);
          grains.style.setProperty('--fall', `${(fallTo - 26.6).toFixed(2)}px`);
          grains.classList.toggle('on', flowing);
          grains.querySelectorAll('.grain').forEach((g) => setAttr(g, 'fill', color || 'var(--sand)'));
        } else if (style === 'coffee') {
          const top = 15 + 24.6 * (1 - f);
          el.querySelectorAll('.liq').forEach((r) => {
            setAttr(r, 'y', top);
            if (!r.classList.contains('crema')) { setAttr(r, 'height', 24.6 * f + 0.01); setAttr(r, 'fill', w.lv === 'stale' ? 'var(--stale)' : '#8B5A3C'); }
          });
          const crema = el.querySelector('.crema');
          setAttr(crema, 'opacity', f > 0.02 && w.lv !== 'stale' ? 1 : 0);
          el.querySelectorAll('.cup').forEach((p) => setAttr(p, 'stroke', color || 'var(--fg)'));
          const wisps = f >= 0.6 ? 3 : f >= 0.3 ? 2 : 0; // 剩余不足 30% 时不冒热气
          el.querySelectorAll('.wisp').forEach((p, k) => { const d = k < wisps ? '' : 'none'; if (p.style.display !== d) p.style.display = d; });
        } else {
          const fill = el.querySelector('.bfill'), bh = 35 * f;
          setAttr(fill, 'y', 44 - bh); setAttr(fill, 'height', Math.max(0.01, bh));
          setAttr(fill, 'fill', color || 'var(--ok)');
          const charging = w.secs !== null && w.secs > 0 && w.secs <= 600; // 距重置 10 分钟内显示闪电
          setAttr(el.querySelector('.bolt'), 'opacity', charging ? 1 : 0);
          fill.classList.toggle('charging', charging);
        }
      },
      flip() {
        const g = el.querySelector('.hgg');
        if (!g) return;
        g.classList.remove('flip');
        try { void g.getBBox(); } catch {}
        g.classList.add('flip');
        setTimeout(() => g.classList.remove('flip'), 950);
      },
    };
  }
  // 展开行行首的 16px 简化图标（沙漏去木框、咖啡去蒸汽）
  function miniIcon(style, size = 14) {
    if (style === 'ring') return null;
    const i = ++uid;
    const el = h('span', { class: 'xi', 'aria-hidden': 'true' });
    if (style === 'hourglass') el.innerHTML = `<svg viewBox="0 0 16 16" width="12" height="16" aria-hidden="true"><clipPath id="mh${i}"><path d="M4.6 2.4h6.8c-.3 2.7-2.2 3.9-3.4 5.6-1.2-1.7-3.1-2.9-3.4-5.6z"/></clipPath><rect class="mf" x="0" width="16" clip-path="url(#mh${i})"/><path d="M4 1.5h8M4 14.5h8M4.6 1.5c0 3.4 3.4 4.4 3.4 6.5S4.6 11.1 4.6 14.5M11.4 1.5c0 3.4-3.4 4.4-3.4 6.5s3.4 3.1 3.4 6.5" fill="none" stroke="var(--fg)" stroke-width="1.2" stroke-linecap="round"/></svg>`;
    else if (style === 'coffee') el.innerHTML = `<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><clipPath id="mc${i}"><path d="M2.5 5h9l-.8 7.2a1.6 1.6 0 0 1-1.6 1.4H4.9a1.6 1.6 0 0 1-1.6-1.4z"/></clipPath><rect class="mf" x="0" width="16" fill="#8B5A3C" clip-path="url(#mc${i})"/><path class="mo" d="M2.5 5h9l-.8 7.2a1.6 1.6 0 0 1-1.6 1.4H4.9a1.6 1.6 0 0 1-1.6-1.4zM11.3 6.6h1a1.6 1.6 0 0 1 0 3.2h-1.4" fill="none" stroke-width="1.2" stroke-linejoin="round"/></svg>`;
    else el.innerHTML = `<svg viewBox="0 0 10 16" width="10" height="16" aria-hidden="true"><rect x="3.4" y=".6" width="3.2" height="1.6" rx=".6" fill="var(--fg)" opacity=".55"/><rect x="1" y="2.2" width="8" height="13.2" rx="2.2" fill="none" stroke="var(--fg)" stroke-width="1.2"/><rect class="mf" x="2.6" width="4.8" rx=".8"/></svg>`;
    return {
      el,
      update(w) {
        const f = w.f, color = lvColor(w.lv);
        const mf = el.querySelector('.mf');
        if (style === 'hourglass') { const top = 8 - 5.6 * Math.sqrt(f); setAttr(mf, 'y', top); setAttr(mf, 'height', Math.max(0.01, 8 - top)); setAttr(mf, 'fill', color || 'var(--sand)'); }
        else if (style === 'coffee') { const top = 5 + 8.6 * (1 - f); setAttr(mf, 'y', top); setAttr(mf, 'height', 8.6 * f + 0.01); setAttr(el.querySelector('.mo'), 'stroke', color || 'var(--fg)'); }
        else { const bh = 11.4 * f; setAttr(mf, 'y', 14.4 - bh); setAttr(mf, 'height', Math.max(0.01, bh)); setAttr(mf, 'fill', color || 'var(--ok)'); }
      },
    };
  }
  function sparkSvg(values, { w = 37, height = 14, bar = 4, gap = 1.5 } = {}) {
    const n = 7, list = values.slice(-n);
    while (list.length < n) list.unshift(0);
    const max = Math.max(1, ...list);
    const bw = bar || (w - gap * (n - 1)) / n;
    const width = bw * n + gap * (n - 1);
    const svg = sv('svg', { class: 'spark', width: width.toFixed(1), height, viewBox: `0 0 ${width.toFixed(2)} ${height}`, 'aria-hidden': 'true', focusable: 'false' });
    list.forEach((v, k) => {
      const bh = v > 0 ? Math.max(1.5, v / max * height) : 1;
      svg.append(sv('rect', { x: (k * (bw + gap)).toFixed(2), y: (height - bh).toFixed(2), width: bw.toFixed(2), height: bh.toFixed(2), rx: 0.8, opacity: k === n - 1 ? 1 : v > 0 ? 0.45 : 0.25 }));
    });
    return svg;
  }
  const tClass = (lv) => (lv === 'warn' ? 't-warn' : lv === 'danger' ? 't-danger' : lv === 'stale' || lv === 'reset' ? 't-muted' : '');

  // ───────────────────────── 构建与更新：窄栏 ─────────────────────────
  function itemButton(key, aria, cls = 'it') {
    const b = h('button', { type: 'button', class: cls, 'aria-haspopup': 'dialog', 'aria-controls': 'sq-card', 'aria-expanded': 'false', 'aria-label': aria, 'data-key': key, tabindex: '-1' });
    return b;
  }
  function buildWin(it, t, v) {
    const w = it.w;
    const smallTier = small(t);
    const b = itemButton(w.key, itemAria(w));
    const name = hidden(h('span', { class: 'lbl' }));
    b.append(name);
    let ring = null, icon = null, pct2 = null;
    if (prefs.style === 'ring') {
      ring = ringIcon(ringSize(t), '', true);
      b.append(ring.el);
      if (!ringPctInside(ringSize(t))) { pct2 = hidden(h('span', { class: 'pct2' })); b.append(pct2); }
    } else { icon = styleIcon(prefs.style, smallTier); pct2 = hidden(h('span', { class: 'pct2' })); b.append(icon.el, pct2); }
    const tl = smallTier ? null : hidden(h('span', { class: 'lbl' }));
    if (tl) b.append(tl);
    const cd = hidden(h('span', { class: 'cd' }));
    b.append(cd);
    const pulseTarget = ring ? ring.el : icon.el;
    return {
      key: w.key, el: b, kind: 'win',
      update(nv) {
        const x = nv.ws.find((y) => y.key === w.key) || w;
        fitText(name, x.label, smallTier ? 10 : compact ? 10 : 11);
        if (ring) {
          ring.fill(x.f, x.lv); ring.spin(x.resetting);
          if (!pct2) ring.text(x.pctText, tClass(x.lv));
          ring.pace(prefs.pace === 'on' ? x.pace : null);
        } else icon.update(x);
        if (pct2) { setText(pct2, x.pctText); setCls(pct2, `pct2${tClass(x.lv) ? ` ${tClass(x.lv)}` : ''}`); }
        // 重置中：值已经是"重置中"，不再显示"距重置/重置时间"标签（QA-16）；空标签仍占一行，布局不跳
        if (tl) fitText(tl, x.resetting ? '' : timeLabel(), compact ? 10 : 11);
        fitText(cd, railTime(x), compact ? 9.5 : 10, x.usedUp ? 700 : 400);
        setCls(cd, `cd${x.usedUp ? ' bold' : ''}`);
        maybePulse(x, pulseTarget);
        if (!ring) maybeFlip(x, icon);
        b.dataset.aria = itemAria(x);
      },
    };
  }
  function buildSingle(it) {
    const w = it.w;
    const b = itemButton(w.key, L.t('rail.item.pair', { a: shortAria(w), b: it.other ? shortAria(it.other) : '' }));
    let dual = null, icon = null;
    if (prefs.style === 'ring') dual = dualRing(); else icon = styleIcon(prefs.style, true);
    const pct2 = hidden(h('span', { class: 'pct2' }));
    b.append(dual ? dual.el : icon.el, pct2);
    const cd = hidden(h('span', { class: 'cd' }));
    b.append(cd);
    return {
      key: w.key, el: b, kind: 'single',
      update(nv) {
        const x = nv.tight || w;
        const other = nv.ws.find((y) => y !== x) || null;
        if (dual) {
          const longer = other && (other.minutes || 0) > (x.minutes || 0) ? other : x;
          const shorter = longer === x ? other : x;
          dual.update(longer, shorter);
        } else icon.update(x);
        setText(pct2, x.pctText); setCls(pct2, `pct2${tClass(x.lv) ? ` ${tClass(x.lv)}` : ''}`);
        fitText(cd, railTime(x), compact ? 9.5 : 10, x.usedUp ? 700 : 400);
        setCls(cd, `cd${x.usedUp ? ' bold' : ''}`);
        maybePulse(x, dual ? dual.el : icon.el);
        b.dataset.aria = other ? L.t('rail.item.pair', { a: shortAria(x), b: shortAria(other) }) : itemAria(x);
      },
    };
  }
  function todayAria(v) { return L.t('rail.today.aria', { n: v.today && v.today.total !== null ? L.fmt.exact(v.today.total) : L.t('common.none') }); }
  function buildToday(it, t, v) {
    const b = itemButton('today', todayAria(v));
    const name = hidden(h('span', { class: 'lbl' }));
    const tv = hidden(h('span', { class: 'tv' }));
    let spark = sparkSvg(v.today ? v.today.daily : [], { bar: compact ? 3 : 4 });
    b.append(name, tv, spark);
    let sig = '';
    return {
      key: 'today', el: b, kind: 'today',
      update(nv) {
        const d = nv.today || { total: null, daily: [], stale: false };
        fitText(name, L.t('rail.today'), small(t) ? 10 : compact ? 10 : 11);
        fitText(tv, d.total === null ? L.t('common.none') : L.fmt.tokens(d.total), compact ? 10 : 11, 600);
        setCls(tv, `tv${d.stale || d.total === null ? ' muted' : ''}`);
        const s = d.daily.join(',');
        if (s !== sig) { sig = s; const next = sparkSvg(d.daily, { bar: compact ? 3 : 4 }); spark.replaceWith(next); spark = next; }
        b.dataset.aria = todayAria(nv);
      },
    };
  }
  function buildStatus(it, t) {
    const kind = it.status;
    const b = itemButton(`status-${kind}`, L.t('rail.item.status', { text: statusText(kind) }));
    const name = hidden(h('span', { class: 'lbl' }));
    const ring = ringIcon(ringSize(t), '', true);
    const st = hidden(h('span', { class: `st${kind === 'failed' ? ' err' : ''}` }));
    b.append(name, ring.el, st);
    return {
      key: `status-${kind}`, el: b, kind: 'status',
      update() {
        fitText(name, L.t('window.generic'), small(t) ? 10 : 11);
        if (kind === 'unlimited') { ring.fill(1, 'ok'); ring.text('∞', 'sym'); }
        else { ring.fill(0, 'stale'); ring.text(kind === 'failed' ? '!' : '—', 't-muted'); }
        setText(st, statusText(kind));
        b.dataset.aria = L.t('rail.item.status', { text: statusText(kind) });
      },
    };
  }
  function buildSkel(it, t) {
    const b = itemButton(`skel${it.n}`, L.t('rail.item.status', { text: L.t('rail.syncing') }), 'it breath');
    const ring = ringIcon(ringSize(t));
    ring.fill(0, 'ok');
    b.append(hidden(h('i', { class: 'skel' })), ring.el, hidden(h('i', { class: 'skel' })));
    return { key: `skel${it.n}`, el: b, kind: 'skel', update() { b.dataset.aria = L.t('rail.item.status', { text: L.t('rail.syncing') }); } };
  }
  function pipAria(v) {
    if (v.stopped) return L.t('tip.stopped');
    if (v.data === 'failedNoData') return L.t('rail.item.status', { text: L.t('rail.syncFailed') });
    const worst = v.ws.slice().sort((a, b) => b.severity - a.severity)[0];
    if (worst && worst.severity > 0) return itemAria(worst);
    if (v.data === 'failed') return L.t('ft.failed');
    return L.t('rail.item.status', { text: L.t('rail.stale') });
  }
  function buildPip(it, t, v) {
    const b = itemButton('pip', pipAria(v), 'it pipb');
    const pip = hidden(h('span', { class: `pip ${it.lv}` }));
    b.append(pip);
    return { key: 'pip', el: b, kind: 'pip', update(nv) { const lv = pipLevel(nv); if (lv) setCls(pip, `pip ${lv}`); b.dataset.aria = pipAria(nv); } };
  }

  // ───────────────────────── 构建与更新：展开侧栏 ─────────────────────────
  function sideRow(w, full) {
    const b = itemButton(w.key, itemAria(w), full ? 'xr' : 'xr c');
    let ring = null, mini = null, iconBox;
    if (prefs.style === 'ring') { ring = ringIcon(14); ring.el.style.width = ring.el.style.height = '14px'; ring.pct.remove(); iconBox = h('span', { class: 'xi', 'aria-hidden': 'true' }, ring.el); }
    else { mini = miniIcon(prefs.style); iconBox = mini.el; }
    const name = h('span', { class: 'xn' }), pctEl = h('span', { class: 'xp' }), time = h('span', { class: 'xt' }), dot = h('span', { class: 'xd', hidden: true });
    const row = hidden(h('div', { class: 'xrow' }, iconBox, name, pctEl, time, dot));
    b.append(row);
    let bar = null, fill = null, tick = null;
    if (full) { fill = h('i'); tick = h('s', { hidden: true }); bar = hidden(h('div', { class: 'xbar' }, fill, tick)); b.append(bar); }
    return {
      key: w.key, el: b, kind: 'row',
      update(nv) {
        const x = nv.ws.find((y) => y.key === w.key) || w;
        if (ring) { ring.fill(x.f, x.lv); ring.spin(x.resetting); }
        else mini.update(x);
        setText(name, x.label);
        setText(pctEl, x.pctText); setCls(pctEl, `xp${tClass(x.lv) ? ` ${tClass(x.lv)}` : ''}`);
        setText(time, full ? (x.usedUp || x.resetting ? rowTime(x) : `· ${rowTime(x)}`) : shortTime(x));
        const dl = nv.data === 'failed' ? 'warn' : nv.data === 'stale' ? 'stale' : null;
        dot.hidden = !dl; if (dl) setCls(dot, `xd ${dl}`);
        if (fill) {
          setCls(fill, `b-${x.lv}`);
          const wpct = `${(x.f * 100).toFixed(1)}%`; if (fill.style.width !== wpct) fill.style.width = wpct;
          const show = prefs.pace === 'on' && x.pace !== null;
          tick.hidden = !show;
          if (show) tick.style.left = `calc(${(x.pace * 100).toFixed(1)}% - 1px)`;
        }
        maybePulse(x, iconBox);
        b.dataset.aria = itemAria(x);
      },
    };
  }
  function sideChip(w) {
    const b = itemButton(w.key, itemAria(w), 'xr');
    const ring = ringIcon(12); ring.el.style.width = ring.el.style.height = '12px'; ring.pct.remove();
    const pctEl = h('b'), time = h('span');
    b.append(hidden(h('span', { class: 'xi' }, ring.el)), hidden(pctEl), hidden(time));
    return {
      key: w.key, el: b, kind: 'chip',
      update(nv) {
        const x = nv.ws.find((y) => y.key === w.key) || w;
        ring.fill(x.f, x.lv);
        setText(pctEl, x.pctText); setCls(pctEl, tClass(x.lv));
        setText(time, `· ${shortTime(x)}`);
        b.dataset.aria = itemAria(x);
      },
    };
  }
  function sideToday(v) {
    const b = itemButton('today', todayAria(v), 'xr');
    const line = hidden(h('div', { class: 'xtoday' }));
    b.append(line);
    let sig = null;
    return {
      key: 'today', el: b, kind: 'today',
      update(nv) {
        const d = nv.today || { total: null, daily: [], stale: false };
        const s = `${locale}|${d.total}|${d.daily.join(',')}|${d.stale}`;
        if (s !== sig) {
          sig = s;
          const text = h('span');
          for (const p of L.parts('row.today', { n: h('b', { text: d.total === null ? L.t('common.none') : L.fmt.tokens(d.total) }) })) text.append(p);
          line.replaceChildren(text, sparkSvg(d.daily, { height: 12, bar: 0, w: 44, gap: 2 }));
          line.className = `xtoday${d.stale ? ' muted' : ''}`;
        }
        b.dataset.aria = todayAria(nv);
      },
    };
  }
  function sideStatusRow(kind) {
    const b = itemButton(`status-${kind}`, L.t('rail.item.status', { text: statusText(kind) }), 'xr c');
    const ring = ringIcon(14); ring.el.style.width = ring.el.style.height = '14px'; ring.pct.remove();
    if (kind === 'unlimited') ring.fill(1, 'ok'); else ring.fill(0, 'stale');
    const text = h('span', { class: 'xn', text: kind === 'unlimited' ? `∞ ${L.t('rail.unlimited')}` : statusText(kind) });
    b.append(hidden(h('div', { class: 'xrow' }, h('span', { class: 'xi' }, ring.el), text)));
    return { key: `status-${kind}`, el: b, kind: 'status', update() {} };
  }

  // ───────────────────────── 看板渲染 ─────────────────────────
  function baseKey(v) {
    const ws = v.ws.map((w) => `${w.key}:${w.usedUp ? 'u' : ''}${w.resetting ? 'r' : ''}:${linesOf(railTime(w))}`).join(',');
    return [form, compact ? 'c' : '', prefs.style, prefs.time, prefs.pace, prefs.density, locale, v.data, v.stopped ? 'x' : '', ws, v.today ? 't' : '', v.tight ? v.tight.key : '', pipLevel(v) || ''].join('|');
  }
  function sideDensity() {
    if (prefs.density !== 'auto') return prefs.density;
    const rail = railContainer();
    const hgt = rail ? rail.getBoundingClientRect().height / scale : 800;
    return hgt >= 720 ? 'full' : hgt >= 560 ? 'compact' : 'min';
  }
  function measureHost() {
    if (!host) return;
    scale = measureScale();
    const w = host.getBoundingClientRect().width / scale;
    if (w > 0) hostWidth = w;
    try { fontFamily = getComputedStyle(host).fontFamily || fontFamily; } catch {}
    form = hostWidth < NARROW_MAX ? 'rail' : 'side';
    const c = form === 'rail' && hostWidth < COMPACT_MAX;
    if (c !== compact) { compact = c; host.toggleAttribute('data-compact', c); }
  }
  function render(force = false, remeasure = false) {
    if (!root) return;
    const v = view();
    const base = baseKey(v);
    if (force || remeasure || base !== baseKeyCache) {
      if (remeasure || baseKeyCache === null) measureHost();
      if (form === 'rail') {
        const free = measureFree();
        tier = free === null ? (tier && tier !== 'H' ? tier : 'M') : chooseTier(free, v, tier);
        if (!railPlan(tier, v)) tier = lowerTier(tier);
      } else density = sideDensity();
      baseKeyCache = baseKey(v);
    }
    const key = `${baseKeyCache}#${form === 'rail' ? tier : density}`;
    if (force || key !== builtKey) {
      buildDock(v);
      builtKey = key;
      if (form === 'rail') guardOverflow();
    } else updateDock(v, false);
    afterRender(v);
  }
  // 渲染后若侧栏出现溢出（原生按钮被挤出），立即降一档；最多 3 次
  function guardOverflow() {
    for (let i = 0; i < 3; i++) {
      const over = railOverflow();
      if (over <= 1 || tier === 'H') return;
      const prev = tier;
      tier = lowerTier(tier);
      const v = view();
      if (!railPlan(tier, v)) { tier = prev; return; }
      buildDock(v);
      if (railOverflow() >= over - 0.5) { tier = prev; buildDock(v); return; } // 不是组件造成的溢出
      capTier = prev; capSize = railSize();
      builtKey = `${baseKeyCache}#${tier}`;
    }
  }
  function buildDock(v) {
    const focusedKey = root.activeElement && root.activeElement.dataset ? root.activeElement.dataset.key : null;
    hideTip();
    items = [];
    const kids = [];
    dock.className = form === 'rail' ? 'dock fade' : 'dock side fade';
    dock.setAttribute('aria-label', L.t('rail.toolbar'));
    if (form === 'rail') {
      dock.dataset.tier = tier;
      const plan = railPlan(tier, v) || [];
      for (const it of plan) {
        let item = null;
        if (it.kind === 'win') item = buildWin(it, tier, v);
        else if (it.kind === 'single') item = buildSingle(it, tier, v);
        else if (it.kind === 'today') item = buildToday(it, tier, v);
        else if (it.kind === 'status') item = buildStatus(it, tier, v);
        else if (it.kind === 'skel') item = buildSkel(it, tier, v);
        else if (it.kind === 'pip') item = buildPip(it, tier, v);
        else if (it.kind === 'stop') kids.push(hidden(h('span', { class: 'stopline', text: L.t('rail.stopped') })));
        else if (it.kind === 'sep') kids.push(hidden(h('div', { class: 'sep' })));
        if (item) { items.push(item); kids.push(item.el); }
      }
      const dot = tier !== 'P' && tier !== 'H' && plan.length ? (v.stopped ? 'danger' : v.data === 'failed' ? 'warn' : v.data === 'stale' ? 'stale' : null) : null;
      if (dot) kids.unshift(hidden(h('i', { class: `sdot ${dot}` })));
      dock.classList.toggle('dim', v.stopped && tier !== 'P');
    } else {
      dock.dataset.tier = density;
      if (v.stopped) kids.push(hidden(h('div', { class: 'xstat danger' }, h('i', { class: 'xd danger' }), h('span', { text: L.t('rail.stopped') }))));
      if (v.ws.length) {
        if (density === 'min') {
          const chips = v.ws.map(sideChip);
          items.push(...chips);
          kids.push(h('div', { class: 'xmin' }, ...chips.map((c) => c.el)));
        } else for (const w of v.ws) { const r = sideRow(w, density === 'full'); items.push(r); kids.push(r.el); }
        if (density === 'full' && v.today) { const td = sideToday(v); items.push(td); kids.push(td.el); }
      } else {
        const kind = emptyKind(v);
        if (kind === 'loading') {
          const sk = (n) => { const b = itemButton(`skel${n}`, L.t('rail.item.status', { text: L.t('rail.syncing') }), 'xr breath'); b.append(hidden(h('div', { class: 'xskel' }, h('i', { style: 'width:14px;height:14px;border-radius:50%' }), h('i', { style: 'flex:1' }), h('i', { style: 'width:28px' })))); return { key: `skel${n}`, el: b, kind: 'skel', update() {} }; };
          for (const it of density === 'min' ? [sk(0)] : [sk(0), sk(1)]) { items.push(it); kids.push(it.el); }
        } else if (kind === 'failed') {
          const retry = h('button', { type: 'button', class: 'rt', text: L.t('common.retry') });
          retry.addEventListener('click', (e) => { e.stopPropagation(); manualRefresh(); });
          const stat = h('div', { class: 'xstat danger' }, h('i', { class: 'xd danger' }), h('span', { text: L.t('rail.syncFailed') }), retry);
          kids.push(stat);
          items.push({ key: 'retry', el: retry, kind: 'retry', update() {} });
        } else { const row = sideStatusRow(kind); items.push(row); kids.push(row.el); }
      }
      dock.classList.toggle('dim', v.stopped);
    }
    dock.replaceChildren(...kids);
    setTimeout(() => { if (dock) dock.classList.remove('fade'); }, 160);
    if (!items.some((it) => it.key === rovingKey)) rovingKey = items.length ? items[0].key : null;
    for (const it of items) it.el.addEventListener('focus', () => { rovingKey = it.key; syncRoving(); });
    updateDock(v, true);
    if (focusedKey) { const target = items.find((it) => it.key === focusedKey) || items.find((it) => it.key === rovingKey); if (target) target.el.focus(); }
  }
  function updateDock(v, rebuilt) {
    for (const it of items) it.update(v);
    syncRoving();
    // aria-label 最多每分钟更新一次（结构变化时立即更新）
    if (rebuilt || now() - ariaAt >= 60000) {
      ariaAt = now();
      for (const it of items) if (it.el.dataset.aria) setAttr(it.el, 'aria-label', it.el.dataset.aria);
    }
    for (const it of items) if (it.kind !== 'retry') setAttr(it.el, 'aria-expanded', popOpen && openerKey === it.key ? 'true' : 'false');
  }
  function syncRoving() {
    for (const it of items) { const ti = it.key === rovingKey ? '0' : '-1'; if (it.el.getAttribute('tabindex') !== ti) it.el.setAttribute('tabindex', ti); }
  }
  function maybePulse(w, target) {
    const prev = pulseAt.get(w.key);
    pulseAt.set(w.key, w.severity);
    if (prev === undefined || w.severity <= prev || w.severity < 1 || !target) return;
    target.classList.remove('pulse');
    try { void target.offsetWidth; } catch {}
    target.classList.add('pulse');
    setTimeout(() => target.classList.remove('pulse'), 700);
  }
  function maybeFlip(w, icon) {
    const prev = prevRemain.get(w.key);
    if (prev !== undefined && w.rem < prev - 0.01) flowUntil.set(w.key, now() + 4000);
    if (prev !== undefined && w.rem >= prev + 15 && prefs.style === 'hourglass') icon.flip();
    prevRemain.set(w.key, w.rem);
  }

  // 只在状态跳变时播报：进入告急、进入危险、已用完、已重置、同步程序已停止；同一窗口同一等级只播一次
  function announce(text) { if (live && text) { live.textContent = ''; setTimeout(() => { if (live) live.textContent = text; }, 30); } }
  function afterRender(v) {
    for (const w of v.ws) {
      if (w.resetting || w.lv === 'stale') continue;
      const prev = sev.get(w.key);
      const mark = resetMark.get(w.key);
      sev.set(w.key, w.severity);
      resetMark.set(w.key, w.resetsAt);
      if (prev === undefined) continue;
      if (mark && w.resetsAt && w.resetsAt - mark > 60 && w.severity < prev) { announce(L.t('ann.reset', { label: ariaName(w) }).trim()); continue; }
      if (w.severity > prev) {
        if (w.severity === 3) announce(L.t('ann.usedUp', { label: ariaName(w), t: L.fmt.long(w.secs) }).trim());
        else if (w.severity === 2) announce(L.t('ann.danger', { label: ariaName(w), pct: w.pctNum }).trim());
        else if (w.severity === 1) announce(L.t('ann.warn', { label: ariaName(w), pct: w.pctNum, th: TH.warn }).trim());
      }
    }
    if (v.stopped && !wasStopped) announce(L.t('ann.stopped'));
    wasStopped = v.stopped;
    maybeRequestToday(v);
  }
  // 今日块渲染出来时，最多每 5 分钟请求一次统计；页面隐藏时暂停
  function todayShown() { return items.some((it) => it.key === 'today'); }
  function maybeRequestToday() {
    if (!todayShown() || document.hidden) return;
    const ins = state && state.insights;
    if (!ins || ins.status === 'disabled' || ins.status === 'loading') return;
    const t = now();
    if (t - lastTodayRequestAt < TODAY_MS) return;
    if (ins.status === 'ready' && ins.scannedAt && t - ins.scannedAt < TODAY_MS) return;
    lastTodayRequestAt = t;
    callInsights();
  }
  function callInsights() { try { if (typeof window.__sidequotaInsights === 'function') window.__sidequotaInsights(''); } catch {} }

  // ───────────────────────── 悬停提示 ─────────────────────────
  function tipText(key) {
    const v = view();
    if (v.stopped) return L.t('tip.stopped');
    if (state && state.syncedAt && v.data === 'failed') return L.t('ft.failedAgo', { ago: L.fmt.ago(state.syncedAt, now()) });
    if (state && state.syncedAt && v.data === 'stale') return L.t('tip.stale', { ago: L.fmt.ago(state.syncedAt, now()) });
    if (key === 'today') {
      const d = v.today;
      const n = d && d.total !== null ? L.fmt.tokens(d.total) : L.t('common.none');
      const base = L.t('tip.today', { n });
      return d && d.stale && d.scannedAt ? `${base} · ${L.fmt.ago(d.scannedAt, now())}` : base;
    }
    const w = v.ws.find((x) => x.key === key) || (key === 'pip' ? v.ws.slice().sort((a, b) => b.severity - a.severity)[0] : null);
    if (w) {
      if (v.ws.length > 1 && form === 'rail' && tier === 'XS') return v.ws.map((x) => L.t('tip.window', { label: x.label, pct: x.pctNum, when: whenPhrase(x) })).join(' / ');
      if (w.usedUp) return `${titleOf(w)} · ${L.t('quota.usedUp', { t: L.fmt.rail(w.secs) })}`;
      if (w.resetting) return `${titleOf(w)} · ${L.t('quota.resetting')}`;
      return L.t('tip.window', { label: w.label, pct: w.pctNum, when: whenPhrase(w) });
    }
    if (v.data === 'failedNoData') return L.t('ft.failed');
    if (v.data === 'loading') return L.t('ft.syncing');
    if (!v.ws.length) return L.t('quota.unlimited');
    return '';
  }
  function scheduleTip(target) {
    clearTimeout(tipTimer);
    if (popOpen) return;
    tipTimer = setTimeout(() => showTip(target), 500);
  }
  function showTip(target) {
    if (!tip || popOpen || !target || !target.isConnected) return;
    const text = tipText(target.dataset.key);
    if (!text) return;
    setText(tip, text);
    tip.hidden = false;
    try { if (typeof tip.showPopover === 'function' && !tip.matches(':popover-open')) tip.showPopover(); } catch {}
    const r = target.getBoundingClientRect(), d = dock.getBoundingClientRect();
    const tr = tip.getBoundingClientRect ? tip.getBoundingClientRect() : { width: 200, height: 24 };
    const sx = tip.offsetWidth > 0 && tr.width > 0 ? tr.width / tip.offsetWidth : 1;
    const left = clamp(d.right + 8, 8, Math.max(8, innerWidth - tr.width - 8));
    const top = clamp(r.top + r.height / 2 - tr.height / 2, 8, Math.max(8, innerHeight - tr.height - 8));
    tip.style.left = `${Math.round(left / sx)}px`;
    tip.style.top = `${Math.round(top / sx)}px`;
  }
  function hideTip() {
    clearTimeout(tipTimer);
    if (!tip) return;
    tip.hidden = true;
    try { if (typeof tip.hidePopover === 'function' && tip.matches(':popover-open')) tip.hidePopover(); } catch {}
  }

  // ───────────────────────── 详情卡片 ─────────────────────────
  const GEAR = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M5.5 18.5l1.7-1.7M16.8 7.2l1.7-1.7"/></svg>';
  const REFRESH = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4.5V11h-6.5"/></svg>';
  let el = {};
  function iconButton(cls, markup) { const b = h('button', { type: 'button', class: `ib ${cls}` }); if (markup) b.innerHTML = markup; return b; }
  function buildCard() {
    el.tabQuota = h('button', { type: 'button', role: 'tab', id: 'sq-tab-quota', 'data-tab': 'quota', 'aria-controls': 'sq-quota' });
    el.tabInsights = h('button', { type: 'button', role: 'tab', id: 'sq-tab-insights', 'data-tab': 'insights', 'aria-controls': 'sq-insights' });
    el.tabs = h('div', { class: 'seg', role: 'tablist' }, el.tabQuota, el.tabInsights);
    el.gear = iconButton('gear', GEAR);
    el.close = iconButton('x');
    el.close.textContent = '×';
    el.mainHd = h('div', { class: 'chd' }, el.tabs, el.gear, el.close);
    el.back = iconButton('back');
    el.back.textContent = '‹';
    el.setTitle = h('span', { class: 'sth' });
    el.close2 = iconButton('x');
    el.close2.textContent = '×';
    el.setHd = h('div', { class: 'chd', hidden: true }, el.back, el.setTitle, el.close2);
    el.body = h('div', { class: 'body' });
    el.dot = h('i', { class: 'd', 'aria-hidden': 'true' });
    el.ft = h('span', { class: 'ft' });
    el.rf = iconButton('rf', REFRESH);
    el.foot = h('div', { class: 'cft' }, el.dot, el.ft, el.rf);
    el.quota = h('section', { class: 'quota-pane', id: 'sq-quota', role: 'tabpanel', 'aria-labelledby': 'sq-tab-quota' }, el.body, el.foot);
    el.insights = h('section', { class: 'insights-pane', id: 'sq-insights', role: 'tabpanel', 'aria-labelledby': 'sq-tab-insights', hidden: true });
    el.settings = h('section', { class: 'settings-pane', hidden: true });
    pop.append(el.mainHd, el.setHd, el.quota, el.insights, el.settings);

    for (const tab of [el.tabQuota, el.tabInsights]) {
      tab.addEventListener('click', (e) => { e.stopPropagation(); selectTab(tab.dataset.tab); });
      tab.addEventListener('keydown', (e) => {
        const map = { ArrowLeft: 'toggle', ArrowRight: 'toggle', Home: 'quota', End: 'insights' };
        if (!map[e.key]) return;
        e.preventDefault(); e.stopPropagation();
        selectTab(map[e.key] === 'toggle' ? (activeTab === 'quota' ? 'insights' : 'quota') : map[e.key]);
        (activeTab === 'quota' ? el.tabQuota : el.tabInsights).focus();
      });
    }
    el.gear.addEventListener('click', (e) => { e.stopPropagation(); showSettings(true); });
    el.back.addEventListener('click', (e) => { e.stopPropagation(); showSettings(false); });
    for (const x of [el.close, el.close2]) x.addEventListener('click', (e) => { e.stopPropagation(); closeCard(true); });
    el.rf.addEventListener('click', (e) => { e.stopPropagation(); manualRefresh(); });

    if (typeof window.__sidequotaCreateInsights === 'function') {
      insightsView = window.__sidequotaCreateInsights(el.insights, {
        onRequest: callInsights,
        onResize: () => { if (popOpen) placePop(); },
        refreshMs: CFG.insightsRefreshMs,
        i18n: L,
      });
      insightsView.update(state && state.insights);
    } else el.insights.append(h('div', { class: 'pace', text: L.t('card.insightsUnavailable') }));
    cardLabels();
  }
  function cardLabels() {
    setText(el.tabQuota, L.t('tabs.quota'));
    setText(el.tabInsights, L.t('tabs.insights'));
    el.tabs.setAttribute('aria-label', L.t('tabs.aria'));
    for (const [b, k] of [[el.gear, 'common.settings'], [el.close, 'common.close'], [el.close2, 'common.close'], [el.back, 'common.back']]) { b.setAttribute('aria-label', L.t(k)); b.title = L.t(k); }
    setText(el.setTitle, L.t('set.title'));
    el.rf.title = L.t('quota.refreshTitle');
    applyView();
  }
  function applyView() {
    const settings = popView === 'settings';
    el.mainHd.hidden = settings;
    el.setHd.hidden = !settings;
    el.quota.hidden = settings || activeTab !== 'quota';
    el.insights.hidden = settings || activeTab !== 'insights';
    el.settings.hidden = !settings;
    host.setAttribute('data-view', settings ? 'settings' : activeTab);
    pop.setAttribute('aria-label', settings ? L.t('set.title') : activeTab === 'quota' ? L.t('card.quota') : L.t('card.insights'));
    for (const b of [el.tabQuota, el.tabInsights]) { const on = b.dataset.tab === activeTab; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; }
    if (insightsView) { if (popOpen && !settings && activeTab === 'insights') insightsView.activate(); else insightsView.deactivate(); }
  }
  function selectTab(tab) {
    activeTab = tab === 'insights' ? 'insights' : 'quota';
    popView = activeTab;
    applyView();
    if (popOpen) { renderCard(true); placePop(); }
  }
  function showSettings(on) {
    popView = on ? 'settings' : activeTab;
    if (on) buildSettings();
    applyView();
    if (popOpen) placePop();
    const target = on ? el.settings.querySelector('[tabindex="0"]') || el.back : activeTab === 'quota' ? el.tabQuota : el.tabInsights;
    if (target) target.focus();
  }

  // 额度页
  function cardStructure(v) { return [locale, prefs.style, prefs.pace, v.data, v.stopped ? 'x' : '', v.ws.map((w) => `${w.key}${w.usedUp ? 'u' : ''}${w.resetting ? 'r' : ''}${w.pace !== null ? 'p' : ''}`).join(',')].join('|'); }
  function renderCard(force = false) {
    if (!popOpen || popView !== 'quota' && !force) { if (popOpen) renderFooter(view()); return; }
    const v = view();
    const key = cardStructure(v);
    if (force || key !== cardKey) { buildCardBody(v); cardKey = key; }
    for (const p of cardParts) p(v);
    renderFooter(v);
  }
  function buildCardBody(v) {
    cardParts = [];
    const kids = [];
    if (v.ws.length) {
      for (const w0 of v.ws) {
        const title = h('span');
        const n = h('span'), small2 = h('small');
        const big = h('span', { class: 'big' }, n, small2);
        const fill = h('i'), tick = h('s', { hidden: true });
        const bar = h('div', { class: 'cbar' }, fill, tick);
        const cl = h('span'), cdf = h('b'), at = h('span');
        const crow = h('div', { class: 'crow' }, h('span', {}, cl, ' ', cdf), at);
        const pace = h('div', { class: 'pace', hidden: true });
        kids.push(h('div', { class: 'cblk', 'data-key': w0.key }, h('div', { class: 'btop' }, title, big), bar, crow, pace));
        cardParts.push((nv) => {
          const w = nv.ws.find((x) => x.key === w0.key) || w0;
          setText(title, titleOf(w));
          setText(n, w.pctText); setText(small2, L.t('quota.left'));
          setCls(big, `big${tClass(w.lv) ? ` ${tClass(w.lv)}` : ''}`);
          setCls(fill, `b-${w.lv}`);
          const wpct = `${(w.f * 100).toFixed(1)}%`; if (fill.style.width !== wpct) fill.style.width = wpct;
          const showTick = prefs.pace === 'on' && w.pace !== null;
          tick.hidden = !showTick;
          if (showTick) { tick.style.left = `calc(${(w.pace * 100).toFixed(1)}% - 1px)`; tick.title = L.t('quota.pace.tickAria', { pct: Math.round(w.pace * 100) }); }
          setText(cl, L.t(`label.${prefs.style}.countdown`));
          setText(cdf, L.fmt.full(w.secs));
          setText(at, w.resetsAt ? L.fmt.deadline(w.resetsAt, { nowMs: now() }) : '');
          let text = '', cls = 'pace';
          if (w.usedUp) { text = L.t('quota.usedUp', { t: L.fmt.rail(w.secs) }); cls = 'pace err'; }
          else if (w.resetting) text = L.t('quota.resetting');
          else if (w.pace !== null) { text = w.hot ? L.t('quota.pace.hot', { t: L.fmt.rail(w.exhaustIn) }) : L.t('quota.pace.ok'); if (w.hot) cls = 'pace hot'; }
          pace.hidden = !text; setText(pace, text); setCls(pace, cls);
        });
      }
    } else {
      const kind = emptyKind(v);
      const ring = ringIcon(36);
      if (kind === 'unlimited') { ring.fill(1, 'ok'); ring.text('∞', 'sym'); }
      else { ring.fill(0, 'stale'); ring.text(kind === 'failed' ? '!' : '—', 't-muted'); }
      const msg = h('p', { text: kind === 'unlimited' ? L.t('quota.unlimited') : kind === 'loading' ? L.t('ft.syncing') : kind === 'staleEmpty' ? L.t('ft.stale', { ago: state && state.syncedAt ? L.fmt.ago(state.syncedAt, now()) : '' }) : L.t('quota.noData') });
      const box = h('div', { class: 'cmsg' }, ring.el, msg);
      if (kind === 'failed') {
        const retry = h('button', { type: 'button', class: 'rt', text: L.t('common.retry') });
        retry.addEventListener('click', (e) => { e.stopPropagation(); manualRefresh(); });
        box.append(retry);
      }
      kids.push(box);
    }
    el.body.replaceChildren(...kids);
  }
  function renderFooter(v) {
    let text, ftCls = 'ft', dot = 'ok';
    const alive = !(lastPushAt && !helperAlive());
    if (!alive) { text = L.t('ft.stopped'); ftCls = 'ft err'; dot = 'danger'; }
    else if (pushOverdue()) { text = L.t('ft.reconnecting'); dot = 'muted'; }
    else if (!state || !state.syncedAt) { text = state && state.error ? L.t('ft.failed') : L.t('ft.syncing'); ftCls = state && state.error ? 'ft err' : 'ft'; dot = state && state.error ? 'danger' : 'muted'; }
    else if (state.error) { text = L.t('ft.failedAgo', { ago: L.fmt.ago(state.syncedAt, now()) }); ftCls = 'ft err'; dot = 'warn'; }
    else if (now() - state.syncedAt > STALE_MS) { text = L.t('ft.stale', { ago: L.fmt.ago(state.syncedAt, now()) }); ftCls = 'ft warn'; dot = 'stale'; }
    else { text = L.t('ft.auto', { ago: L.fmt.ago(state.syncedAt, now()) }); if (state.source === 'sessions') text += L.t('ft.fromSessions'); }
    setText(el.ft, text); setCls(el.ft, ftCls); setCls(el.dot, `d ${dot}`);
    const disabled = refreshing || typeof window.__sidequotaRefresh !== 'function' || !alive;
    if (el.rf.disabled !== disabled) el.rf.disabled = disabled;
    el.rf.toggleAttribute('data-busy', refreshing);
    setAttr(el.rf, 'aria-label', refreshing ? L.t('common.refreshing') : L.t('common.refresh'));
  }

  // 设置页
  function radioGroup(cls, choices, current, label, onPick, render2) {
    const group = h('div', { class: cls, role: 'radiogroup', 'aria-label': label });
    const buttons = choices.map((value) => {
      const b = h('button', { type: 'button', role: 'radio', 'aria-checked': String(value === current), tabindex: value === current ? '0' : '-1', 'data-value': value });
      render2(b, value);
      b.addEventListener('click', (e) => { e.stopPropagation(); onPick(value); });
      return b;
    });
    group.addEventListener('keydown', (e) => {
      const i = Math.max(0, choices.indexOf(current));
      const next = { ArrowRight: i + 1, ArrowDown: i + 1, ArrowLeft: i - 1, ArrowUp: i - 1, Home: 0, End: choices.length - 1 }[e.key];
      if (next === undefined) return;
      e.preventDefault(); e.stopPropagation();
      onPick(choices[(next + choices.length) % choices.length], true);
    });
    group.append(...buttons);
    return group;
  }
  const TILE = {
    ring: '<svg viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="14" fill="none" stroke="var(--track)" stroke-width="4"/><circle cx="18" cy="18" r="14" fill="none" stroke="var(--ok)" stroke-width="4" stroke-linecap="round" stroke-dasharray="88" stroke-dashoffset="30" transform="rotate(-90 18 18)"/></svg>',
    hourglass: '<svg viewBox="0 0 36 52" aria-hidden="true"><path d="M8 4c0 11 7.5 15.5 10 22-2.5 6.5-10 11-10 22h20c0-11-7.5-15.5-10-22 2.5-6.5 10-11 10-22z" fill="none" stroke="var(--fg)" stroke-width="2.4"/><path d="M11 12h14c-1 4-5 7-7 10-2-3-6-6-7-10z" fill="var(--sand)"/></svg>',
    coffee: '<svg viewBox="0 0 40 46" aria-hidden="true"><path d="M7.5 15h25l-2.2 21a4 4 0 0 1-4 3.6H13.7a4 4 0 0 1-4-3.6z" fill="none" stroke="var(--fg)" stroke-width="2.4"/><path d="M9 22h22l-1.4 13.5a3 3 0 0 1-3 2.6H13.4a3 3 0 0 1-3-2.6z" fill="#8B5A3C"/><path d="M32 19.5h2.5a4 4 0 0 1 0 8H31" fill="none" stroke="var(--fg)" stroke-width="2.4"/></svg>',
    battery: '<svg viewBox="0 0 30 50" aria-hidden="true"><rect x="3" y="5.5" width="24" height="42" rx="6.5" fill="none" stroke="var(--fg)" stroke-width="2.6"/><rect x="7" y="20" width="16" height="24" rx="3" fill="var(--ok)"/></svg>',
  };
  function buildSettings(focusPref, focusValue) {
    const t = L.t;
    const pick = (name) => (value, viaKey) => setPref(name, value, viaKey ? value : null);
    const section = (label, control) => h('div', {}, h('div', { class: 'k', text: label, 'aria-hidden': 'true' }), control);
    const toggle = (name, label, hint) => {
      const b = h('button', { type: 'button', class: 'sw2', role: 'switch', 'aria-checked': String(prefs[name] === 'on'), 'data-pref': name, 'data-value': 'switch' },
        h('span', {}, label, h('small', { text: hint })), h('i', { class: 'tog', 'aria-hidden': 'true' }));
      b.addEventListener('click', (e) => { e.stopPropagation(); setPref(name, prefs[name] === 'on' ? 'off' : 'on', 'switch'); });
      return b;
    };
    const styleGroup = radioGroup('tiles', STYLES, prefs.style, t('set.style'), pick('style'), (b, k) => { b.className = 'tile'; b.innerHTML = TILE[k]; b.append(t(`style.${k}`)); });
    const timeGroup = radioGroup('seg sm', ['countdown', 'deadline'], prefs.time, t('set.time'), pick('time'), (b, k) => { b.textContent = t(`time.${k}`); });
    const densityGroup = radioGroup('seg sm', ['auto', 'full', 'compact'], prefs.density, t('set.density'), pick('density'), (b, k) => { b.textContent = t(`set.density.${k}`); });
    const langGroup = radioGroup('seg sm', ['auto', 'zh-CN', 'en'], prefs.lang, t('set.lang'), pick('lang'), (b, k) => { b.textContent = t(k === 'auto' ? 'set.lang.auto' : k === 'zh-CN' ? 'set.lang.zh' : 'set.lang.en'); if (k === 'zh-CN') b.lang = 'zh-CN'; if (k === 'en') b.lang = 'en'; });
    for (const [g, name] of [[styleGroup, 'style'], [timeGroup, 'time'], [densityGroup, 'density'], [langGroup, 'lang']]) g.querySelectorAll('button').forEach((b) => b.setAttribute('data-pref', name));
    const content = h('div', { class: 'sett' },
      section(t('set.style'), styleGroup),
      section(t('set.time'), timeGroup),
      section(t('set.density'), densityGroup),
      toggle('today', t('set.today'), t('set.today.hint')),
      toggle('pace', t('set.pace'), t('set.pace.hint')),
      section(t('set.lang'), langGroup),
      h('div', { class: 'about', text: t('set.about', { version: VERSION }) }));
    el.settings.replaceChildren(content);
    if (focusPref) {
      const target = Array.from(el.settings.querySelectorAll('button')).find((b) => b.getAttribute('data-pref') === focusPref && b.getAttribute('data-value') === focusValue);
      if (target) target.focus();
    }
  }
  function setPref(name, value, focusValue = null) {
    if (!validPref(name, value)) return;
    writePref(name, value);
    capTier = null; // 样式、密度等变化后本征高度不同，重新选档
    if (name === 'lang' && applyLocale()) {
      cardLabels();
      if (insightsView && insightsView.setI18n) insightsView.setI18n(L);
      cardKey = null;
    }
    render(true, true);
    if (popOpen && popView === 'settings') { buildSettings(name, focusValue || (name === 'today' || name === 'pace' ? 'switch' : value)); placePop(); }
  }

  // 卡片定位：rail 右侧 +10px，垂直以触发块中心对齐并在视口内夹取，支持缩放补偿
  function sidebarReference(sc = 1) {
    const container = host.closest ? host.closest('nav, aside, [role="navigation"]') : null;
    const suitable = (e) => {
      if (e && e.matches && e.matches('main, [role="main"]')) return false;
      if (e && e.querySelector && e.querySelector('main, [role="main"]')) return false;
      const r = e && e.getBoundingClientRect ? e.getBoundingClientRect() : null;
      return r && r.width / sc >= 180 && r.width / sc <= 480 && r.height / sc >= 120;
    };
    if (suitable(container)) return { reference: container, container };
    const siblings = container && container.parentElement ? Array.from(container.parentElement.children || []) : [];
    const reference = siblings.find((e) => e !== container && suitable(e));
    return { reference: reference || null, container: container || null };
  }
  function observeWidth(reference, container) {
    if (!resizeObs) return;
    // 隐藏的相邻侧栏宽度为 0；继续观察它，重新显示时能立即恢复宽度
    const parent = container && container.parentElement;
    const previous = widthTargets.find((e) => e !== host && e !== container && e !== parent && e.isConnected && e.parentElement === parent);
    const rail = railContainer();
    const targets = [...new Set([host, reference || previous, container, parent, rail, rail && rail.parentElement].filter(Boolean))];
    if (targets.length === widthTargets.length && targets.every((e, i) => e === widthTargets[i])) return;
    resizeObs.disconnect();
    widthTargets = targets;
    for (const e of targets) resizeObs.observe(e);
  }
  function placePop() {
    const r = dock.getBoundingClientRect();
    const anchorY = r.top + r.height * popAnchorRatio;
    const before = pop.getBoundingClientRect ? pop.getBoundingClientRect() : null;
    const ratioX = before && before.width > 0 && pop.offsetWidth > 0 ? before.width / pop.offsetWidth : 1;
    const ratioY = before && before.height > 0 && pop.offsetHeight > 0 ? before.height / pop.offsetHeight : 1;
    const sx = Number.isFinite(ratioX) && ratioX > 0 ? ratioX : 1;
    const sy = Number.isFinite(ratioY) && ratioY > 0 ? ratioY : 1;
    const { reference, container } = sidebarReference(sx);
    const desired = reference ? Math.min(CARD_MAX, reference.getBoundingClientRect().width / sx) : CARD_MIN;
    pop.style.width = `${Math.round(desired)}px`;
    observeWidth(reference, container);
    pop.style.maxWidth = `${Math.max(1, innerWidth - 16) / sx}px`;
    pop.style.maxHeight = `${Math.max(1, Math.min(innerHeight - 16, activeTab === 'insights' && popView !== 'settings' ? 460 : Infinity)) / sy}px`;
    const bounds = pop.getBoundingClientRect ? pop.getBoundingClientRect() : null;
    const hgt = (bounds && bounds.height) || pop.offsetHeight || 300;
    const width = (bounds && bounds.width) || pop.offsetWidth || CARD_MIN;
    const left = Math.max(8, Math.min(innerWidth - width - 8, r.right + 10));
    const top = Math.max(8, Math.min(innerHeight - hgt - 8, anchorY - hgt / 2));
    pop.style.left = `${Math.round(left / sx)}px`;
    pop.style.top = `${Math.round(top / sy)}px`;
  }
  function openCard(source, key, tab) {
    hideTip();
    openerKey = key || null;
    if (tab) { activeTab = tab; }
    popView = activeTab;
    const d = dock.getBoundingClientRect();
    const r = source && source.getBoundingClientRect ? source.getBoundingClientRect() : null;
    popAnchorRatio = r && d.height > 0 ? clamp((r.top + r.height / 2 - d.top) / d.height, 0, 1) : 0.5;
    popOpen = true;
    pop.hidden = false;
    try { if (typeof pop.showPopover === 'function' && !pop.matches(':popover-open')) pop.showPopover(); } catch {}
    applyView();
    renderCard(true);
    placePop();
    updateDock(view(), false);
    const focusTarget = activeTab === 'quota' ? el.tabQuota : el.tabInsights;
    try { focusTarget.focus({ preventScroll: true }); } catch {}
  }
  function closeCard(restoreFocus = false) {
    if (!popOpen) return;
    popOpen = false;
    try { if (typeof pop.hidePopover === 'function' && pop.matches(':popover-open')) pop.hidePopover(); } catch {}
    pop.hidden = true;
    popView = activeTab;
    if (insightsView) insightsView.deactivate();
    const key = openerKey;
    openerKey = null;
    updateDock(view(), false);
    if (restoreFocus) {
      const target = items.find((it) => it.key === key) || items.find((it) => it.key === rovingKey) || items[0];
      if (target) { rovingKey = target.key; syncRoving(); try { target.el.focus(); } catch {} }
    }
  }
  // 兼容旧调用方式：togglePop(true/false/undefined, source)
  function togglePop(force, source = null) {
    const next = force === undefined ? !popOpen : force;
    if (next) {
      const key = source && source.dataset ? source.dataset.key : null;
      openCard(source, key, key === 'today' ? 'insights' : key ? 'quota' : null);
    } else closeCard(false);
  }
  function activateItem(item) {
    const key = item.dataset.key;
    if (key === 'retry') return;
    if (popOpen && openerKey === key) { closeCard(false); return; }
    rovingKey = key; syncRoving();
    if (key === 'today') {
      openCard(item, key, 'insights');
      if (insightsView && insightsView.select) insightsView.select('day');
    } else openCard(item, key, 'quota');
  }

  // 手动刷新：通知本机的同步程序立即拉取一次；收到新数据或 15 秒后恢复按钮
  function manualRefresh() {
    if (refreshing || typeof window.__sidequotaRefresh !== 'function' || (lastPushAt && !helperAlive())) return;
    refreshing = true;
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => { refreshing = false; tick(); }, 15000);
    try { window.__sidequotaRefresh(''); } catch {}
    tick();
  }
  function refreshDone() { if (!refreshing) return; refreshing = false; clearTimeout(refreshTimer); }

  // ───────────────────────── 构建、挂载与生命周期 ─────────────────────────
  function build() {
    host = document.createElement('div');
    host.setAttribute('data-sidequota', VERSION);
    root = host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = CSS;
    dock = h('div', { class: 'dock', role: 'toolbar', 'aria-orientation': 'vertical' });
    live = h('div', { class: 'sr', role: 'status', 'aria-live': 'polite' });
    tip = h('div', { class: 'tip', popover: 'manual', hidden: true, 'aria-hidden': 'true' });
    pop = h('div', { class: 'pop', id: 'sq-card', popover: 'manual', hidden: true, role: 'dialog', 'aria-modal': 'false' });
    root.append(style, dock, live, tip, pop);
    buildCard();

    dock.addEventListener('click', (e) => {
      const item = e.target && e.target.closest ? e.target.closest('[data-key]') : null;
      if (!item || !dock.contains(item)) return;
      e.stopPropagation();
      activateItem(item);
    });
    dock.addEventListener('keydown', (e) => {
      const keys = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End'];
      if (!keys.includes(e.key) || !items.length) return;
      e.preventDefault();
      const i = Math.max(0, items.findIndex((it) => it.key === rovingKey));
      const next = e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? Math.max(0, i - 1) : Math.min(items.length - 1, i + 1);
      rovingKey = items[next].key;
      syncRoving();
      items[next].el.focus();
    });
    dock.addEventListener('pointerover', (e) => {
      const item = e.target && e.target.closest ? e.target.closest('[data-key]') : null;
      if (item && item.dataset.key !== 'retry') scheduleTip(item);
    });
    dock.addEventListener('pointerleave', hideTip);
    dock.addEventListener('pointerout', (e) => { if (!e.relatedTarget || !dock.contains(e.relatedTarget)) hideTip(); });
    pop.addEventListener('click', (e) => e.stopPropagation());
  }

  const onDocClick = (e) => { if (popOpen && !e.composedPath().includes(host)) closeCard(false); };
  // 只在自己打开的卡片上响应 Esc；焦点在卡片里时才拦截，避免影响 Codex 的快捷键
  const onKey = (e) => {
    if (e.key !== 'Escape' || !popOpen) return;
    const inside = typeof e.composedPath === 'function' && host && e.composedPath().includes(host);
    if (inside) { e.preventDefault(); e.stopPropagation(); }
    closeCard(inside);
  };
  const onResize = () => scheduleLayout();
  const onVisibility = () => { if (!document.hidden) tick(); };

  function scheduleLayout() {
    if (layoutPending) return;
    layoutPending = true;
    let done = false;
    const run = () => { if (done) return; done = true; layoutPending = false; if (root && host && host.isConnected) { render(false, true); if (popOpen) placePop(); } };
    // rAF 在后台页面里不触发，用定时器兜底
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(run);
    setTimeout(run, 120);
  }

  function cleanupStrays() {
    try { document.querySelectorAll('[data-chatgpt-usage-visualizer]').forEach((e) => e.remove()); } catch {}
    try { document.querySelectorAll('[data-sidequota]').forEach((e) => { if (e !== host) e.remove(); }); } catch {}
  }
  function ensureMounted() {
    mountTimer = null;
    lastMountTry = now();
    if (host && host.isConnected) return;
    const anchor = findAnchor();
    if (!anchor) return;
    let target = anchor;
    for (let i = 0; i < LEVELS_UP && target.parentElement; i++) target = target.parentElement;
    // 脱离文档会让浏览器关闭顶层弹窗；重挂载前同步逻辑状态，避免下一次点击只关不弹
    if (host && popOpen) closeCard(false);
    const localeChanged = applyLocale();
    if (!host) build();
    else if (localeChanged) { cardLabels(); if (insightsView && insightsView.setI18n) insightsView.setI18n(L); }
    cleanupStrays();
    if (POSITION === 'after') target.after(host); else target.before(host);
    if (resizeObs) resizeObs.disconnect();
    widthTargets = [];
    if (typeof ResizeObserver === 'function') resizeObs = new ResizeObserver(() => scheduleLayout());
    const sc = measureScale();
    const sizing = sidebarReference(sc);
    observeWidth(sizing.reference, sizing.container);
    baseKeyCache = null;
    tick();
  }
  // 未挂载时每秒最多查找一次挂载点（对话流式输出时 DOM 变化很频繁）
  function scheduleMount() {
    if (mountTimer !== null || (host && host.isConnected)) return;
    const wait = Math.max(0, lastMountTry + 1000 - now());
    mountTimer = setTimeout(ensureMounted, wait);
  }

  function tick() {
    if (!root) return;
    const t = now();
    if (lastTickAt && t - lastTickAt > GAP_MS) graceUntil = t + GRACE_MS; // 页面刚从睡眠或冻结中恢复
    lastTickAt = t;
    host.setAttribute('data-theme', isDark() ? 'dark' : 'light');
    let idle = false;
    try { idle = document.hidden || (typeof document.hasFocus === 'function' && !document.hasFocus()); } catch {}
    host.toggleAttribute('data-idle', idle);
    // ResizeObserver 偶尔漏报（例如过渡动画期间页面在后台）：每秒核对一次侧栏尺寸
    const rail = railContainer();
    if (rail) {
      const size = `${rail.clientHeight}x${host.clientWidth}`;
      if (size !== lastRailSize) { lastRailSize = size; if (baseKeyCache !== null) scheduleLayout(); }
    }
    render();
    if (popOpen) { renderCard(); placePop(); }
  }

  function start() {
    ensureMounted();
    observer = new MutationObserver(() => { if (!(host && host.isConnected)) scheduleMount(); });
    observer.observe(document.documentElement, { childList: true, subtree: true });
    timer = setInterval(tick, 1000);
    lastTickAt = now();
    document.addEventListener('click', onDocClick, true);
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('visibilitychange', onVisibility);
    if (typeof addEventListener === 'function') addEventListener('resize', onResize);
  }

  window.__sidequota = {
    version: VERSION,
    build: BUILD,
    update(payload) {
      lastPushAt = now();
      refreshDone();
      state = payload && typeof payload === 'object' ? payload : null;
      if (state && state.insights && state.insights.status === 'ready') lastInsights = state.insights;
      if (insightsView) insightsView.update(state && state.insights);
      if (!root) return;
      render();
      if (popOpen) { renderCard(); placePop(); }
    },
    status() {
      const mounted = !!(host && host.isConnected);
      // shown：挂载后是否真的渲染了内容（空间不足时档位为 H，或 P 档正常时不占空间）
      return {
        mounted, anchorFound: !!findAnchor(), hasData: !!(state && state.syncedAt),
        shown: mounted && items.length > 0, tier: form === 'rail' ? tier : density, invalidSelectors: BAD_ANCHORS.length,
      };
    },
    destroy() {
      if (insightsView) insightsView.destroy();
      if (observer) observer.disconnect();
      if (resizeObs) resizeObs.disconnect();
      widthTargets = [];
      clearInterval(timer);
      clearTimeout(mountTimer); clearTimeout(refreshTimer); clearTimeout(tipTimer);
      document.removeEventListener('click', onDocClick, true);
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('visibilitychange', onVisibility);
      if (typeof removeEventListener === 'function') removeEventListener('resize', onResize);
      if (host) host.remove();
      host = root = dock = pop = tip = live = null;
      if (window.__sidequota && window.__sidequota.build === BUILD) delete window.__sidequota;
    },
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();
