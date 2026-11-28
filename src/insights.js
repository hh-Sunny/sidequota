import { EventEmitter } from 'node:events';
import { readdir, lstat, open } from 'node:fs/promises';
import { constants } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { setImmediate as yieldToEventLoop } from 'node:timers/promises';

const MAX_LINE = 1024 * 1024;
const COUNTERS = ['inputTokens', 'cachedInputTokens', 'cacheWriteInputTokens', 'outputTokens', 'reasoningOutputTokens'];
const FIELDS = ['input_tokens', 'cached_input_tokens', 'cache_write_input_tokens', 'output_tokens', 'reasoning_output_tokens'];
const hash = value => createHash('sha256').update(String(value)).digest('hex');
const identifier = value => typeof value === 'string' && value.length > 0 && value.length <= 1024 ? hash(value) : null;
const safeName = value => typeof value === 'string' && /^[a-zA-Z0-9_.:-]{1,128}$/.test(value) ? value : null;
const count = (value, fallback) => Number.isSafeInteger(value) && value >= 0 ? value : fallback;
const instant = value => typeof value === 'string' && Number.isFinite(Date.parse(value)) ? Date.parse(value) : null;
const same = (a, b) => COUNTERS.every(key => a[key] === b[key]);
const total = usage => usage.inputTokens + usage.outputTokens;
const emptyCounters = () => Object.fromEntries(COUNTERS.map(key => [key, 0]));
function checkActive(config) { if (config.signal?.aborted) throw new Error('cancelled'); }

function vector(value) {
  if (!value || typeof value !== 'object' || !Object.hasOwn(value, 'input_tokens') || !Object.hasOwn(value, 'output_tokens')) return null;
  const result = {};
  for (let index = 0; index < FIELDS.length; index++) {
    const raw = value[FIELDS[index]];
    if (raw !== undefined && (!Number.isSafeInteger(raw) || raw < 0)) return null;
    if (raw === undefined && (index === 0 || index === 3)) return null;
    // Cache-write was added after older durable schemas. Its absence explicitly
    // means that schema did not report cache writes; other absent subsets remain unknown.
    result[COUNTERS[index]] = raw === undefined ? index === 2 ? 0 : null : raw;
  }
  if (!Number.isSafeInteger(total(result)) || result.cachedInputTokens + result.cacheWriteInputTokens > result.inputTokens || result.reasoningOutputTokens > result.outputTokens) return null;
  return result;
}

function coverage() {
  return {
    filesFound: 0, filesScanned: 0, bytesRead: 0, partial: false, malformedLines: 0,
    partialLines: 0, oversizedLines: 0, invalidUsage: 0, invalidTimestamps: 0,
    unknownModelTokens: 0, legacyFallback: false, resetCounters: 0, unassignedTokens: 0,
    conflicts: 0, cacheHits: 0, missingDirectory: false, dailyTruncated: false,
    skillTelemetryAvailable: false, mcpVisibilityLimited: true, identityLimited: false,
    unknownSubdivisionTokens: 0, breakdownTruncated: false, incompleteBefore: null, completeRanges: null,
    limitations: [
      'Local indexed records only; archived, deleted, remote and unread history is excluded.',
      'Usage is best-effort observed response usage; model attribution uses configured turn context.',
      'Only direct observable MCP call attempts are counted; nested wrapper calls may be missing.',
      'Skill invocation telemetry is unavailable.',
      'USD is a configured API-equivalent estimate, not actual charges or subscription quota.'
    ]
  };
}

function configuration(options) {
  const timeZone = options.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone;
  // Invalid zones are rejected with the same generic error as an unreadable source.
  const formatter = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
  return {
    ...options, timeZone, formatter,
    now: typeof options.now === 'function' ? options.now : () => Date.now(),
    maxFiles: count(options.maxFiles, 500), maxBytes: count(options.maxBytes, 67108864),
    maxFileBytes: count(options.maxFileBytes, 4194304),
    maxRecords: Math.min(count(options.maxRecords, 100000), 100000), pricing: options.pricing || {}
  };
}

const shell = (status, timeZone, error = null) => ({ status, scannedAt: null, timeZone, ranges: null, coverage: null, error });

async function discover(config, report) {
  if (typeof config.sessionsDir !== 'string' || !config.sessionsDir) throw new Error('source');
  let root;
  try { root = await lstat(config.sessionsDir); }
  catch (error) {
    if (error.code === 'ENOENT') { report.missingDirectory = true; return []; }
    throw error;
  }
  if (!root.isDirectory() || root.isSymbolicLink()) throw new Error('source');
  const files = [];
  let entries = 0;
  let stopped = false;
  const entryLimit = Math.max(1000, config.maxFiles * 20);
  async function walk(directory, depth) {
    checkActive(config);
    if (stopped) return;
    let listing;
    try { listing = await readdir(directory, { withFileTypes: true }); }
    catch { report.partial = true; report.unreadableFiles = (report.unreadableFiles || 0) + 1; return; }
    // Newest first: Codex stores sessions as YYYY/MM/DD, so descending names reach the most
    // recent days first and any truncation drops the oldest history (directory order is arbitrary on APFS).
    listing.sort((a, b) => (a.name < b.name ? 1 : a.name > b.name ? -1 : 0));
    for (const entry of listing) {
      checkActive(config);
      if (++entries > entryLimit) { report.partial = true; report.entryLimitReached = true; stopped = true; break; }
      const full = path.join(directory, entry.name);
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        if (depth < 5) await walk(full, depth + 1);
        else { report.partial = true; report.depthLimited = true; }
      } else if (entry.isFile() && entry.name.endsWith('.jsonl')) {
        report.filesFound++;
        try {
          const stat = await lstat(full);
          if (stat.isFile() && !stat.isSymbolicLink()) files.push({ full, size: stat.size, mtime: stat.mtimeMs, ino: stat.ino });
        } catch { report.partial = true; }
      }
      if (stopped) break;
    }
  }
  await walk(config.sessionsDir, 0);
  // Newest first; equal times prefer the later YYYY/MM/DD path.
  files.sort((a, b) => b.mtime - a.mtime || b.full.localeCompare(a.full));
  if (stopped) {
    report.filesFoundIsLowerBound = true;
    // Unvisited entries sort before everything seen; treat history older than the oldest seen file as incomplete.
    if (files.length) markIncomplete(report, files[files.length - 1].mtime);
  }
  // The file budget keeps the NEWEST files (P1-5); everything dropped is older than what is kept.
  if (files.length > config.maxFiles) {
    report.partial = true;
    report.fileLimitReached = true;
    markIncomplete(report, files[config.maxFiles].mtime);
    files.length = config.maxFiles;
  }
  return files;
}

// Records the newest modification time among files that were not (fully) read. A calendar range
// starting after that day is complete; earlier ranges may be missing records.
function markIncomplete(report, mtime) {
  report.incompleteBefore = report.incompleteBefore === null ? mtime : Math.max(report.incompleteBefore, mtime);
}

// Only this allowlisted projection survives a chunk. No transcript fields are retained.
function project(record, state, rows, quality) {
  if (!record || typeof record !== 'object') return;
  const payload = record.payload;
  if (!payload || typeof payload !== 'object') return;
  const ts = instant(record.timestamp);
  if (record.type === 'session_meta') {
    const thread = identifier(payload.id);
    if (thread) { state.thread = thread; state.threadKnown = true; }
    if (payload.forked_from_id || payload.parent_thread_id) quality.partial = true;
    return;
  }
  if (rows.length >= quality.maxRecords) { quality.partial = true; quality.recordLimitReached = true; return; }
  if (record.type === 'turn_context') {
    const turn = identifier(payload.turn_id);
    if (turn) state.turn = turn;
    const model = safeName(payload.model);
    state.model = model;
    rows.push({ kind: 'context', turn, stream: state.stream, thread: identifier(payload.thread_id) || state.thread, threadKnown: Boolean(identifier(payload.thread_id) || state.threadKnown), model });
    return;
  }
  const base = { ts, turn: identifier(payload.turn_id) || state.turn, stream: state.stream, thread: identifier(payload.thread_id) || state.thread, threadKnown: Boolean(identifier(payload.thread_id) || state.threadKnown) };
  if (record.type === 'token_usage_record') {
    const usage = vector(payload.usage);
    if (!usage) { quality.invalidUsage++; quality.partial = true; return; }
    rows.push({ ...base, kind: 'response', id: identifier(payload.response_id), usage });
  } else if (record.type === 'event_msg' && payload.type === 'token_count' && payload.info) {
    const cumulative = vector(payload.info.total_token_usage);
    const last = vector(payload.info.last_token_usage);
    if (!cumulative && !last) { quality.invalidUsage++; quality.partial = true; return; }
    rows.push({ ...base, kind: 'legacy', cumulative, last, model: state.model });
  } else if (record.type === 'response_item' && ['function_call', 'custom_tool_call'].includes(payload.type)) {
    const name = safeName(payload.name);
    const namespace = safeName(payload.namespace);
    let tool = null;
    if (name?.startsWith('mcp__') && /^mcp__[a-zA-Z0-9_.:-]+__[a-zA-Z0-9_.:-]+$/.test(name)) tool = name;
    else if (name && namespace?.startsWith('mcp')) tool = `${namespace}__${name}`;
    if (tool) rows.push({ ...base, kind: 'mcp', id: identifier(payload.call_id), name: tool });
  }
}

async function readProjection(file, length, config) {
  const rows = [];
  const quality = { malformedLines: 0, partialLines: 0, oversizedLines: 0, invalidUsage: 0, partial: length < file.size, maxRecords: config.maxRecords };
  const stream = hash(file.full);
  const state = { stream, thread: stream, threadKnown: false, turn: null, model: null };
  const start = Math.max(0, file.size - length);
  let discard = start > 0;
  if (discard) quality.partialLines++;
  let buffered = Buffer.alloc(0);
  let oversize = false;
  let bytes = 0;
  const handle = await open(file.full, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size !== file.size || stat.ino !== file.ino) throw new Error('changed');
    if (length === 0) return { rows, quality, bytes };
    const stream = handle.createReadStream({ start, end: start + length - 1, highWaterMark: 65536, autoClose: false, signal: config.signal });
    for await (const chunk of stream) {
      checkActive(config);
      bytes += chunk.length;
      let offset = 0;
      while (offset < chunk.length) {
        const newline = chunk.indexOf(10, offset);
        const end = newline < 0 ? chunk.length : newline;
        const piece = chunk.subarray(offset, end);
        if (!discard && !oversize) {
          if (buffered.length + piece.length > MAX_LINE) {
            oversize = true; buffered = Buffer.alloc(0); quality.oversizedLines++; quality.partial = true;
          } else buffered = buffered.length ? Buffer.concat([buffered, piece]) : Buffer.from(piece);
        }
        if (newline >= 0) {
          if (!discard && !oversize && buffered.length) {
            try { project(JSON.parse(buffered.toString('utf8')), state, rows, quality); }
            catch { quality.malformedLines++; quality.partial = true; }
          }
          buffered = Buffer.alloc(0); discard = false; oversize = false;
        }
        offset = newline < 0 ? chunk.length : newline + 1;
      }
      await yieldToEventLoop();
    }
    if (buffered.length || oversize || discard) { quality.partialLines++; quality.partial = true; }
    return { rows, quality, bytes };
  } finally { await handle.close(); }
}

function mergeQuality(report, quality) {
  for (const key of ['malformedLines', 'partialLines', 'oversizedLines', 'invalidUsage']) report[key] += quality[key];
  report.partial ||= quality.partial;
  if (quality.recordLimitReached) report.recordLimitReached = true;
}

function resolveEvents(rows, report, now) {
  // A tail can omit session_meta. One explicit thread in that same file safely
  // scopes earlier contexts/snapshots; multiple explicit threads stay separate.
  const streamThreads = new Map();
  for (const row of rows) if (row.threadKnown) {
    if (!streamThreads.has(row.stream)) streamThreads.set(row.stream, row.thread);
    else if (streamThreads.get(row.stream) !== row.thread) streamThreads.set(row.stream, null);
  }
  rows = rows.map(row => !row.threadKnown && streamThreads.get(row.stream) ? { ...row, thread: streamThreads.get(row.stream) } : row);
  const contexts = new Map();
  const key = row => `${row.thread}:${row.turn}`;
  for (const row of rows) if (row.kind === 'context' && row.turn && row.model) {
    const scoped = key(row);
    if (contexts.has(scoped) && contexts.get(scoped) !== row.model) { contexts.set(scoped, null); report.conflicts++; report.partial = true; }
    else if (!contexts.has(scoped)) contexts.set(scoped, row.model);
  }
  const modelFor = row => contexts.has(key(row)) ? contexts.get(key(row)) : row.model || null;
  const valid = rows.filter(row => {
    if (row.kind === 'context') return false;
    if (row.ts === null) { report.invalidTimestamps++; report.partial = true; return false; }
    return row.ts <= now;
  });
  const newTurns = new Set(valid.filter(row => row.kind === 'response' && row.turn).map(key));
  const responseIds = new Map();
  const callIds = new Map();
  const streams = new Map();
  const pendingModern = new Map();
  const legacySeen = new Set();
  const events = [];
  for (const row of valid.sort((a, b) => a.ts - b.ts)) {
    const model = modelFor(row) || 'Unknown';
    if (row.kind === 'response') {
      if (!row.id) report.identityLimited = report.partial = true;
      const id = row.id || hash(JSON.stringify([row.thread, row.turn, row.ts, row.usage]));
      if (responseIds.has(id)) {
        if (!same(responseIds.get(id), row.usage)) { report.conflicts++; report.partial = true; }
        continue;
      }
      responseIds.set(id, row.usage);
      events.push({ ts: row.ts, model, usage: row.usage, kind: 'usage' });
      const pending = pendingModern.get(row.thread) || emptyCounters();
      pendingModern.set(row.thread, Object.fromEntries(COUNTERS.map(field => [field, pending[field] === null || row.usage[field] === null ? null : pending[field] + row.usage[field]])));
    } else if (row.kind === 'mcp') {
      if (!row.id) report.identityLimited = report.partial = true;
      const id = row.id || hash(JSON.stringify([row.thread, row.turn, row.ts, row.name]));
      if (callIds.has(id)) {
        if (callIds.get(id) !== row.name) { report.conflicts++; report.partial = true; }
        continue;
      }
      callIds.set(id, row.name);
      events.push({ ts: row.ts, name: row.name, kind: 'mcp' });
    } else if (row.kind === 'legacy') {
      const signature = hash(JSON.stringify([row.thread, row.turn, row.ts, row.cumulative, row.last]));
      if (legacySeen.has(signature)) continue;
      legacySeen.add(signature);
      const prior = streams.get(row.thread);
      const suppressed = row.turn && newTurns.has(key(row));
      if (!suppressed) report.legacyFallback = true;
      if (!row.cumulative || !prior) {
        if (row.cumulative) { streams.set(row.thread, row.cumulative); pendingModern.delete(row.thread); }
        if (!suppressed) {
          report.unassignedTokens += row.cumulative ? total(row.cumulative) : row.last ? total(row.last) : 0;
          report.partial = true;
        }
        continue;
      }
      // Only core counters establish checkpoint progress. A cached/reasoning
      // field becoming known (or being corrected) must not consume modern overlap.
      if (prior.inputTokens === row.cumulative.inputTokens && prior.outputTokens === row.cumulative.outputTokens) {
        streams.set(row.thread, row.cumulative);
        continue;
      }
      streams.set(row.thread, row.cumulative);
      const overlap = pendingModern.get(row.thread) || emptyCounters();
      pendingModern.delete(row.thread);
      if (COUNTERS.some(field => row.cumulative[field] !== null && prior[field] !== null && row.cumulative[field] < prior[field])) {
        report.resetCounters++; report.unassignedTokens += total(row.cumulative); report.partial = true; continue;
      }
      if (suppressed) continue;
      const delta = Object.fromEntries(COUNTERS.map(field => [field, row.cumulative[field] === null || prior[field] === null || overlap[field] === null ? null : row.cumulative[field] - prior[field] - overlap[field]]));
      if (COUNTERS.some(field => delta[field] !== null && delta[field] < 0)) {
        report.unassignedTokens += Math.max(0, total(row.cumulative) - total(prior)); report.partial = true; continue;
      }
      if (delta.cachedInputTokens + delta.cacheWriteInputTokens > delta.inputTokens || delta.reasoningOutputTokens > delta.outputTokens || model === 'Unknown') {
        report.unassignedTokens += total(delta); report.partial = true; continue;
      }
      if (total(delta)) events.push({ ts: row.ts, model, usage: delta, kind: 'usage' });
    }
  }
  report.unknownModelTokens = events.filter(row => row.kind === 'usage' && row.model === 'Unknown').reduce((sum, row) => sum + total(row.usage), 0);
  report.unknownSubdivisionTokens = events.filter(row => row.kind === 'usage' && COUNTERS.some(field => row.usage[field] === null)).reduce((sum, row) => sum + total(row.usage), 0);
  if (report.unknownSubdivisionTokens) report.partial = true;
  return events;
}

function price(usage, model, pricing) {
  const size = total(usage);
  if (model === 'Unknown') return { usd: null, priced: 0, unpriced: size };
  if (COUNTERS.some(field => usage[field] === null)) return { usd: null, priced: 0, unpriced: size };
  const rates = Object.hasOwn(pricing, model) ? pricing[model] : null;
  if (!rates || !['inputPerMillion', 'cachedInputPerMillion', 'outputPerMillion'].every(key => Object.hasOwn(rates, key) && Number.isFinite(rates[key]) && rates[key] >= 0)) return { usd: null, priced: 0, unpriced: size };
  const writeKnown = Object.hasOwn(rates, 'cacheWritePerMillion') && Number.isFinite(rates.cacheWritePerMillion) && rates.cacheWritePerMillion >= 0;
  const unpriced = writeKnown ? 0 : usage.cacheWriteInputTokens;
  const usd = ((usage.inputTokens - usage.cachedInputTokens - usage.cacheWriteInputTokens) * rates.inputPerMillion + usage.cachedInputTokens * rates.cachedInputPerMillion + usage.outputTokens * rates.outputPerMillion + (writeKnown ? usage.cacheWriteInputTokens * rates.cacheWritePerMillion : 0)) / 1e6;
  return Number.isFinite(usd) ? { usd, priced: size - unpriced, unpriced } : { usd: null, priced: 0, unpriced: size };
}

function dateKey(ms, formatter) {
  const parts = Object.fromEntries(formatter.formatToParts(new Date(ms)).map(part => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}
// Local calendar date per event, computed once per 15-minute UTC bucket: every time zone offset
// is a multiple of 15 minutes, so a bucket never spans a local midnight (P2-7).
function assignDates(events, formatter) {
  const memo = new Map();
  for (const event of events) {
    const bucket = Math.floor(event.ts / 900000);
    let date = memo.get(bucket);
    if (date === undefined) { date = dateKey(event.ts, formatter); memo.set(bucket, date); }
    event.date = date;
  }
}
function shiftDate(date, offset) { return new Date(Date.parse(`${date}T12:00:00Z`) + offset * 86400000).toISOString().slice(0, 10); }

function range(events, start, end, config, report, all = false) {
  const totals = { totalTokens: 0, ...emptyCounters(), responses: 0, mcpCalls: 0, skillCalls: null, unknownModelTokens: 0, estimatedUsd: null, pricedTokens: 0, unpricedTokens: 0 };
  const models = new Map();
  const tools = new Map();
  const daily = new Map();
  for (const event of events) {
    const date = event.date;
    if ((start && date < start) || date > end) continue;
    if (event.kind === 'mcp') { totals.mcpCalls++; tools.set(event.name, (tools.get(event.name) || 0) + 1); continue; }
    const { usage, model } = event;
    const cost = price(usage, model, config.pricing);
    const row = models.get(model) || { name: model, totalTokens: 0, ...emptyCounters(), responses: 0, estimatedUsd: null };
    models.set(model, row);
    totals.totalTokens += total(usage); row.totalTokens += total(usage);
    if (model === 'Unknown') totals.unknownModelTokens += total(usage);
    for (const field of COUNTERS) {
      totals[field] = totals[field] === null || usage[field] === null ? null : totals[field] + usage[field];
      row[field] = row[field] === null || usage[field] === null ? null : row[field] + usage[field];
    }
    totals.responses++; row.responses++;
    totals.pricedTokens += cost.priced; totals.unpricedTokens += cost.unpriced;
    if (cost.usd !== null && cost.priced > 0) { totals.estimatedUsd = (totals.estimatedUsd || 0) + cost.usd; row.estimatedUsd = (row.estimatedUsd || 0) + cost.usd; }
    daily.set(date, (daily.get(date) || 0) + total(usage));
  }
  let chartStart = start || end;
  if (all && chartStart < shiftDate(end, -89)) { chartStart = shiftDate(end, -89); report.dailyTruncated = true; }
  const days = [];
  for (let date = chartStart; date <= end; date = shiftDate(date, 1)) days.push({ date, totalTokens: daily.get(date) || 0 });
  if (models.size > 20 || tools.size > 20) report.breakdownTruncated = true;
  return {
    start, end, totals, daily: days,
    models: [...models.values()].sort((a, b) => b.totalTokens - a.totalTokens || a.name.localeCompare(b.name)).slice(0, 20),
    mcp: [...tools].map(([name, calls]) => ({ name, calls })).sort((a, b) => b.calls - a.calls || a.name.localeCompare(b.name)).slice(0, 20), skills: []
  };
}

/** Stream local JSONL with hard byte/file/line limits. Internal cache holds projections only. */
export async function scanUsage(options = {}) {
  let config;
  try {
    config = configuration(options);
    if (options.enabled === false) return shell('disabled', config.timeZone);
    const report = coverage();
    const now = config.now();
    const files = await discover(config, report);
    checkActive(config);
    if (report.missingDirectory) {
      report.partial = true;
      return { ...shell('error', config.timeZone, 'Local usage history is unavailable.'), coverage: report };
    }
    const rows = [];
    let allocatedBytes = 0;
    const activeCache = new Map();
    for (const file of files) {
      checkActive(config);
      if (rows.length >= config.maxRecords) { report.partial = true; report.recordLimitReached = true; markIncomplete(report, file.mtime); break; }
      const length = Math.min(file.size, config.maxFileBytes, Math.max(0, config.maxBytes - allocatedBytes));
      if (file.size > 0 && length === 0) { report.partial = true; report.byteLimitReached = true; markIncomplete(report, file.mtime); break; }
      allocatedBytes += length;
      if (length < file.size) { report.partial = true; report.byteLimitReached = true; markIncomplete(report, file.mtime); }
      const cacheKey = hash(file.full);
      // The signature depends on this file only, so growth of the active session file does not
      // invalidate the cached projections of every other file.
      const signature = `${file.size}:${file.mtime}:${file.ino}:${length}:${config.maxRecords}`;
      let projection = options._cache?.get(cacheKey);
      if (projection?.signature === signature) report.cacheHits++;
      else {
        try {
          const read = await readProjection(file, length, config);
          report.bytesRead += read.bytes;
          projection = { signature, rows: read.rows, quality: read.quality };
        } catch { report.partial = true; report.unreadableFiles = (report.unreadableFiles || 0) + 1; markIncomplete(report, file.mtime); continue; }
      }
      activeCache.set(cacheKey, projection);
      const room = config.maxRecords - rows.length;
      const take = projection.rows.length > room ? projection.rows.slice(0, room) : projection.rows;
      for (const row of take) rows.push(row);
      if (take !== projection.rows) { report.partial = true; report.recordLimitReached = true; markIncomplete(report, file.mtime); }
      mergeQuality(report, projection.quality);
      if (projection.quality.recordLimitReached) markIncomplete(report, file.mtime);
      report.filesScanned++;
    }
    checkActive(config);
    if (options._cache) { options._cache.clear(); for (const [key, value] of activeCache) options._cache.set(key, value); }
    const events = resolveEvents(rows, report, now);
    assignDates(events, config.formatter);
    const end = dateKey(now, config.formatter);
    const first = events.length ? events.reduce((minimum, row) => (row.date < minimum ? row.date : minimum), events[0].date) : null;
    const ranges = {
      day: range(events, end, end, config, report),
      week: range(events, shiftDate(end, -6), end, config, report),
      month: range(events, shiftDate(end, -29), end, config, report),
      all: range(events, first, end, config, report, true)
    };
    const cut = report.incompleteBefore === null ? null : dateKey(report.incompleteBefore, config.formatter);
    // "all" starts at the oldest record that was read, so it is complete only if nothing was dropped.
    report.completeRanges = Object.fromEntries(Object.entries(ranges).map(([name, r]) => [name, cut === null || (name !== 'all' && r.start !== null && cut < r.start)]));
    return { status: 'ready', scannedAt: now, timeZone: config.timeZone, ranges, coverage: report, error: null };
  } catch {
    return shell('error', config?.timeZone || options.timeZone || 'UTC', 'Local usage history could not be read.');
  }
}

export class UsageInsights extends EventEmitter {
  constructor(options = {}) {
    super();
    this.options = options;
    this.cache = new Map();
    this.current = shell(options.enabled === false ? 'disabled' : 'idle', options.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone);
    this.inflight = null;
    this.lastRefresh = null;
    this.stopped = false;
    this.controller = new AbortController();
  }
  payload() { return this.current; }
  refresh() {
    if (this.stopped || this.options.enabled === false) return Promise.resolve(this.current);
    if (this.inflight) return this.inflight;
    const now = (this.options.now || Date.now)();
    if (this.lastRefresh !== null && now - this.lastRefresh < count(this.options.minRefreshMs, 30000)) return Promise.resolve(this.current);
    this.lastRefresh = now;
    this.current = { ...this.current, status: 'loading', error: null };
    this.emit('change', this.current);
    this.inflight = scanUsage({ ...this.options, _cache: this.cache, signal: this.controller.signal }).then(result => {
      if (!this.stopped) { this.current = result; this.emit('change', result); }
      return this.current;
    }).finally(() => { if (!this.stopped) this.inflight = null; });
    return this.inflight;
  }
  stop() { this.stopped = true; this.controller.abort(); this.cache.clear(); }
}
