import { EventEmitter } from 'node:events';
import { AppServerClient } from './appServer.js';
import { mergeSnapshot, toDisplayWindows } from './normalize.js';
import { readLatestFromSessions, watchSessions } from './sessions.js';
import { MARK, withOnce } from './log.js';

// Error codes in the payload (the widget shows its own localized text).
export const SYNC_ERRORS = Object.freeze({ failed: 'sync_failed', unavailable: 'unavailable' });

const RECONNECT_MIN_MS = 10000;
const RECONNECT_MAX_MS = 5 * 60 * 1000;

// Automatic sync: initial read + polling (focused / background intervals) + session file
// changes + reset-time trigger + app-server pushes. Events: 'change', 'sessions'.
export class UsageSync extends EventEmitter {
  constructor({ cfg, codexBin, isFocused, log, debug = false, createClient, watch = watchSessions, readFallback = readLatestFromSessions }) {
    super();
    this.cfg = cfg;
    this.codexBin = codexBin;
    this.isFocused = isFocused || (async () => true);
    this.log = withOnce(log || (() => {}));
    this.debug = debug;
    this.createClient = createClient || ((bin) => new AppServerClient(bin, { debug }));
    this.watch = watch;
    this.readFallback = readFallback;
    this.snapshot = null;
    this.syncedAt = null;
    this.source = null;
    this.error = null;
    this.failures = 0;
    this.client = null;
    this.pollTimer = null;
    this.resetTimer = null;
    this.reconnectTimer = null;
    this.reconnectDelay = RECONNECT_MIN_MS;
    this.inflight = null;
    this.stopped = false;
  }

  payload() {
    return {
      windows: toDisplayWindows(this.snapshot),
      syncedAt: this.syncedAt,
      source: this.source,
      error: this.error ? String(this.error) : null,
    };
  }

  async start() {
    await this.#startClient();
    this.unwatch = this.watch(this.cfg.sessionsDir, () => {
      this.emit('sessions');
      this.#throttledSessionRefresh();
    });
    await this.refresh('start');
  }

  #scheduleReconnect() {
    if (this.stopped || this.reconnectTimer) return;
    const delay = this.reconnectDelay;
    this.reconnectDelay = Math.min(RECONNECT_MAX_MS, this.reconnectDelay * 2);
    this.reconnectTimer = setTimeout(() => { this.reconnectTimer = null; this.#startClient().catch(() => {}); }, delay);
    this.reconnectTimer.unref?.();
  }

  async #startClient() {
    if (!this.codexBin || this.stopped) return;
    const c = this.createClient(this.codexBin);
    c.on('rateLimits', (snap) => {
      this.lastPush = { snap, at: Date.now() };
      this.snapshot = mergeSnapshot(this.snapshot, snap);
      this.source = 'app-server';
      this.#accept('push');
    });
    c.on('exit', () => {
      if (this.client === c) this.client = null;
      if (!this.stopped) {
        this.log.once('app-server', `${MARK.appServerDown} app-server disconnected; reconnecting with backoff`);
        this.#scheduleReconnect();
      }
    });
    try {
      await c.start();
      if (this.stopped) { c.stop(); return; }
      this.client = c;
      this.reconnectDelay = RECONNECT_MIN_MS;
      this.log.recover('app-server');
      this.log(`${MARK.appServer} ${this.codexBin}`);
    } catch (e) {
      this.log.once('app-server', `${MARK.appServerDown} app-server unavailable, using session logs: ${e.message}`);
      c.stop();
    }
  }

  #accept(reason, syncedAt = Date.now()) {
    this.log.recover('sync', `${MARK.syncRecovered} rate limits readable again`);
    this.syncedAt = syncedAt;
    this.error = null;
    this.failures = 0;
    if (this.debug) this.log(`rate limits updated (${reason})`);
    this.#scheduleResetCheck();
    this.emit('change', this.payload());
  }

  // Conversations write files often: at most one pull per 15 seconds.
  #throttledSessionRefresh() {
    const wait = 15000 - (Date.now() - (this.lastRefreshAt || 0));
    if (wait <= 0) return this.refresh('sessions');
    if (!this.sessionTimer) {
      this.sessionTimer = setTimeout(() => { this.sessionTimer = null; this.refresh('sessions'); }, wait);
    }
  }

  // Only one pull at a time.
  refresh(reason) {
    if (this.inflight) return this.inflight;
    this.inflight = this.#doRefresh(reason).finally(() => {
      this.inflight = null;
      this.#schedulePoll();
    });
    return this.inflight;
  }

  async #doRefresh(reason) {
    this.lastRefreshAt = Date.now();
    if (this.client) {
      try {
        const startedAt = Date.now();
        let snap = mergeSnapshot(null, await this.client.readRateLimits());
        // Pushes received during the read are applied on top of the full snapshot.
        if (this.lastPush && this.lastPush.at >= startedAt) snap = mergeSnapshot(snap, this.lastPush.snap);
        this.snapshot = snap;
        this.source = 'app-server';
        this.#accept(reason);
        return;
      } catch (e) {
        this.log.once('sync', `${MARK.syncFailed} reading rate limits failed: ${e.message}`);
        // A timeout usually means app-server is stuck (e.g. after sleep): restart it.
        // Drop the reference immediately so nothing writes to a closing pipe.
        if (e.code === 'ETIMEDOUT' && this.client) {
          const c = this.client;
          this.client = null;
          c.stop();
        }
      }
    }
    const appServerFailed = !!this.codexBin;
    const fallback = this.readFallback(this.cfg.sessionsDir);
    // Compare the same rounded value that is stored, so an unchanged file is never "newer".
    const fallbackAt = fallback ? Math.round(fallback.mtime) : null;
    // Only adopt session data that is newer than what we have: one network failure must
    // not replace fresher app-server data with an old log record.
    if (fallback && (!this.syncedAt || fallbackAt > this.syncedAt)) {
      this.snapshot = fallback.snapshot;
      this.source = 'sessions';
      if (!this.loggedFallback) { this.loggedFallback = true; this.log(`${MARK.fallback} using session logs`); }
      this.#accept(`${reason}, sessions`, fallbackAt);
      if (appServerFailed) this.failures = 1; // app-server should still be retried soon
      return;
    }
    // Session-only mode with unchanged data is not a failure.
    if (fallback && !appServerFailed && this.source === 'sessions') return;
    this.failures++;
    // Keep existing data and only flag the failure; the widget shows "sync failed, retrying".
    this.error = this.snapshot ? SYNC_ERRORS.failed : SYNC_ERRORS.unavailable;
    this.emit('change', this.payload());
  }

  async #schedulePoll() {
    clearTimeout(this.pollTimer);
    if (this.stopped) return;
    let sec;
    if (this.failures > 0) sec = Math.min(300, 30 * 2 ** (this.failures - 1));
    else {
      let focused = false;
      try {
        focused = await Promise.race([Promise.resolve(this.isFocused()), new Promise((r) => setTimeout(() => r(false), 3000).unref?.())]);
      } catch {}
      sec = focused ? this.cfg.pollFocusedSec : this.cfg.pollBackgroundSec;
    }
    if (this.stopped) return;
    clearTimeout(this.pollTimer);
    this.pollTimer = setTimeout(() => this.refresh('poll'), sec * 1000);
  }

  // Pull 3 seconds after the nearest reset; if the server still reports an expired time, retry in 30 s.
  #scheduleResetCheck() {
    clearTimeout(this.resetTimer);
    const nowSec = Date.now() / 1000;
    const ts = toDisplayWindows(this.snapshot).map((w) => w.resetsAt).filter(Boolean);
    if (!ts.length) return;
    const expired = ts.some((t) => t <= nowSec);
    const next = Math.min(...ts.filter((t) => t > nowSec), Infinity);
    const delayMs = expired ? 30000 : (next - nowSec + 3) * 1000;
    if (Number.isFinite(delayMs)) this.resetTimer = setTimeout(() => this.refresh('reset'), Math.min(delayMs, 2 ** 31 - 1));
  }

  stop() {
    this.stopped = true;
    clearTimeout(this.pollTimer);
    clearTimeout(this.resetTimer);
    clearTimeout(this.sessionTimer);
    clearTimeout(this.reconnectTimer);
    if (this.unwatch) this.unwatch();
    if (this.client) { const c = this.client; this.client = null; c.stop(); }
  }
}
