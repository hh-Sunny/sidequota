// Single-instance run lock and safe identification of background processes.
// The lock is created atomically (O_EXCL). A holder only counts if its PID is alive AND its
// command line is one of our background processes AND it started before the lock was written
// (guards against PID reuse after a crash).
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { ENTRY_SCRIPT } from './paths.js';
import { LEGACY_ENTRY_SCRIPTS } from './legacy.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const reEscape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// `node <dir>/bin/<script> start ...` exactly; editors or other tools that merely mention
// the file name never match (argv[0] must be node and the next word must be "start").
export function isBackendCommand(command, scripts = [ENTRY_SCRIPT, ...LEGACY_ENTRY_SCRIPTS]) {
  const names = scripts.map(reEscape).join('|');
  return new RegExp(`^(?:\\S*/)?node\\s+(?:\\S.*)?/bin/(?:${names})\\s+start(?:\\s|$)`).test(String(command || '').trim());
}

export function processInfo(pid, { run = spawnSync } = {}) {
  if (!Number.isSafeInteger(pid) || pid < 1) return null;
  const r = run('/bin/ps', ['-ww', '-o', 'lstart=,command=', '-p', String(pid)], { encoding: 'utf8', env: { ...process.env, LC_ALL: 'C' } });
  if (r.error || r.status !== 0) return null;
  const line = String(r.stdout || '').trim();
  const m = line.match(/^(\w{3}\s+\w{3}\s+\d+\s+\d+:\d+:\d+\s+\d{4})\s+(.*)$/);
  if (!m) return line ? { startedAt: null, command: line } : null;
  const startedAt = Date.parse(m[1]);
  return { startedAt: Number.isFinite(startedAt) ? startedAt : null, command: m[2] };
}

export function isAlive(pid) {
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}

// Verified background process of ours (current or legacy name)?
export function isBackendPid(pid, { info = processInfo, notAfter = null, scripts } = {}) {
  const p = info(pid);
  if (!p || !isBackendCommand(p.command, scripts)) return false;
  // ps reports start time with 1 s resolution: allow a small tolerance.
  if (notAfter && p.startedAt && p.startedAt > notAfter + 2000) return false;
  return true;
}

export function readLock(file) {
  try {
    const raw = fs.readFileSync(file, 'utf8').trim();
    if (/^\d+$/.test(raw)) return { pid: Number(raw), createdAt: null }; // older plain-PID format
    const data = JSON.parse(raw);
    return Number.isSafeInteger(data.pid) ? { pid: data.pid, createdAt: Number(data.createdAt) || null } : null;
  } catch {
    return null;
  }
}

// Returns { acquired: true } or { acquired: false, holder: pid }.
export function acquireLock(file, { pid = process.pid, now = Date.now, alive = isAlive, verify = isBackendPid } = {}) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const fd = fs.openSync(file, 'wx', 0o600);
      try { fs.writeSync(fd, JSON.stringify({ pid, createdAt: now() })); } finally { fs.closeSync(fd); }
      return { acquired: true };
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
    }
    const holder = readLock(file);
    if (holder && holder.pid === pid) return { acquired: true };
    // Just created by a concurrent starter that has not written its PID yet.
    if (!holder) { try { if (now() - fs.statSync(file).mtimeMs < 2000) return { acquired: false, holder: null }; } catch {} }
    if (holder && alive(holder.pid) && verify(holder.pid, { notAfter: holder.createdAt })) return { acquired: false, holder: holder.pid };
    // Stale (dead PID, reused PID, unreadable): remove and retry. Removing only if unchanged
    // keeps a lock that a concurrent starter has just written.
    try {
      const again = fs.readFileSync(file, 'utf8');
      if (!holder || again.includes(String(holder.pid))) fs.unlinkSync(file);
    } catch {}
  }
  return { acquired: false, holder: null };
}

export function releaseLock(file, pid = process.pid) {
  try { if (readLock(file)?.pid === pid) fs.unlinkSync(file); } catch {}
}

// Stops a verified background process: SIGTERM (it removes its widget and releases its lock),
// waits, never touches anything that is not ours. Returns true if it is gone.
export async function stopBackend(pid, { verify = isBackendPid, alive = isAlive, kill = process.kill.bind(process), timeoutMs = 8000, notAfter = null } = {}) {
  if (!pid || !alive(pid) || !verify(pid, { notAfter })) return false;
  try { kill(pid, 'SIGTERM'); } catch { return !alive(pid); }
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    if (!alive(pid)) return true;
    await sleep(200);
  }
  return !alive(pid);
}

// All verified background processes from a process listing (`ps -axww -o pid=,command=`).
export function findBackendProcesses({ run = spawnSync, scripts } = {}) {
  const r = run('/bin/ps', ['-axww', '-o', 'pid=,command='], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  if (r.error || r.status !== 0) return [];
  const out = [];
  for (const line of String(r.stdout || '').split('\n')) {
    const m = line.trim().match(/^(\d+)\s+(.+)$/);
    if (m && Number(m[1]) !== process.pid && isBackendCommand(m[2], scripts)) out.push({ pid: Number(m[1]), command: m[2] });
  }
  return out;
}
