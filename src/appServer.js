import { spawn, execFileSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { normalizeSnapshot } from './normalize.js';
import { NAME, SLUG } from './paths.js';
import { VERSION } from './version.js';

// Finds the codex executable: config > bundled in the desktop app > PATH.
// Each candidate must run `--version` (skips broken installs).
export function findCodexBin(cfg, appPath) {
  const candidates = [];
  if (cfg.codexBin) candidates.push(cfg.codexBin);
  if (appPath) {
    for (const sub of ['Resources', 'MacOS']) {
      const found = searchExecutable(path.join(appPath, 'Contents', sub), 'codex', 5);
      if (found) candidates.push(found);
    }
  }
  try {
    const p = execFileSync('/usr/bin/which', ['codex'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    if (p) candidates.push(p);
  } catch {}
  for (const c of candidates) {
    try {
      execFileSync(c, ['--version'], { stdio: 'ignore', timeout: 10000 });
      return c;
    } catch {}
  }
  return null;
}

export function searchExecutable(dir, name, depth) {
  if (depth < 0 || !fs.existsSync(dir)) return null;
  let entries = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return null; }
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isFile() && e.name === name) {
      try { fs.accessSync(full, fs.constants.X_OK); return full; } catch {}
    }
  }
  for (const e of entries) {
    if (e.isDirectory() && !e.name.endsWith('.lproj')) {
      const r = searchExecutable(path.join(dir, e.name), name, depth - 1);
      if (r) return r;
    }
  }
  return null;
}

export const CLIENT_INFO = Object.freeze({ name: SLUG, title: NAME, version: VERSION });

// JSON lines over stdio with `codex app-server` (JSON-RPC 2.0 without the jsonrpc field).
// Events: 'rateLimits' (sparse snapshot), 'exit'.
// Every failure path (spawn error, stdin EPIPE, exit, stop) rejects pending requests and
// never throws asynchronously: a broken pipe must not crash the background process.
export class AppServerClient extends EventEmitter {
  constructor(bin, { debug = false, args = ['app-server'] } = {}) {
    super();
    this.bin = bin;
    this.args = args;
    this.debug = debug;
    this.nextId = 1;
    this.pending = new Map();
    this.proc = null;
    this.closed = false;
  }

  #fail(reason) {
    const err = reason instanceof Error ? reason : new Error(String(reason));
    for (const { reject, timer } of this.pending.values()) { clearTimeout(timer); reject(err); }
    this.pending.clear();
  }

  #disconnect(reason, kill = true) {
    const proc = this.proc;
    this.proc = null;
    this.#fail(new Error(`app-server disconnected: ${reason}`));
    if (proc && kill) { try { proc.kill(); } catch {} }
    if (!this.closed) { this.closed = true; this.emit('exit', reason); }
  }

  async start() {
    const proc = spawn(this.bin, this.args, { stdio: ['pipe', 'pipe', 'pipe'] });
    this.proc = proc;
    proc.on('exit', (code) => { if (this.proc === proc || !this.closed) this.#disconnect(`exit ${code}`, false); });
    proc.on('error', (e) => { if (this.proc === proc || !this.closed) this.#disconnect(e.message, false); });
    proc.stdin.on('error', (e) => { if (this.proc === proc) this.#disconnect(e.code || e.message); });
    proc.stdout.on('error', () => {});
    proc.stderr.on('error', () => {});
    proc.stderr.on('data', (d) => this.debug && process.stderr.write(`[app-server] ${d}`));
    readline.createInterface({ input: proc.stdout }).on('line', (line) => this.#onLine(line));

    await this.request('initialize', { clientInfo: { ...CLIENT_INFO } });
    this.notify('initialized');
  }

  #send(msg) {
    const proc = this.proc;
    if (!proc || !proc.stdin || !proc.stdin.writable || proc.stdin.destroyed) throw new Error('app-server is not running');
    proc.stdin.write(JSON.stringify(msg) + '\n');
  }

  #onLine(line) {
    let msg;
    try { msg = JSON.parse(line); } catch { return; }
    if (!msg || typeof msg !== 'object') return;
    if (msg.id !== undefined && this.pending.has(msg.id) && !msg.method) {
      const { resolve, reject, timer } = this.pending.get(msg.id);
      clearTimeout(timer);
      this.pending.delete(msg.id);
      msg.error ? reject(new Error(msg.error.message || JSON.stringify(msg.error))) : resolve(msg.result);
      return;
    }
    if (msg.method === 'account/rateLimits/updated') {
      const snap = normalizeSnapshot(msg.params);
      if (snap) this.emit('rateLimits', snap);
      return;
    }
    // Server-initiated requests (approvals etc.) are not handled: reject them.
    // The process may already be gone when buffered output is read, so never throw here.
    if (msg.method && msg.id !== undefined) {
      try { this.#send({ id: msg.id, error: { code: -32601, message: `not supported by ${SLUG}` } }); } catch {}
    }
  }

  request(method, params, timeoutMs = 15000) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(Object.assign(new Error(`${method} timed out`), { code: 'ETIMEDOUT' }));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      const msg = { method, id };
      if (params !== undefined) msg.params = params;
      try { this.#send(msg); } catch (e) { clearTimeout(timer); this.pending.delete(id); reject(e); }
    });
  }

  notify(method, params) {
    const msg = { method };
    if (params !== undefined) msg.params = params;
    try { this.#send(msg); } catch {}
  }

  async readRateLimits() {
    const result = await this.request('account/rateLimits/read');
    const snap = normalizeSnapshot(result);
    if (!snap) throw new Error('unrecognised rate limit response');
    return snap;
  }

  get running() { return !!this.proc; }

  stop() {
    if (this.proc || !this.closed) this.#disconnect('stopped');
  }
}
