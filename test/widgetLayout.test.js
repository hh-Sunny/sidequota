// Narrow-rail tiers (DESIGN §3.2/§3.3): intrinsic heights, thresholds, hysteresis, free-space
// measurement, overflow protection and the 48px text-width limit in both languages.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createPage, railLayout, loadWidget } from './page-harness.js';

const HOUR = 3600;
const TIERS = ['L', 'M', 'S', 'XS', 'P', 'H'];

function payload(now, { used5 = 28, usedW = 54, syncedAgo = 8000, error = null, today = true, windows } = {}) {
  const s = now / 1000;
  const day = (o) => new Date(now + o * 86400000).toISOString().slice(0, 10);
  const daily = Array.from({ length: 7 }, (_, i) => ({ date: day(i - 6), totalTokens: 400000 + i * 90000 }));
  return {
    windows: windows || [
      { label: '5 小时', usedPercent: used5, windowMinutes: 300, resetsAt: s + 2 * HOUR + 600 },
      { label: '每周', usedPercent: usedW, windowMinutes: 10080, resetsAt: s + 28 * HOUR },
    ],
    syncedAt: syncedAgo === null ? null : now - syncedAgo, error, source: 'app-server',
    insights: today ? { status: 'ready', scannedAt: now - 60000, timeZone: 'UTC', coverage: {}, ranges: { day: { totals: { totalTokens: 1210000 }, daily: daily.slice(-1) }, week: { totals: {}, daily } } } : null,
  };
}
function setup({ height = 900, width = 52, scale = 1, config = {}, stored, data = {}, hostHeight } = {}) {
  const page = createPage({ stored });
  const layout = railLayout(page, { height, width, scale, hostHeight });
  const api = loadWidget(page, config);
  const send = (opts = {}) => { page.win.__sidequota.update(payload(page.clock.now(), opts)); page.clock.advance(150); };
  send(data);
  const resize = (next) => { layout.set(next); api.scheduleLayout(); page.clock.advance(150); };
  return { page, api, layout, send, resize };
}
const heights = (api, v = api.view()) => Object.fromEntries(TIERS.map((t) => [t, api.tierHeight(t, v)]));
const below = (t) => TIERS[TIERS.indexOf(t) + 1];

// ───────────────────────── intrinsic heights ─────────────────────────
test('ring tier heights stay within a few pixels of the design table', () => {
  const { api } = setup();
  const h = heights(api);
  // DESIGN §3.2 (ring): L 270, M 210, S 146, XS 72; the widget also counts the divider line.
  assert.ok(h.L >= 265 && h.L <= 290, `L ${h.L}`);
  assert.ok(h.M >= 205 && h.M <= 225, `M ${h.M}`);
  assert.ok(h.S >= 140 && h.S <= 165, `S ${h.S}`);
  assert.ok(h.XS >= 70 && h.XS <= 85, `XS ${h.XS}`);
  assert.ok(h.L > h.M && h.M > h.S && h.S > h.XS && h.XS > h.P);
  assert.equal(h.P, 0, 'P takes no space when nothing needs attention');
  assert.equal(h.H, 0);
});

test('other styles stay within the design maximums', () => {
  for (const style of ['hourglass', 'coffee', 'battery']) {
    const { api } = setup({ config: { style } });
    const h = heights(api);
    // DESIGN §3.2 (tallest non-ring style): L 324, M 264, S 178, XS 82; like the ring tiers, the
    // widget also counts the divider line and dock padding (about 6–13px more than the table).
    assert.ok(h.L <= 340 && h.M <= 280 && h.S <= 195 && h.XS <= 95, `${style} ${JSON.stringify(h)}`);
    assert.ok(h.L > h.M && h.M > h.S && h.S > h.XS);
  }
});

test('every block keeps a 44px hit target', () => {
  const { api } = setup();
  const v = api.view();
  for (const t of ['L', 'M', 'S', 'XS']) {
    for (const it of api.railPlan(t, v)) if (!['sep', 'stop', 'pip'].includes(it.kind)) assert.ok(api.tierHeight(t, v) > 44);
  }
});

// ───────────────────────── thresholds and hysteresis ─────────────────────────
test('each tier is chosen exactly at its height and the next one just below it', () => {
  const { api, send } = setup();
  const v = api.view();
  const h = heights(api, v);
  for (const t of ['L', 'M', 'S', 'XS']) {
    assert.equal(api.chooseTier(h[t], v, null), t, `${t} at ${h[t]}`);
    assert.equal(api.chooseTier(h[t] - 1, v, null), below(t), `${below(t)} at ${h[t] - 1}`);
  }
  // With something to flag, P is a 4px status bar and needs a little room.
  send({ used5: 92 });
  const alert = api.view();
  const p = api.tierHeight('P', alert);
  assert.ok(p > 0 && p <= 24, `P ${p}`);
  assert.equal(api.chooseTier(p, alert, null), 'P');
  assert.equal(api.chooseTier(p - 1, alert, null), 'H');
});

test('stepping up needs 16px of headroom; stepping down happens as soon as the tier no longer fits', () => {
  const { api } = setup();
  const v = api.view();
  const h = heights(api, v);
  assert.equal(api.HYST, 16);
  assert.equal(api.chooseTier(h.L + 15, v, 'M'), 'M');
  assert.equal(api.chooseTier(h.L + 16, v, 'M'), 'L');
  assert.equal(api.chooseTier(h.M + 15, v, 'S'), 'S');
  assert.equal(api.chooseTier(h.M + 16, v, 'S'), 'M');
  assert.equal(api.chooseTier(h.L + 16, v, 'XS'), 'L', 'a big jump can skip tiers');
  assert.equal(api.chooseTier(h.L, v, 'L'), 'L');
  assert.equal(api.chooseTier(h.L - 1, v, 'L'), 'M');
  assert.equal(api.chooseTier(h.S - 1, v, 'L'), 'XS', 'a big drop can skip tiers');
});

test('L needs the today block; without it M is the richest tier', () => {
  const off = setup({ stored: { 'sidequota:today': 'off' } });
  assert.equal(off.api.chooseTier(2000, off.api.view(), null), 'M');
  assert.equal(off.api.tier, 'M');
  const none = setup({ data: { today: false } });
  assert.equal(none.api.tier, 'M');
});

test('the compact density setting caps the narrow rail at S', () => {
  const { api } = setup({ stored: { 'sidequota:density': 'compact' } });
  assert.equal(api.chooseTier(2000, api.view(), null), 'S');
});

test('XS shows the tightest window; ties go to the shorter window', () => {
  const { api, send } = setup();
  send({ used5: 20, usedW: 70 });
  assert.equal(api.view().tight.key, 'm10080');
  send({ used5: 60, usedW: 60 });
  assert.equal(api.view().tight.key, 'm300');
  send({ used5: 100, usedW: 99.5 });
  assert.equal(api.view().tight.key, 'm300', 'used up counts as zero');
  const plan = api.railPlan('XS', api.view());
  assert.deepEqual([...plan].map((it) => it.kind), ['single', 'sep']);
});

test('the P status bar appears only when something needs attention', () => {
  const { page, api, send } = setup();
  assert.deepEqual([...api.railPlan('P', api.view())], []);
  send({ used5: 80 });
  assert.equal(api.railPlan('P', api.view())[0].lv, 'warn');
  send({ used5: 95 });
  assert.equal(api.railPlan('P', api.view())[0].lv, 'danger');
  send({ error: 'x' });
  assert.equal(api.railPlan('P', api.view())[0].lv, 'warn');
  send({ syncedAgo: 700000 });
  assert.equal(api.railPlan('P', api.view())[0].lv, 'stale');
  page.clock.advance(125000);
  assert.equal(api.railPlan('P', api.view())[0].lv, 'danger');
});

// ───────────────────────── measuring free space ─────────────────────────
test('free space runs from the last visible nav icon to the native button, minus 12px', () => {
  // Model: icons end at 396px, the bottom block is 84px, so free = height - 396 - 84 - 12.
  const { page, api } = setup({ height: 900 });
  assert.equal(api.SAFE, 12);
  assert.equal(api.measureFree(), 900 - 396 - 84 - 12);
  // An empty spacer between the icons and the widget is skipped …
  const pad = page.doc.createElement('div');
  pad.__rect = { top: 400, left: 0, width: 52, height: 120 };
  page.spacer.before(pad);
  assert.equal(api.measureFree(), 900 - 396 - 84 - 12);
  // … but anything with text, an icon or a control counts as content.
  pad.append('Beta');
  assert.equal(api.measureFree(), 900 - 520 - 84 - 12 + 0);
  pad.textContent = '';
  pad.__position = 'absolute';
  pad.append(page.doc.createElement('button'));
  assert.equal(api.measureFree(), 900 - 396 - 84 - 12, 'absolutely positioned overlays are ignored');
});

test('measurements are in unscaled pixels under an ancestor zoom', () => {
  for (const scale of [0.9, 1.25]) {
    const { api } = setup({ height: 900, scale });
    assert.ok(Math.abs(api.measureFree() - 408) < 0.01, `zoom ${scale}: ${api.measureFree()}`);
    assert.equal(api.tier, 'L');
  }
});

test('an overflowing rail counts against the free space (no stuck L tier when the window shrinks)', () => {
  const { api, layout, page } = setup({ height: 900 });
  assert.equal(api.tier, 'L');
  // Shrink without letting the widget re-measure: the rail now overflows by the widget's excess.
  layout.set({ height: 700 });
  assert.ok(page.rail.scrollHeight > page.rail.clientHeight);
  const h = heights(api);
  assert.equal(api.measureFree(), 700 - 396 - 84 - 12, 'same answer as a rail that is not overflowing');
  assert.ok(api.measureFree() < h.L && api.measureFree() < h.M);
  api.render(false, true);
  assert.equal(api.tier, 'S');
  assert.equal(page.rail.scrollHeight, page.rail.clientHeight);
});

test('overflow caused by others is not blamed on the widget', () => {
  // The icons alone are taller than the rail: the widget can only hide itself.
  const { api, page } = setup({ height: 460 });
  assert.equal(api.tier, 'H');
  assert.ok(page.rail.scrollHeight > page.rail.clientHeight);
});

test('PRD 6.1: status() tells a widget hidden for lack of space from a shown one (doctor: "not enough space")', () => {
  const small = setup({ height: 460 });
  assert.equal(small.api.tier, 'H');
  assert.deepEqual(JSON.parse(JSON.stringify(small.page.win.__sidequota.status())), { mounted: true, anchorFound: true, hasData: true, shown: false, tier: 'H', invalidSelectors: 0 });
  const roomy = setup({ height: 900 });
  const st = roomy.page.win.__sidequota.status();
  assert.equal(st.shown, true);
  assert.equal(st.tier, roomy.api.tier);
});

test('if the rendered widget is taller than estimated, it steps down once and does not bounce back', () => {
  let extra = 40;
  const rendered = (a) => (a && a.host && a.host.isConnected ? a.tierHeight(a.tier, a.view()) + extra : 0);
  const { api, page, layout } = setup({ height: 790, hostHeight: rendered });
  assert.equal(api.tier, 'M', 'L overflowed after rendering, so the guard stepped down');
  assert.ok(page.rail.scrollHeight <= page.rail.clientHeight);
  for (let i = 0; i < 5; i++) { api.scheduleLayout(); page.clock.advance(150); assert.equal(api.tier, 'M'); }
  // A real resize lifts the cap.
  extra = 0;
  layout.set({ height: 900 });
  api.scheduleLayout(); page.clock.advance(150);
  assert.equal(api.tier, 'L');
});

test('dragging the window height steps through L/M/S/XS without overflow or flapping', () => {
  const { api, page, resize } = setup({ height: 1000 });
  const h = heights(api);
  const free = (H) => H - 396 - 84 - 12;
  const down = new Map(), up = new Map();
  for (let H = 1000; H >= 480; H -= 10) {
    resize({ height: H });
    down.set(H, api.tier);
    assert.ok(page.rail.scrollHeight <= page.rail.clientHeight || api.tier === 'H', `overflow at ${H} (${api.tier})`);
    const expected = ['L', 'M', 'S', 'XS', 'P'].find((t) => h[t] <= free(H)) || 'H';
    assert.equal(api.tier, expected, `down at ${H}`);
  }
  for (let H = 480; H <= 1000; H += 10) {
    resize({ height: H });
    up.set(H, api.tier);
    assert.ok(page.rail.scrollHeight <= page.rail.clientHeight || api.tier === 'H', `overflow at ${H}`);
    assert.ok(TIERS.indexOf(up.get(H)) >= TIERS.indexOf(down.get(H)), `hysteresis at ${H}`);
  }
  assert.equal(up.get(1000), 'L');
  const seen = [...down.values()];
  for (const t of ['L', 'M', 'S', 'XS', 'P']) assert.ok(seen.includes(t), `${t} is reachable`);
  for (let i = 1; i < seen.length; i++) assert.ok(TIERS.indexOf(seen[i]) >= TIERS.indexOf(seen[i - 1]), 'monotonic on the way down');
  // Holding still never changes the tier.
  resize({ height: 760 });
  const t = api.tier;
  page.clock.advance(10000);
  assert.equal(api.tier, t);
});

test('the widget never stretches the host layout', () => {
  const { api } = setup();
  const css = api.root.querySelector('style').textContent;
  assert.ok(!/flex:\s*1/.test(css.split('/* 展开侧栏 */')[0]), 'no flex:1 on the narrow dock');
  assert.ok(!/overflow-y:\s*(auto|scroll)/.test(css), 'no scrollbars');
  assert.equal(api.host.style.flex, '');
});

// ───────────────────────── 48px text width (DESIGN §3.4) ─────────────────────────
const NOMINAL = { lbl: 11, cd: 10, pct2: 10.5, tv: 11, st: 10, stopline: 10 };
const SMALL = { lbl: 10, pct2: 10 };
const WEIGHT = { tv: 600, stopline: 600 };

for (const locale of ['zh-CN', 'en']) {
  test(`${locale}: every narrow-rail text fits the 48px rail at its rendered size in L/M/S/XS`, () => {
    for (const style of ['ring', 'hourglass', 'coffee', 'battery']) {
      for (const time of ['countdown', 'deadline']) {
        for (const scene of [{}, { used5: 100 }, { used5: 92, windows: undefined }]) {
          const { page, api, send, resize } = setup({ width: 48, config: { locale, style, timeDisplay: time } });
          send(scene);
          const S = page.win.__sidequotaStrings;
          const avail = api.availWidth();
          assert.equal(avail, 46);
          const seen = new Set();
          for (const H of [1000, 820, 760, 700, 640, 600]) {
            resize({ height: H });
            seen.add(api.tier);
            for (const [cls, size] of Object.entries(NOMINAL)) {
              for (const el of api.dock.querySelectorAll(`.${cls}`)) {
                const nominal = /^(S|XS)$/.test(api.tier) && SMALL[cls] ? SMALL[cls] : size;
                const px = parseFloat(el.style.fontSize) || nominal;
                for (const line of el.textContent.split('\n')) {
                  for (const part of cls === 'st' ? line.split(' ') : [line]) {
                    assert.ok(S.textWidth(part, px, WEIGHT[cls] || 400) <= avail + 0.01, `${locale}/${style}/${time}/${api.tier}: "${part}" at ${px}px in .${cls}`);
                  }
                }
                assert.equal(el.style.fontSize, '', `${locale}/${style}/${time}/${api.tier}: .${cls} "${el.textContent}" had to shrink`);
              }
            }
          }
          for (const t of ['L', 'M', 'S', 'XS']) assert.ok(seen.has(t), `${style}: ${t} rendered`);
        }
      }
    }
  });
}

test('time labels that would overflow switch to the short form', () => {
  const en = setup({ width: 48, config: { locale: 'en' } });
  assert.equal(en.api.timeLabel(), 'In', '"Resets in" is wider than 46px');
  en.api.setPref('time', 'deadline');
  assert.equal(en.api.timeLabel(), 'At');
  en.api.setPref('style', 'coffee');
  assert.equal(en.api.timeLabel(), 'Refill at', 'labels that fit stay as they are');
  const zh = setup({ width: 40, config: { locale: 'zh-CN', timeDisplay: 'deadline' } });
  assert.equal(zh.api.compact, true);
  assert.equal(zh.api.host.hasAttribute('data-compact'), true);
  assert.equal(zh.api.timeLabel(), '重置', 'extra-narrow rail uses the short label');
  const zhNormal = setup({ width: 48, config: { locale: 'zh-CN', timeDisplay: 'deadline' } });
  assert.equal(zhNormal.api.timeLabel(), '重置时间');
});

test('rail strings stay inside 46px at their sizes in both languages', () => {
  const { page } = setup();
  const S = page.win.__sidequotaStrings;
  const now = page.clock.now();
  for (const locale of ['zh-CN', 'en']) {
    const L = S.create(locale);
    const fit = (text, size, weight = 400) => { for (const line of String(text).split('\n')) assert.ok(S.textWidth(line, size, weight) <= 46, `${locale}: "${line}" at ${size}px is ${S.textWidth(line, size, weight).toFixed(1)}px`); };
    for (const s of [null, 0, 42, 2530, 4 * HOUR + 179, 23 * HOUR + 59 * 60, 6 * 86400 + 23 * HOUR]) fit(L.fmt.rail(s), 10);
    for (const days of [0, 1, 3, 10, 40]) fit(L.fmt.deadline(now / 1000 + days * 86400 + 600, { narrow: true, nowMs: now }), 10);
    for (const k of ['window.weekly', 'window.generic', 'rail.today']) fit(L.t(k), 11);
    fit(L.t('window.hours', { n: 5 }), 11);
    fit(L.t('window.days', { n: 30 }), 11);
    // Loading shows skeleton blocks, so "Syncing…" never appears in the narrow rail.
    for (const k of ['rail.stale', 'rail.unlimited', 'rail.resetting']) fit(L.t(k), 10);
    fit(L.t('rail.stopped'), 10, 600);
    for (const n of [0, 999, 999949, 12500000, 2100000000]) fit(L.fmt.tokens(n), 11, 600);
    assert.equal(L.t('rail.stale'), locale === 'en' ? 'Stale' : '已过期');
  }
});
