import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { t } from './i18n.js';

// Is Codex possibly running a task? (heuristic; either condition means busy):
// 1. A session log was written within recentWriteSec (default 30 s).
// 2. An unknown command runs under Codex's bundled codex process (builds, tests, ...).
//    Only recognisable MCP servers and user-configured ignored executables are excluded.

export function parseEtime(s) {
  // macOS ps etime: [[dd-]hh:]mm:ss
  const m = String(s).trim().match(/^(?:(\d+)-)?(?:(\d+):)?(\d+):(\d+)$/);
  if (!m) return null;
  return Number(m[1] || 0) * 86400 + Number(m[2] || 0) * 3600 + Number(m[3]) * 60 + Number(m[4]);
}

export function listProcesses() {
  let out = '';
  try {
    out = execFileSync('/bin/ps', ['-axo', 'pid=,ppid=,etime=,command='], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  } catch {
    return null;
  }
  const procs = out.split('\n').map((l) => l.trim().match(/^(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/)).filter(Boolean)
    .map((m) => ({ pid: Number(m[1]), ppid: Number(m[2]), age: parseEtime(m[3]), command: m[4] }));
  return procs.length ? procs : null;
}

function isKnownMcpService(command) {
  // Only explicit official server entry points; shell wrappers and unknown services stay busy.
  return /^(?:\S*\/)?npx\s+(?:(?:-y|--yes)\s+)?@modelcontextprotocol\/server-[\w-]+(?:\s|$)/.test(command)
    || /^(?:\S*\/)?node\s+\S*\/@modelcontextprotocol\/server-[\w-]+\/(?:dist|build)\/\S+\.js(?:\s|$)/.test(command);
}

// Executable base name only (no arguments: they may contain secrets).
export function executableName(command) {
  const first = String(command).trim().split(/\s+/)[0] || '';
  return path.basename(first).slice(0, 64);
}

export function runningCommands(appPath, procs = listProcesses(), { ignore = [] } = {}) {
  if (!procs) return null;
  const ignored = new Set((ignore || []).map(String));
  const inApp = (p) => p.command.startsWith(appPath + '/');
  const roots = procs.filter((p) => inApp(p) && /\/codex(?:\s|$)/.test(p.command.slice(appPath.length)));
  const children = new Map();
  for (const p of procs) {
    if (!children.has(p.ppid)) children.set(p.ppid, []);
    children.get(p.ppid).push(p);
  }
  const found = [];
  const visited = new Set();
  for (const root of roots) {
    const stack = [...(children.get(root.pid) || [])];
    while (stack.length) {
      const p = stack.pop();
      if (visited.has(p.pid)) continue;
      visited.add(p.pid);
      stack.push(...(children.get(p.pid) || []));
      if (inApp(p) || isKnownMcpService(p.command)) continue;
      if (ignored.has(executableName(p.command))) continue;
      found.push(p);
    }
  }
  return found;
}

function newestSessionWriteAgeSec(dir) {
  let newest = 0;
  const walk = (d, depth) => {
    if (depth > 4) return;
    let entries = [];
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const full = path.join(d, e.name);
      if (e.isDirectory()) walk(full, depth + 1);
      else if (e.name.endsWith('.jsonl')) {
        try { newest = Math.max(newest, fs.statSync(full).mtimeMs); } catch {}
      }
    }
  };
  walk(dir, 0);
  return newest ? (Date.now() - newest) / 1000 : Infinity;
}

// Returns { busy, reason, logReason, names }.
// reason may show a shortened command (dialog only); logReason never contains arguments.
export function codexBusy(app, cfg) {
  const b = cfg.busy || {};
  const writeAge = newestSessionWriteAgeSec(cfg.sessionsDir);
  if (writeAge < (b.recentWriteSec ?? 30)) {
    const reason = t('busy.recentWrite', { sec: Math.round(writeAge) });
    return { busy: true, reason, logReason: `session written ${Math.round(writeAge)}s ago`, names: [] };
  }
  const cmds = runningCommands(app.path, listProcesses(), { ignore: b.ignoreCommands });
  if (!cmds) return { busy: true, reason: t('busy.unknown'), logReason: 'process state unknown', names: [] };
  if (cmds.length) {
    const names = [...new Set(cmds.map((c) => executableName(c.command)))];
    return {
      busy: true,
      reason: t('busy.command', { command: cmds[0].command.slice(0, 60) }),
      logReason: `running: ${cmds.slice(0, 5).map((c) => `${executableName(c.command)}(${c.pid})`).join(', ')}`,
      names,
    };
  }
  return { busy: false, reason: '', logReason: '', names: [] };
}

export const asStr = (s) => `"${String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r?\n/g, '" & linefeed & "')}"`;

// Dialog with up to three buttons given as [{ key, label }]. Returns the KEY of the clicked
// button (never compares translated text in callers); cancel / timeout / error return cancelKey.
export function askDialog({ title, message, buttons, defaultKey, cancelKey, run = spawnSync }) {
  const label = (key) => buttons.find((b) => b.key === key)?.label;
  const script = `display dialog ${asStr(message)} with title ${asStr(title)} buttons {${buttons.map((b) => asStr(b.label)).join(', ')}}`
    + (defaultKey ? ` default button ${asStr(label(defaultKey))}` : '')
    + (cancelKey ? ` cancel button ${asStr(label(cancelKey))}` : '')
    + ' with icon caution giving up after 300';
  // Activate first so the dialog is in front of Codex (this process runs in the background).
  const r = run('/usr/bin/osascript', ['-e', 'activate', '-e', script], { encoding: 'utf8' });
  if (r.status !== 0) return cancelKey || null;
  if (/gave up:true/.test(r.stdout)) return cancelKey || null; // 5 minutes without an answer: cancel
  const m = String(r.stdout).match(/button returned:(.*?)(?:, gave up:|$)/s);
  if (!m) return null;
  const clicked = m[1].trim();
  const index = buttons.findIndex((b) => b.label === clicked);
  return index >= 0 ? buttons[index].key : null;
}

export function notify(title, message, { run = spawnSync } = {}) {
  run('/usr/bin/osascript', ['-e', `display notification ${asStr(message)} with title ${asStr(title)}`]);
}
