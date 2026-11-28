// Shared page strings (DESIGN §11): table completeness, language selection, plurals and formats.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import { createPage, railLayout, loadWidget } from './page-harness.js';

const source = fs.readFileSync(new URL('../src/widgetStrings.js', import.meta.url), 'utf8');
// Loads the strings with a fixed system hour cycle so clock formats are deterministic.
function strings(hourCycle = 'h23') {
  const SysIntl = Object.create(Intl);
  SysIntl.DateTimeFormat = function DateTimeFormat(locale, opts) { return new Intl.DateTimeFormat(locale || (hourCycle === 'h12' ? 'en-US' : 'en-GB'), opts); };
  const ctx = vm.createContext({ window: {}, Intl: SysIntl });
  vm.runInContext(source, ctx);
  return ctx.window.__sidequotaStrings;
}
const S = strings();
const zh = S.create('zh-CN');
const en = S.create('en');
const HOUR = 3600, DAY = 86400;

test('every key has non-empty zh-CN and en text, and English uses no unknown placeholders', () => {
  const vars = (s) => new Set([...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]));
  for (const [key, row] of Object.entries(S.STRINGS)) {
    assert.equal(row.length, 2, key);
    assert.ok(typeof row[0] === 'string' && row[0].length > 0, `${key} zh`);
    assert.ok(typeof row[1] === 'string' && row[1].length > 0, `${key} en`);
    // English may drop a placeholder (e.g. "in {t}" has no verb) and uses month names ({mon}).
    const zhVars = vars(row[0]);
    for (const form of row[1].split('|')) for (const v of vars(form)) assert.ok(zhVars.has(v) || v === 'mon', `${key}: {${v}} only in English`);
  }
});

test('the table covers every page string in the design spec', () => {
  const design = fs.readFileSync(new URL('../docs/design/DESIGN.md', import.meta.url), 'utf8');
  const start = design.indexOf('const STRINGS = {');
  const block = design.slice(start, design.indexOf('\n};', start));
  const keys = [...block.matchAll(/^\s*'([\w.]+)':/gm)].map((m) => m[1]).filter((k) => !k.startsWith('launcher.'));
  assert.ok(keys.length > 150);
  for (const k of keys) assert.ok(k in S.STRINGS, `missing ${k}`);
  assert.equal(S.STRINGS['app.name'][0], 'SideQuota');
  assert.ok(!JSON.stringify(S.STRINGS).includes('{{'), 'no unreplaced name placeholders');
});

test('language: settings choice beats config, which beats detection', () => {
  assert.equal(S.resolve({ preference: 'en', config: 'zh-CN', anchorLabel: '用量', documentLang: 'zh-CN' }), 'en');
  assert.equal(S.resolve({ preference: 'auto', config: 'en', anchorLabel: '用量' }), 'en');
  assert.equal(S.resolve({ preference: 'auto', config: 'auto', anchorLabel: 'Usage', documentLang: 'zh-CN' }), 'en', 'the matched mount point names the Codex UI language');
  assert.equal(S.resolve({ config: 'auto', anchorLabel: '用量', documentLang: 'en-US' }), 'zh-CN');
  assert.equal(S.resolve({ documentLang: 'zh-Hant-TW', navigatorLanguage: 'en-US' }), 'zh-CN');
  assert.equal(S.resolve({ documentLang: '', navigatorLanguage: 'zh' }), 'zh-CN');
  assert.equal(S.resolve({ documentLang: 'fr-FR', navigatorLanguage: 'zh-CN' }), 'en', 'any non-Chinese page language means English');
  assert.equal(S.resolve({}), 'en');
  for (const [input, out] of [['zh', 'zh-CN'], ['zh_CN', 'zh-CN'], ['ZH-hans', 'zh-CN'], ['en-GB', 'en'], ['EN', 'en'], ['auto', null], ['de', null], [42, null], ['', null]]) assert.equal(S.normalize(input), out, String(input));
});

test('the widget picks its language from storage, config, the mount point, then the page', () => {
  const run = (opts, config = {}) => {
    const page = createPage(opts);
    railLayout(page);
    return loadWidget(page, config).locale;
  };
  assert.equal(run({ stored: { 'sidequota:lang': 'en' } }, { locale: 'zh-CN' }), 'en');
  assert.equal(run({ stored: { 'sidequota:lang': 'bogus' } }, { locale: 'en' }), 'en');
  assert.equal(run({}, { locale: 'en' }), 'en');
  assert.equal(run({ anchorLabel: 'Usage', lang: 'zh-CN' }, { locale: 'auto' }), 'en');
  assert.equal(run({ anchorLabel: '用量', lang: 'en', navigatorLanguage: 'en-US' }), 'zh-CN');
  assert.equal(run({ storageThrows: true, anchorLabel: 'Usage' }, {}), 'en');
});

test('t() interpolates and picks English plural forms', () => {
  assert.equal(zh.t('window.title', { label: '5 小时' }), '5 小时额度');
  assert.equal(en.t('window.title', { label: '5-hour' }), '5-hour limit');
  assert.equal(en.t('dur.long.h', { n: 1 }), '1 hour');
  assert.equal(en.t('dur.long.h', { n: 4 }), '4 hours');
  assert.equal(zh.t('dur.long.h', { n: 4 }), '4 小时');
  assert.equal(en.t('missing.key'), 'missing.key');
  assert.equal(en.t('rail.item.aria', { label: '5-hour' }), '5-hour limit: {pct}% left, {when}. Press Enter for details', 'unknown variables stay visible rather than becoming "undefined"');
  assert.deepEqual([...en.parts('row.today', { n: 'X' })], ['Today ', 'X', ' tokens']);
});

test('rail countdowns use minute precision and always round down (DESIGN §11.3)', () => {
  const cases = [[null, '—', '—'], [0, '重置中', 'Resetting'], [-5, '重置中', 'Resetting'], [42, '<1分', '<1m'], [60, '1分', '1m'], [2530, '42分', '42m'],
    [4 * HOUR + 2 * 60 + 59, '4:02', '4:02'], [23 * HOUR + 59 * 60 + 59, '23:59', '23:59'], [DAY + 4 * HOUR + 59 * 60, '1天4时', '1d 4h'], [6 * DAY, '6天0时', '6d 0h']];
  for (const [s, z, e] of cases) {
    assert.equal(zh.fmt.rail(s), z, `zh ${s}`);
    assert.equal(en.fmt.rail(s), e, `en ${s}`);
  }
});

test('card countdowns use second precision', () => {
  assert.equal(zh.fmt.full(42), '00:00:42');
  assert.equal(zh.fmt.full(4 * HOUR + 2 * 60 + 44), '04:02:44');
  assert.equal(zh.fmt.full(DAY + 4 * HOUR + 11 * 60 + 43), '1天 04:11:43');
  assert.equal(en.fmt.full(DAY + 4 * HOUR + 11 * 60 + 43), '1d 04:11:43');
  assert.equal(en.fmt.full(0), 'Resetting…');
  assert.equal(en.fmt.full(null), '—');
});

test('screen readers get long durations', () => {
  assert.equal(zh.fmt.long(4 * HOUR + 2 * 60), '4 小时 2 分钟');
  assert.equal(en.fmt.long(4 * HOUR + 2 * 60), '4 hours 2 minutes');
  assert.equal(en.fmt.long(HOUR + 60), '1 hour 1 minute');
  assert.equal(en.fmt.long(DAY + 4 * HOUR + 30 * 60), '1 day 4 hours');
  assert.equal(en.fmt.long(30), 'less than a minute');
  assert.equal(zh.fmt.long(30), '不到 1 分钟');
  assert.equal(en.fmt.long(0), 'resetting');
});

test('reset times: same day, tomorrow, weekday and date in the rail and the card', () => {
  const base = new Date(2026, 10, 27, 10, 0, 0).getTime(); // a Friday
  const at = (days, h, m) => new Date(2026, 10, 27 + days, h, m, 0).getTime() / 1000;
  assert.equal(zh.fmt.deadline(at(0, 21, 51), { narrow: true, nowMs: base }), '21:51');
  assert.equal(zh.fmt.deadline(at(0, 21, 51), { nowMs: base }), '今天 21:51');
  assert.equal(en.fmt.deadline(at(0, 21, 51), { nowMs: base }), 'Today 21:51');
  assert.equal(zh.fmt.deadline(at(1, 0, 18), { narrow: true, nowMs: base }), '明天\n00:18');
  assert.equal(en.fmt.deadline(at(1, 0, 18), { narrow: true, nowMs: base }), 'Tmr\n00:18');
  assert.equal(en.fmt.deadline(at(1, 0, 18), { nowMs: base }), 'Tomorrow 00:18');
  assert.equal(zh.fmt.deadline(at(3, 0, 27), { narrow: true, nowMs: base }), '周一\n00:27');
  assert.equal(en.fmt.deadline(at(3, 0, 27), { nowMs: base }), 'Mon 00:27');
  assert.equal(zh.fmt.deadline(at(15, 0, 27), { nowMs: base }), '12/12 00:27');
  assert.equal(en.fmt.deadline(at(15, 0, 27), { nowMs: base }), 'Dec 12, 00:27');
  assert.equal(en.fmt.deadline(at(15, 0, 27), { narrow: true, nowMs: base }), 'Dec 12\n00:27');
  assert.equal(zh.fmt.deadline(at(0, 21, 51), { row: true, nowMs: base }), '21:51');
});

test('English follows a 12-hour system clock; Chinese always uses 24 hours', () => {
  const S12 = strings('h12');
  const base = new Date(2026, 10, 27, 10, 0, 0).getTime();
  const ts = new Date(2026, 10, 27, 16, 27, 0).getTime() / 1000;
  assert.equal(S12.create('en').fmt.deadline(ts, { nowMs: base }), 'Today 4:27 PM');
  assert.equal(S12.create('en').fmt.deadline(ts, { narrow: true, nowMs: base }), '4:27p');
  assert.equal(S12.create('zh-CN').fmt.deadline(ts, { nowMs: base }), '今天 16:27');
});

test('tokens use K/M/B in both languages; exact values use separators', () => {
  for (const L of [zh, en]) {
    assert.equal(L.fmt.tokens(999), '999');
    assert.equal(L.fmt.tokens(1210000), '1.2M');
    assert.equal(L.fmt.tokens(2100000000), '2.1B');
    assert.equal(L.fmt.tokens(-1), '—');
    assert.equal(L.fmt.exact(1234567), '1,234,567');
  }
});

test('"updated … ago" phrases', () => {
  const now = 10_000_000;
  assert.equal(zh.fmt.ago(now - 3000, now), '刚刚更新');
  assert.equal(zh.fmt.ago(now - 14000, now), '14 秒前更新');
  assert.equal(en.fmt.ago(now - 3 * 60000, now), 'Updated 3m ago');
  assert.equal(en.fmt.ago(now - 2 * 3600000, now), 'Updated 2h ago');
});

test('the width estimate treats CJK as full width and narrow Latin letters as narrow', () => {
  assert.equal(S.textWidth('已过期', 10), 30);
  assert.ok(S.textWidth('iii', 10) < S.textWidth('mmm', 10));
  assert.ok(S.textWidth('Stale', 10, 600) > S.textWidth('Stale', 10, 400));
});
