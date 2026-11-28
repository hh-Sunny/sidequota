import fs from 'node:fs';
import path from 'node:path';
import { normalizeSnapshot } from './normalize.js';

// Watches the sessions directory: fires (debounced) when the desktop app writes records.
// If the directory does not exist yet (fresh Codex install), retries until it appears.
export function watchSessions(dir, onChange, debounceMs = 2000, { retryMs = 60000, watch = (d, o, cb) => fs.watch(d, o, cb), exists = fs.existsSync } = {}) {
  let timer = null, retry = null, watcher = null, closed = false;
  const attach = () => {
    if (closed) return;
    if (!exists(dir)) { retry = setTimeout(attach, retryMs); retry.unref?.(); return; }
    try {
      watcher = watch(dir, { recursive: true }, (_evt, file) => {
        if (file && !String(file).endsWith('.jsonl')) return;
        clearTimeout(timer);
        timer = setTimeout(onChange, debounceMs);
      });
      watcher.on?.('error', () => { try { watcher.close(); } catch {} watcher = null; retry = setTimeout(attach, retryMs); retry.unref?.(); });
    } catch {
      retry = setTimeout(attach, retryMs);
      retry.unref?.();
    }
  };
  attach();
  return () => { closed = true; clearTimeout(timer); clearTimeout(retry); try { watcher?.close(); } catch {} };
}

function newestJsonl(dir, limit = 5) {
  const files = [];
  const walk = (d, depth) => {
    if (depth > 4) return;
    let entries = [];
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const full = path.join(d, e.name);
      if (e.isDirectory()) walk(full, depth + 1);
      else if (e.name.endsWith('.jsonl')) {
        try { files.push({ full, mtime: fs.statSync(full).mtimeMs }); } catch {}
      }
    }
  };
  walk(dir, 0);
  return files.sort((a, b) => b.mtime - a.mtime).slice(0, limit);
}

function findRateLimits(o) {
  if (!o || typeof o !== 'object') return null;
  if (o.rate_limits) return o.rate_limits;
  for (const v of Object.values(o)) {
    const r = findRateLimits(v);
    if (r) return r;
  }
  return null;
}

// Fallback source: reads only the tail of the newest session files and extracts the last
// rate-limit snapshot (the tail may contain conversation text; scanned in memory only).
// Returns { snapshot, mtime } or null.
export function readLatestFromSessions(dir) {
  for (const { full: file, mtime } of newestJsonl(dir)) {
    let text;
    try {
      const { size } = fs.statSync(file);
      const len = Math.min(size, 512 * 1024);
      const fd = fs.openSync(file, 'r');
      const buf = Buffer.alloc(len);
      fs.readSync(fd, buf, 0, len, size - len);
      fs.closeSync(fd);
      text = buf.toString('utf8');
    } catch { continue; }
    const lines = text.split('\n');
    for (let i = lines.length - 1; i >= 0; i--) {
      if (!lines[i].includes('rate_limits')) continue;
      try {
        const snap = normalizeSnapshot(findRateLimits(JSON.parse(lines[i])));
        if (snap) return { snapshot: snap, mtime };
      } catch {}
    }
  }
  return null;
}
