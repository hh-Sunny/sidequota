import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PACKAGE_ROOT, paths, expandHome } from './paths.js';
import { legacyPaths } from './legacy.js';

export { expandHome };
export const userConfigPath = () => paths().config;

export function deepMerge(base, extra) {
  if (Array.isArray(base) || Array.isArray(extra) || typeof base !== 'object' || typeof extra !== 'object' || !base || !extra) {
    return extra === undefined ? base : extra;
  }
  const out = { ...base };
  for (const [k, v] of Object.entries(extra)) {
    if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
    out[k] = deepMerge(base[k], v);
  }
  return out;
}

export function readDefaults() {
  return JSON.parse(fs.readFileSync(path.join(PACKAGE_ROOT, 'config', 'default.json'), 'utf8'));
}

// User config file: ~/.sidequota/config.json. Before the first install, an older tool's
// config is read (never written) so `doctor` reflects the user's settings.
export function readUserConfig({ warn = (m) => console.warn(m), home = os.homedir() } = {}) {
  const candidates = [paths(home).config, ...legacyPaths(home).configs];
  const file = candidates.find((f) => fs.existsSync(f));
  if (!file) return { file: null, data: {} };
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('not an object');
    return { file, data };
  } catch (e) {
    warn(`[config] ignored unreadable ${file}: ${e.message}`);
    return { file, data: {}, invalid: true };
  }
}

// Writes selected keys into ~/.sidequota/config.json, preserving everything else.
export function updateUserConfig(patch, { home = os.homedir() } = {}) {
  const file = paths(home).config;
  let data = {};
  try { data = JSON.parse(fs.readFileSync(file, 'utf8')); } catch {}
  if (!data || typeof data !== 'object' || Array.isArray(data)) data = {};
  Object.assign(data, patch);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n');
  fs.renameSync(tmp, file);
  return data;
}

export function defaultSessionsDir(env = process.env, home = os.homedir()) {
  const codexHome = typeof env.CODEX_HOME === 'string' && env.CODEX_HOME.trim() ? expandHome(env.CODEX_HOME.trim(), home) : path.join(home, '.codex');
  return path.join(codexHome, 'sessions');
}

// defaults <- user config <- CLI overrides. debugPort stays "auto" until install assigns one.
export function loadConfig(cliOverrides = {}, options = {}) {
  const user = readUserConfig(options);
  const cfg = deepMerge(deepMerge(readDefaults(), user.data), cliOverrides);
  cfg.sessionsDir = cfg.sessionsDir ? expandHome(cfg.sessionsDir) : defaultSessionsDir();
  cfg.configFile = user.file;
  cfg.portFromCli = cliOverrides.debugPort !== undefined;
  return cfg;
}

export const hasAssignedPort = (cfg) => Number.isInteger(cfg.debugPort) && cfg.debugPort >= 1024 && cfg.debugPort <= 65535;
