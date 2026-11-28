// Background logging: timestamps, home-directory redaction, size-based rotation,
// "log once until recovered" helpers and stable English markers for key lines.
import fs from 'node:fs';
import os from 'node:os';
import { tildify } from './paths.js';

export const MAX_LOG_BYTES = 5 * 1024 * 1024;

// Stable, untranslated markers. Docs and support scripts grep for these; do not rename.
export const MARK = {
  started: '[sidequota] started',
  running: '[sidequota] running',
  injected: '[sidequota] injected',
  injectFailed: '[sidequota] inject-failed',
  mountMissing: '[sidequota] mount-missing',
  mountFound: '[sidequota] mount-found',
  wake: '[sidequota] wake',
  appServer: '[sidequota] app-server-connected',
  appServerDown: '[sidequota] app-server-unavailable',
  fallback: '[sidequota] fallback-sessions',
  syncFailed: '[sidequota] sync-failed',
  syncRecovered: '[sidequota] sync-recovered',
  portForeign: '[sidequota] port-foreign',
  portSwitched: '[sidequota] port-switched',
  portNonLoopback: '[sidequota] port-nonloopback',
  takeover: '[sidequota] takeover',
  waiting: '[sidequota] waiting-debugger',
  stopped: '[sidequota] stopped',
  fatal: '[sidequota] fatal',
  migrate: '[sidequota] migrate',
  updateAvailable: '[sidequota] update-available',
};

export function rotateIfNeeded(file, maxBytes = MAX_LOG_BYTES) {
  try {
    if (fs.lstatSync(file).size > maxBytes) { fs.renameSync(file, `${file}.1`); return true; }
  } catch {}
  return false;
}

const pad = (n) => String(n).padStart(2, '0');
export function timestamp(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

// Returns log(message) with .once(key, message) / .recover(key, message) helpers.
// file: append directly (with rotation); otherwise write to stdout.
export function createLogger({ file = null, maxBytes = MAX_LOG_BYTES, write = null, home = os.homedir(), now = () => new Date() } = {}) {
  let writes = 0;
  const out = write || ((line) => {
    if (!file) { process.stdout.write(line); return; }
    if (++writes % 200 === 1) rotateIfNeeded(file, maxBytes);
    try { fs.appendFileSync(file, line); } catch { process.stdout.write(line); }
  });
  const log = (message) => out(`[${timestamp(now())}] ${tildify(message, home)}\n`);
  const active = new Set();
  // Writes the message only on the first occurrence of an ongoing condition.
  log.once = (key, message) => { if (!active.has(key)) { active.add(key); log(message); } };
  // Clears the condition; writes the recovery message only if the condition had been logged.
  log.recover = (key, message) => { if (active.delete(key) && message) log(message); };
  log.isActive = (key) => active.has(key);
  return log;
}

// Adds stateful once/recover helpers to a plain log function (tests, foreground use).
export function withOnce(log = () => {}) {
  if (typeof log.once === 'function' && typeof log.recover === 'function') return log;
  const active = new Set();
  const wrapped = (m) => log(m);
  wrapped.once = (key, message) => { if (!active.has(key)) { active.add(key); log(message); } };
  wrapped.recover = (key, message) => { if (active.delete(key) && message) log(message); };
  wrapped.isActive = (key) => active.has(key);
  return wrapped;
}
