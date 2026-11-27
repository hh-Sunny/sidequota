import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, appendFile, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { scanUsage, UsageInsights } from '../src/insights.js';

const NOW = Date.parse('2026-11-05T12:00:00Z');
const TS = '2026-11-05T10:00:00Z';
const options = { now: () => NOW, timeZone: 'UTC' };
const event = (type, payload, timestamp = TS) => ({ type, payload, timestamp });
const ctx = (turn_id, model = 'model-a') => event('turn_context', { turn_id, model });
const usage = (input_tokens = 100, output_tokens = 20, extra = {}) => ({ input_tokens, cached_input_tokens: 0, cache_write_input_tokens: 0, output_tokens, reasoning_output_tokens: 0, ...extra });
const response = (response_id, turn_id, counters = usage(), timestamp = TS) => event('token_usage_record', { response_id, turn_id, usage: counters }, timestamp);
const legacy = (turn_id, total, last, timestamp = TS) => event('event_msg', { type: 'token_count', turn_id, info: { total_token_usage: total, last_token_usage: last } }, timestamp);
async function fixture(rows, name = 'session.jsonl') {
  const dir = await mkdtemp(path.join(tmpdir(), 'usage-test-'));
  await writeFile(path.join(dir, name), rows.map(row => typeof row === 'string' ? row : JSON.stringify(row)).join('\n') + '\n');
  return dir;
}
const scan = (sessionsDir, extra = {}) => scanUsage({ ...options, sessionsDir, ...extra });
const totals = result => result.ranges.all.totals;

test('exports the local usage scanning API', async () => {
  const api = await import('../src/insights.js').catch(() => ({}));
  assert.equal(typeof api.scanUsage, 'function');
  assert.equal(typeof api.UsageInsights, 'function');
});

test('counts response increments once, joins later context, and suppresses legacy for that turn', async () => {
  const dir = await fixture([response('r1', 't1'), legacy('t1', usage(100), usage(100)), response('r1', 't1'), ctx('t1'), ctx('t2', 'model-b'), response('r2', 't2', usage(50, 10))]);
  const result = await scan(dir);
  assert.equal(result.status, 'ready');
  assert.equal(totals(result).totalTokens, 180);
  assert.equal(totals(result).responses, 2);
  assert.deepEqual(result.ranges.all.models.map(row => [row.name, row.totalTokens]), [['model-a', 120], ['model-b', 60]]);
  assert.equal(totals(result).skillCalls, null);
  assert.equal(result.coverage.skillTelemetryAvailable, false);
});

test('legacy cumulative snapshots deduplicate and treat initial and reset counters as unassigned baselines', async () => {
  const dir = await fixture([ctx('t1'), legacy('t1', usage(1000, 200), usage(100, 20)), legacy('t1', usage(1000, 200), usage(100, 20)), legacy('t1', usage(1050, 210), usage(50, 10)), legacy('t1', usage(5, 1), usage(5, 1)), legacy('t1', usage(5, 1), usage(5, 1))]);
  const result = await scan(dir);
  assert.equal(totals(result).totalTokens, 60);
  assert.equal(totals(result).responses, 1);
  assert.equal(result.coverage.legacyFallback, true);
  assert.equal(result.coverage.resetCounters, 1);
  assert.equal(result.coverage.partial, true);
});

test('legacy initial cumulative-only counters remain unassigned; later deltas count', async () => {
  const result = await scan(await fixture([ctx('t1'), legacy('t1', usage(1000, 200), null), legacy('t1', usage(1050, 210), null)]));
  assert.equal(totals(result).totalTokens, 60);
  assert.equal(result.coverage.unassignedTokens, 1200);
});

test('model pricing bills subsets once and reports partial cost for unknown cache-write price', async () => {
  const dir = await fixture([ctx('t1'), response('r1', 't1', usage(100, 20, { cached_input_tokens: 40, reasoning_output_tokens: 10, cache_write_input_tokens: 5 }))]);
  const price = { 'model-a': { inputPerMillion: 2, cachedInputPerMillion: 1, outputPerMillion: 4 } };
  const result = await scan(dir, { pricing: price });
  assert.equal(totals(result).totalTokens, 120);
  assert.equal(totals(result).reasoningOutputTokens, 10);
  assert.equal(totals(result).pricedTokens, 115);
  assert.equal(totals(result).unpricedTokens, 5);
  assert.ok(Math.abs(totals(result).estimatedUsd - 0.00023) < 1e-12);
  const complete = await scan(dir, { pricing: { 'model-a': { ...price['model-a'], cacheWritePerMillion: 3 } } });
  assert.equal(totals(complete).pricedTokens, 120);
  assert.ok(Math.abs(totals(complete).estimatedUsd - 0.000245) < 1e-12);
});

test('unknown models and invalid or inherited rates remain unpriced', async () => {
  const pricing = Object.create({ 'model-a': { inputPerMillion: 0, cachedInputPerMillion: 0, outputPerMillion: 0 } });
  const result = await scan(await fixture([response('r1', 't1'), ctx('t2'), response('r2', 't2')]), { pricing });
  assert.equal(totals(result).estimatedUsd, null);
  assert.equal(totals(result).unpricedTokens, 240);
  assert.equal(result.coverage.unknownModelTokens, 120);
  assert.equal(result.ranges.all.models.find(row => row.name === 'Unknown').totalTokens, 120);
});

test('MCP records use namespace or legacy names, deduplicate calls and ignore arguments and outputs', async () => {
  const call = (call_id, name, namespace) => event('response_item', { type: 'function_call', call_id, name, namespace, arguments: '{"name":"mcp__hidden__tool"}' });
  const result = await scan(await fixture([call('c1', 'search', 'mcp__source'), call('c1', 'mcp__source__search'), event('response_item', { type: 'function_call_output', call_id: 'c1', output: 'private' }), call('c2', 'mcp__other__fetch'), call('c3', 'exec', 'functions'), event('response_item', { type: 'message', content: 'mcp__hidden__tool skill.md' })]));
  assert.equal(totals(result).mcpCalls, 2);
  assert.deepEqual(result.ranges.all.mcp, [{ name: 'mcp__other__fetch', calls: 1 }, { name: 'mcp__source__search', calls: 1 }]);
  assert.equal(totals(result).skillCalls, null);
});

test('cross-file replay deduplicates responses and calls and reports conflicting counters', async () => {
  const rows = [ctx('t1'), response('r1', 't1'), event('response_item', { type: 'function_call', name: 'mcp__source__search', call_id: 'c1' })];
  const dir = await fixture(rows);
  await writeFile(path.join(dir, 'copy.jsonl'), [...rows, response('r1', 't1', usage(999))].map(JSON.stringify).join('\n') + '\n');
  const result = await scan(dir);
  assert.equal(totals(result).responses, 1);
  assert.equal(totals(result).totalTokens, 120);
  assert.equal(totals(result).mcpCalls, 1);
  assert.ok(result.coverage.conflicts >= 1);
  assert.equal(result.coverage.partial, true);
});

test('calendar periods use configured timezone and exclude future records', async () => {
  const rows = [ctx('t1'), response('today', 't1', usage(), '2026-11-04T16:01:00Z'), response('week', 't1', usage(), '2026-10-30T16:01:00Z'), response('month', 't1', usage(), '2026-10-06T16:01:00Z'), response('older', 't1', usage(), '2026-10-05T16:01:00Z'), response('future', 't1', usage(), '2026-11-06T10:00:00Z')];
  const result = await scan(await fixture(rows), { timeZone: 'Asia/Shanghai' });
  assert.equal(result.ranges.day.start, '2026-11-05');
  assert.equal(result.ranges.day.totals.responses, 1);
  assert.equal(result.ranges.week.totals.responses, 2);
  assert.equal(result.ranges.month.totals.responses, 3);
  assert.equal(totals(result).responses, 4);
});

test('malformed, oversized and unterminated lines are excluded with honest coverage', async () => {
  const dir = await fixture([ctx('t1'), 'not json', 'x'.repeat(1048577), response('r1', 't1')]);
  await appendFile(path.join(dir, 'session.jsonl'), JSON.stringify(response('partial', 't1')));
  const result = await scan(dir);
  assert.equal(totals(result).responses, 1);
  assert.equal(result.coverage.partial, true);
  assert.equal(result.coverage.malformedLines, 1);
  assert.equal(result.coverage.oversizedLines, 1);
  assert.equal(result.coverage.partialLines, 1);
});

test('strict byte and file budgets never follow child symlinks', async () => {
  const dir = await fixture([ctx('t1'), response('r1', 't1')]);
  const outside = await fixture([ctx('t2'), response('r2', 't2')]);
  await symlink(path.join(outside, 'session.jsonl'), path.join(dir, 'linked.jsonl'));
  await symlink(outside, path.join(dir, 'linked-dir'));
  const regular = await scan(dir);
  assert.equal(totals(regular).responses, 1);
  const limited = await scan(dir, { maxBytes: 50, maxFileBytes: 40 });
  assert.ok(limited.coverage.bytesRead <= 40);
  assert.equal(limited.coverage.partial, true);
  await writeFile(path.join(dir, 'second.jsonl'), JSON.stringify(response('r3', 't3')) + '\n');
  const fileLimited = await scan(dir, { maxFiles: 1 });
  assert.equal(fileLimited.coverage.filesScanned, 1);
  assert.equal(fileLimited.coverage.partial, true);
});

test('missing roots are unavailable and invalid roots have generic errors', async () => {
  const dir = await fixture([]);
  const result = await scan(path.join(dir, 'missing'));
  assert.equal(result.status, 'error');
  assert.equal(result.ranges, null);
  assert.equal(result.coverage.missingDirectory, true);
  assert.equal(result.coverage.partial, true);
  const invalid = await scan(path.join(dir, 'session.jsonl'));
  assert.equal(invalid.status, 'error');
  assert.ok(!invalid.error.includes(dir));
});

test('malicious names and prototype keys cannot corrupt aggregates or expose paths', async () => {
  const dir = await fixture([ctx('t1', '__proto__'), response('r1', 't1'), ctx('t2', '/private/location'), response('r2', 't2'), event('response_item', { type: 'function_call', name: 'mcp__source__<script>', call_id: 'c1' })]);
  const result = await scan(dir);
  assert.equal(totals(result).totalTokens, 240);
  assert.ok(!JSON.stringify(result).includes('/private/location'));
  assert.ok(!JSON.stringify(result).includes('<script>'));
  assert.ok(result.ranges.all.models.some(row => row.name === '__proto__'));
});

test('all daily series caps 90 dates and ranking caps 20 rows', async () => {
  const rows = [];
  for (let i = 0; i < 100; i++) {
    rows.push(ctx(`t${i}`, `model-${i}`), response(`r${i}`, `t${i}`, usage(), new Date(NOW - i * 86400000).toISOString()));
  }
  const result = await scan(await fixture(rows));
  assert.equal(totals(result).responses, 100);
  assert.equal(result.ranges.all.daily.length, 90);
  assert.equal(result.ranges.all.models.length, 20);
  assert.equal(result.coverage.dailyTruncated, true);
  assert.equal(result.coverage.breakdownTruncated, true);
});

test('refresh coalesces and throttles, then reuses safe projections for unchanged files', async () => {
  const dir = await fixture([ctx('t1'), response('r1', 't1')]);
  let now = NOW;
  const service = new UsageInsights({ ...options, sessionsDir: dir, now: () => now, minRefreshMs: 100 });
  assert.equal(service.payload().status, 'idle');
  const first = service.refresh();
  assert.equal(service.payload().status, 'loading');
  const second = service.refresh();
  assert.strictEqual(first, second);
  const ready = await first;
  assert.equal(ready.status, 'ready');
  assert.ok(ready.coverage.bytesRead > 0);
  assert.strictEqual(await service.refresh(), ready);
  now += 101;
  const cached = await service.refresh();
  assert.equal(cached.coverage.bytesRead, 0);
  assert.equal(cached.coverage.cacheHits, 1);
  assert.equal(totals(cached).totalTokens, 120);
  await appendFile(path.join(dir, 'session.jsonl'), JSON.stringify(response('r2', 't1')) + '\n');
  now += 101;
  const changed = await service.refresh();
  assert.equal(totals(changed).totalTokens, 240);
  service.stop();
});

test('stop prevents asynchronous state changes and disabled mode never scans', async () => {
  const dir = await fixture([ctx('t1'), response('r1', 't1')]);
  const service = new UsageInsights({ ...options, sessionsDir: dir });
  let updates = 0;
  service.on('change', () => updates++);
  const pending = service.refresh();
  service.stop();
  const stoppedState = service.payload();
  const count = updates;
  await pending;
  assert.strictEqual(service.payload(), stoppedState);
  assert.equal(updates, count);
  const disabled = new UsageInsights({ sessionsDir: dir, enabled: false });
  assert.equal((await disabled.refresh()).status, 'disabled');
});

test('turn identity is scoped to the thread when suppressing legacy records', async () => {
  const dir = await fixture([event('session_meta', { id: 'thread-a' }), event('turn_context', { turn_id: 'shared-turn', model: 'model-a' }), event('token_usage_record', { thread_id: 'thread-a', turn_id: 'shared-turn', response_id: 'r1', usage: usage() })]);
  const other = [event('session_meta', { id: 'thread-b' }), event('turn_context', { turn_id: 'shared-turn', model: 'model-b' }), legacy('shared-turn', usage(1000, 200), null), legacy('shared-turn', usage(1050, 210), null, '2026-11-05T10:00:01Z')];
  await writeFile(path.join(dir, 'other.jsonl'), other.map(JSON.stringify).join('\n') + '\n');
  const result = await scan(dir);
  assert.equal(totals(result).totalTokens, 180);
  assert.deepEqual(result.ranges.all.models.map(row => [row.name, row.totalTokens]), [['model-a', 120], ['model-b', 60]]);
});

test('older sequential legacy contexts without turn IDs can attribute safe positive deltas', async () => {
  const result = await scan(await fixture([event('turn_context', { model: 'model-a' }), legacy(null, usage(1000, 200), null), legacy(null, usage(1050, 210), null, '2026-11-05T10:00:01Z'), event('turn_context', { model: 'model-b' }, '2026-11-05T10:00:02Z'), legacy(null, usage(1075, 215), null, '2026-11-05T10:00:03Z')]));
  assert.equal(totals(result).totalTokens, 90);
  assert.deepEqual(result.ranges.all.models.map(row => [row.name, row.totalTokens]), [['model-a', 60], ['model-b', 30]]);
});

test('tail scans skip inherited first lines, keep latest complete responses, and report partial coverage', async () => {
  const rows = [ctx('t1'), response('old', 't1'), 'x'.repeat(5000), ctx('t2', 'model-b'), response('new', 't2')];
  const result = await scan(await fixture(rows), { maxFileBytes: 1000 });
  assert.equal(totals(result).responses, 1);
  assert.equal(result.ranges.all.models[0].name, 'model-b');
  assert.equal(result.coverage.partial, true);
  assert.ok(result.coverage.bytesRead <= 1000);
});

test('unsafe token vectors are excluded instead of coerced or double counted', async () => {
  const result = await scan(await fixture([ctx('t1'), response('negative', 't1', usage(-1)), response('subset', 't1', usage(10, 5, { cached_input_tokens: 11 })), response('unsafe', 't1', usage(Number.MAX_SAFE_INTEGER, 1)), response('valid', 't1')]));
  assert.equal(totals(result).responses, 1);
  assert.equal(result.coverage.invalidUsage, 3);
  assert.equal(result.coverage.partial, true);
});

test('invalid timezone uses a generic error and stopped scans do not repopulate the cache', async () => {
  const dir = await fixture([ctx('t1'), response('r1', 't1')]);
  assert.equal((await scan(dir, { timeZone: 'Not/AZone' })).status, 'error');
  const service = new UsageInsights({ ...options, sessionsDir: dir });
  const pending = service.refresh();
  service.stop();
  await pending;
  assert.equal(service.cache.size, 0);
});

test('modern thread metadata joins unscoped context and legacy records in the same sampled file', async () => {
  const rows = [ctx('t1'), legacy('t1', usage(1000, 200), null), event('token_usage_record', { thread_id: 'thread-a', turn_id: 't1', response_id: 'r1', usage: usage() }), legacy('t1', usage(1100, 220), null, '2026-11-05T10:00:01Z')];
  const result = await scan(await fixture(rows));
  assert.equal(totals(result).totalTokens, 120);
  assert.equal(result.ranges.all.models[0].name, 'model-a');
});

test('a known thread never borrows another known thread model for a matching turn ID', async () => {
  const rows = [event('turn_context', { thread_id: 'thread-a', turn_id: 'same', model: 'model-a' }), event('token_usage_record', { thread_id: 'thread-b', turn_id: 'same', response_id: 'r1', usage: usage() })];
  const result = await scan(await fixture(rows));
  assert.equal(result.ranges.all.models[0].name, 'Unknown');
  assert.equal(result.coverage.unknownModelTokens, 120);
});

test('projection and dedup memory have a strict record cap with explicit partial coverage', async () => {
  const result = await scan(await fixture([ctx('t1'), response('r1', 't1'), response('r2', 't1')]), { maxRecords: 2 });
  assert.equal(totals(result).responses, 1);
  assert.equal(result.coverage.recordLimitReached, true);
  assert.equal(result.coverage.partial, true);
});

test('legacy checkpoints spanning modern responses never count the modern increment twice', async () => {
  const rows = [event('session_meta', { id: 'thread-a' }), ctx('old'), legacy('old', usage(1000, 0), null), ctx('modern', 'model-b'), response('modern-response', 'modern', usage(100, 0), '2026-11-05T10:00:01Z'), ctx('later', 'model-c'), legacy('later', usage(1150, 0), usage(50, 0), '2026-11-05T10:00:02Z')];
  const result = await scan(await fixture(rows));
  assert.equal(totals(result).totalTokens, 150);
  assert.deepEqual(result.ranges.all.models.map(row => [row.name, row.totalTokens]), [['model-b', 100], ['model-c', 50]]);
});

test('modern overlap reconciliation cannot carry an old increment across a reset boundary', async () => {
  const rows = [event('session_meta', { id: 'thread-a' }), ctx('old'), legacy('old', usage(1000, 0), null), ctx('modern'), response('r1', 'modern', usage(100, 0), '2026-11-05T10:00:01Z'), ctx('reset'), legacy('reset', usage(10, 0), null, '2026-11-05T10:00:02Z'), legacy('reset', usage(30, 0), usage(20, 0), '2026-11-05T10:00:03Z')];
  const result = await scan(await fixture(rows));
  assert.equal(totals(result).totalTokens, 120);
  assert.equal(result.coverage.resetCounters, 1);
});

test('incomplete core vectors are rejected and unknown subdivisions are never priced as known zero', async () => {
  const price = { 'model-a': { inputPerMillion: 2, cachedInputPerMillion: 1, outputPerMillion: 4 } };
  const rows = [ctx('t1'), response('no-output', 't1', { input_tokens: 100, total_tokens: 120 }), response('no-input', 't1', { output_tokens: 20 }), response('no-subsets', 't1', { input_tokens: 100, output_tokens: 20 })];
  const result = await scan(await fixture(rows), { pricing: price });
  assert.equal(totals(result).responses, 1);
  assert.equal(totals(result).totalTokens, 120);
  assert.equal(totals(result).estimatedUsd, null);
  assert.equal(totals(result).pricedTokens, 0);
  assert.equal(totals(result).unpricedTokens, 120);
  assert.equal(totals(result).cachedInputTokens, null);
  assert.equal(totals(result).reasoningOutputTokens, null);
  assert.equal(result.coverage.invalidUsage, 2);
  assert.equal(result.coverage.unknownSubdivisionTokens, 120);
  assert.equal(result.coverage.partial, true);
});

test('the newer cache-write field remains optional for older complete vectors', async () => {
  const old = { input_tokens: 100, cached_input_tokens: 20, output_tokens: 10, reasoning_output_tokens: 5 };
  const result = await scan(await fixture([ctx('t1'), response('r1', 't1', old)]), { pricing: { 'model-a': { inputPerMillion: 2, cachedInputPerMillion: 1, outputPerMillion: 4 } } });
  assert.equal(totals(result).pricedTokens, 110);
  assert.equal(totals(result).cacheWriteInputTokens, 0);
});

test('calendar charts fill zero days and all retains only the most recent 90 calendar dates', async () => {
  const result = await scan(await fixture([ctx('t1'), response('r1', 't1'), response('older', 't1', usage(), '2026-01-01T10:00:00Z')]));
  assert.equal(result.ranges.day.daily.length, 1);
  assert.equal(result.ranges.week.daily.length, 7);
  assert.equal(result.ranges.month.daily.length, 30);
  assert.equal(result.ranges.week.daily[0].date, '2026-10-30');
  assert.equal(result.ranges.week.daily[0].totalTokens, 0);
  assert.equal(result.ranges.all.daily.length, 90);
  assert.equal(result.ranges.all.daily[0].date, '2026-08-08');
  assert.equal(result.ranges.all.daily.at(-1).date, '2026-11-05');
  assert.equal(totals(result).responses, 2);
  assert.equal(result.coverage.dailyTruncated, true);
});

test('MCP breakdown truncation is explicit even when there are no model rows', async () => {
  const rows = Array.from({ length: 21 }, (_, index) => event('response_item', { type: 'function_call', call_id: `call-${index}`, name: `mcp__source__tool${index}` }));
  const result = await scan(await fixture(rows));
  assert.equal(result.ranges.all.mcp.length, 20);
  assert.equal(result.coverage.breakdownTruncated, true);
  assert.equal(totals(result).mcpCalls, 21);
});

test('a repeated stale cumulative snapshot does not erase modern overlap before the next checkpoint', async () => {
  const rows = [event('session_meta', { id: 'thread-a' }), ctx('baseline'), legacy('baseline', usage(1000, 0), null), ctx('modern'), response('r1', 'modern', usage(100, 0), '2026-11-05T10:00:01Z'), response('r1', 'modern', usage(100, 0), '2026-11-05T10:00:01Z'), legacy('modern', usage(1000, 0), usage(100, 0), '2026-11-05T10:00:02Z'), ctx('later', 'model-b'), legacy('later', usage(1150, 0), usage(50, 0), '2026-11-05T10:00:03Z')];
  const result = await scan(await fixture(rows));
  assert.equal(totals(result).totalTokens, 150);
  assert.equal(totals(result).responses, 2);
});

test('each absent cache or reasoning subdivision remains unknown independently', async () => {
  const result = await scan(await fixture([ctx('t1'), response('missing-cache', 't1', { input_tokens: 100, output_tokens: 20, reasoning_output_tokens: 0 }), response('missing-reasoning', 't1', { input_tokens: 100, cached_input_tokens: 0, output_tokens: 20 })]), { pricing: { 'model-a': { inputPerMillion: 2, cachedInputPerMillion: 1, outputPerMillion: 4 } } });
  assert.equal(totals(result).totalTokens, 240);
  assert.equal(totals(result).estimatedUsd, null);
  assert.equal(totals(result).pricedTokens, 0);
  assert.equal(result.ranges.all.models[0].cachedInputTokens, null);
  assert.equal(result.ranges.all.models[0].reasoningOutputTokens, null);
  assert.equal(result.coverage.unknownSubdivisionTokens, 240);
});

test('a readable empty source is distinct from an unavailable source and has zero-filled recent charts', async () => {
  const result = await scan(await fixture([]));
  assert.equal(result.status, 'ready');
  assert.equal(result.coverage.partial, false);
  assert.equal(result.coverage.missingDirectory, false);
  assert.equal(result.ranges.week.daily.length, 7);
  assert.ok(result.ranges.week.daily.every(row => row.totalTokens === 0));
});


test('a stale core checkpoint enriched with cache knowledge preserves pending modern overlap', async () => {
  const baseline = { input_tokens: 1000, output_tokens: 0, reasoning_output_tokens: 0 };
  const rows = [event('session_meta', { id: 'thread-a' }), ctx('baseline'), legacy('baseline', baseline, null), ctx('modern', 'model-b'), response('r1', 'modern', usage(100, 0), '2026-11-05T10:00:01Z'), legacy('modern', usage(1000, 0), null, '2026-11-05T10:00:02Z'), ctx('later', 'model-c'), legacy('later', usage(1150, 0), usage(50, 0), '2026-11-05T10:00:03Z')];
  const result = await scan(await fixture(rows));
  assert.equal(totals(result).totalTokens, 150);
  assert.deepEqual(result.ranges.all.models.map(row => [row.name, row.totalTokens]), [['model-b', 100], ['model-c', 50]]);
  assert.equal(result.coverage.resetCounters, 0);
});

for (const [label, baseline, stale] of [
  ['cache knowledge arrives', { input_tokens: 1000, output_tokens: 200, reasoning_output_tokens: 0 }, usage(1000, 200)],
  ['cache knowledge disappears', usage(1000, 200), { input_tokens: 1000, output_tokens: 200, reasoning_output_tokens: 0 }],
  ['cache subdivision increases', usage(1000, 200, { cached_input_tokens: 10 }), usage(1000, 200, { cached_input_tokens: 20 })],
  ['cache subdivision decreases', usage(1000, 200, { cached_input_tokens: 20 }), usage(1000, 200, { cached_input_tokens: 10 })],
  ['reasoning knowledge arrives', { input_tokens: 1000, output_tokens: 200, cached_input_tokens: 0 }, usage(1000, 200)],
  ['reasoning knowledge disappears', usage(1000, 200), { input_tokens: 1000, output_tokens: 200, cached_input_tokens: 0 }],
]) {
  test(`unchanged core counters keep modern overlap when ${label}`, async () => {
    const later = usage(1150, 230, { cached_input_tokens: 30 });
    const rows = [event('session_meta', { id: 'thread-a' }), ctx('baseline'), legacy('baseline', baseline, null), ctx('modern'), response('r1', 'modern', usage(100, 20), '2026-11-05T10:00:01Z'), legacy('modern', stale, null, '2026-11-05T10:00:02Z'), ctx('later', 'model-b'), legacy('later', later, null, '2026-11-05T10:00:03Z')];
    const result = await scan(await fixture(rows));
    assert.equal(totals(result).totalTokens, 180);
    assert.equal(totals(result).responses, 2);
    assert.equal(result.coverage.resetCounters, 0);
    assert.equal(result.coverage.partial, true);
  });
}

test('a genuine core reset still clears overlap after a metadata-only stale checkpoint', async () => {
  const baseline = { input_tokens: 1000, output_tokens: 0, reasoning_output_tokens: 0 };
  const rows = [event('session_meta', { id: 'thread-a' }), ctx('baseline'), legacy('baseline', baseline, null), ctx('modern'), response('r1', 'modern', usage(100, 0), '2026-11-05T10:00:01Z'), legacy('modern', usage(1000, 0), null, '2026-11-05T10:00:02Z'), ctx('reset'), legacy('reset', usage(10, 0), null, '2026-11-05T10:00:03Z'), legacy('reset', usage(30, 0), null, '2026-11-05T10:00:04Z')];
  const result = await scan(await fixture(rows));
  assert.equal(totals(result).totalTokens, 120);
  assert.equal(result.coverage.resetCounters, 1);
});

test('unassigned model totals belong to the selected date range, not scan-wide coverage', async () => {
  const dir=await fixture([response('unknown-today','unknown-turn',usage(100,20)),response('unknown-old','unknown-turn',usage(50,10),'2026-01-01T10:00:00Z'),ctx('known-turn'),response('known','known-turn',usage(10,5))]);
  const result=await scan(dir);
  assert.equal(result.ranges.day.totals.unknownModelTokens,120);
  assert.equal(result.ranges.all.totals.unknownModelTokens,180);
  assert.equal(result.ranges.day.totals.totalTokens,135);
  assert.equal(result.ranges.all.totals.totalTokens,195);
});

test('unassigned usage stays unpriced even when a rate is configured for the bucket name', async () => {
  const result=await scan(await fixture([response('unassigned','missing-context')]),{pricing:{Unknown:{inputPerMillion:1,cachedInputPerMillion:0,outputPerMillion:4}}});
  assert.equal(totals(result).unknownModelTokens,120);
  assert.equal(totals(result).estimatedUsd,null);
  assert.equal(totals(result).pricedTokens,0);
  assert.equal(totals(result).unpricedTokens,120);
});

// ---- P1-5 / P2-7 regressions (REG-05, REG-13) ----
import { utimes } from 'node:fs/promises';

// One session file per day under YYYY/MM/DD (Codex layout), each with one 120-token response
// stamped and modified on that day, plus a stray old file with a later name in the same folder.
async function dailyTree(days) {
  const root = await mkdtemp(path.join(tmpdir(), 'usage-days-'));
  for (let i = 0; i < days; i++) {
    const day = new Date(NOW - i * 86400000);
    const ymd = day.toISOString().slice(0, 10);
    const dir = path.join(root, ...ymd.split('-'));
    await mkdir(dir, { recursive: true });
    const file = path.join(dir, `rollout-${ymd}.jsonl`);
    const ts = `${ymd}T10:00:00Z`;
    await writeFile(file, [ctx(`t${i}`), response(`r${i}`, `t${i}`, usage(), ts)].map((r) => JSON.stringify({ ...r, timestamp: ts })).join('\n') + '\n');
    const at = Date.parse(ts) / 1000;
    await utimes(file, at, at);
  }
  return root;
}

test('REG-05: the file budget keeps the newest files, so "today" and "7 days" match a full scan', async () => {
  const root = await dailyTree(10);
  const full = await scan(root);
  assert.equal(full.ranges.day.totals.totalTokens, 120);
  assert.equal(full.ranges.week.totals.totalTokens, 7 * 120);
  const three = await scan(root, { maxFiles: 3 });
  assert.equal(three.ranges.day.totals.totalTokens, 120);
  assert.equal(three.coverage.fileLimitReached, true);
  assert.deepEqual(three.coverage.completeRanges, { day: true, week: false, month: false, all: false });
  const seven = await scan(root, { maxFiles: 7 });
  assert.equal(seven.ranges.week.totals.totalTokens, 7 * 120);
  assert.equal(seven.coverage.completeRanges.week, true, 'only files older than the week were dropped');
  assert.equal(full.coverage.completeRanges.all, true);
});

test('REG-13: growth of the active session file leaves every other file cached', async () => {
  const root = await dailyTree(5);
  const cache = new Map();
  const first = await scan(root, { _cache: cache });
  assert.equal(first.coverage.cacheHits, 0);
  const today = new Date(NOW).toISOString().slice(0, 10);
  const active = path.join(root, ...today.split('-'), `rollout-${today}.jsonl`);
  await appendFile(active, JSON.stringify(response('r-extra', 't0')) + '\n');
  const second = await scan(root, { _cache: cache });
  assert.equal(second.coverage.cacheHits, 4);
  assert.equal(second.ranges.day.totals.totalTokens, 240);
});
