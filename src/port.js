// Debug port policy: a random free loopback port chosen at install time (not 9222),
// ownership checks before use, and listening-address checks. A random port only avoids
// collisions; it is NOT a security boundary (any local process can scan ports).
import { spawnSync } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import { probeDebugPort } from './cdp.js';

export const PORT_MIN = 20000;
export const PORT_MAX = 39999;
// Well-known services inside the range that are worth avoiding.
const AVOID = new Set([20000, 24800, 25565, 27015, 27017, 27018, 27019, 28015, 28017, 30000, 32400, 33060, 33389, 35729, 37777]);

export const isValidPort = (n) => Number.isInteger(n) && n >= 1024 && n <= 65535;

export function canBind(port, host = '127.0.0.1') {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.unref();
    server.once('error', () => resolve(false));
    server.listen({ port, host, exclusive: true }, () => server.close(() => resolve(true)));
  });
}

export async function pickFreePort({ random = Math.random, bind = canBind, tries = 64, exclude = [] } = {}) {
  const skip = new Set(exclude);
  for (let i = 0; i < tries; i++) {
    const port = PORT_MIN + Math.floor(random() * (PORT_MAX - PORT_MIN + 1));
    if (AVOID.has(port) || skip.has(port)) continue;
    skip.add(port);
    if (await bind(port, '127.0.0.1')) return port;
  }
  throw new Error('no free port found');
}

// Parses `lsof -nP -iTCP:<port> -sTCP:LISTEN -Fpcn` output into [{ pid, command, address }].
export function parseLsof(output) {
  const rows = [];
  let pid = null, command = null;
  for (const line of String(output || '').split('\n')) {
    if (!line) continue;
    const tag = line[0], value = line.slice(1);
    if (tag === 'p') { pid = Number(value); command = null; }
    else if (tag === 'c') command = value;
    else if (tag === 'n' && pid) {
      const m = value.match(/^(.*):(\d+|\*)$/);
      rows.push({ pid, command, address: m ? m[1] : value });
    }
  }
  return rows;
}

export const isLoopbackAddress = (address) => ['127.0.0.1', '[::1]', '::1', 'localhost'].includes(String(address).replace(/%.*$/, ''));

// Listening sockets on the port, or null when lsof is unavailable (unknown, not "safe").
export function listeners(port, { run = spawnSync } = {}) {
  const r = run('/usr/sbin/lsof', ['-nP', `-iTCP:${Number(port)}`, '-sTCP:LISTEN', '-Fpcn'], { encoding: 'utf8', timeout: 5000 });
  if (r.error) return null;
  if (r.status !== 0 && !String(r.stdout || '').trim()) return []; // lsof exits 1 when nothing matches
  return parseLsof(r.stdout);
}

export function nonLoopbackListeners(rows) {
  return (rows || []).filter((r) => !isLoopbackAddress(r.address));
}

// Another program holding the port without answering as a debugger (a plain HTTP server, any
// TCP listener): probing sees "closed", yet Codex cannot open its debug port there (QA-09).
// ownPids are Codex's own processes and never count. Returns { pid, command } of the holder
// (both null when lsof cannot see it, e.g. another user's process), or null when the port is
// free, held only by ownPids, or unknown (lsof unavailable while Codex runs).
export async function portOccupant(port, { ownPids = [], list = listeners, bind = canBind } = {}) {
  const rows = list(port);
  const other = (rows || []).find((r) => !ownPids.includes(r.pid));
  if (other) return { pid: other.pid, command: other.command || null };
  if (rows?.length) return null;
  if (rows === null && ownPids.length) return null;
  return (await bind(port)) ? null : { pid: null, command: null };
}

export function debugPortFromArgs(command) {
  const m = String(command).match(/(?:^|\s)--remote-debugging-port[=\s](\d{1,5})(?:\s|$)/);
  const port = m ? Number(m[1]) : null;
  return port && port >= 1 && port <= 65535 ? port : null;
}

// Debug ports Codex is currently running with, read from its own command line.
// This is how a running session (e.g. an older install on 9222) is taken over without restarting Codex.
export function appDebugPorts(appPath, { run = spawnSync } = {}) {
  const r = run('/bin/ps', ['-axww', '-o', 'pid=,command='], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  if (r.error || r.status !== 0) return null;
  const prefix = path.join(appPath, 'Contents', 'MacOS') + '/';
  const out = [];
  for (const line of String(r.stdout || '').split('\n')) {
    const m = line.trim().match(/^(\d+)\s+(.+)$/);
    if (!m || !m[2].startsWith(prefix)) continue;
    const port = debugPortFromArgs(m[2]);
    if (port && !out.some((x) => x.port === port)) out.push({ pid: Number(m[1]), port });
  }
  return out;
}

// Codex currently running with a debugger (port read from its command line and verified
// to answer as Codex). Returns { port } or null.
export async function codexDebugSession(app, filter, { ports = appDebugPorts, probe = probeDebugPort } = {}) {
  if (!app) return null;
  for (const { port } of ports(app.path) || []) {
    const pr = await probe(port, filter);
    if (pr.open && pr.codex) return { port };
  }
  return null;
}
