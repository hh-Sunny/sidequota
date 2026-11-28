// Command-line parsing and validation. Validation runs before any command does work,
// so an invalid value never writes a file or starts a process.
import { loadConfig } from './config.js';

const VALUE_OPTIONS = new Set(['app', 'app-path', 'port', 'codex-bin', 'launcher-name', 'delay', 'relaunch-delay', 'lang', 'log-file']);

export function parseArgs(argv = process.argv.slice(2)) {
  const flags = new Set();
  const options = {};
  const positionals = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-v') { flags.add('version'); continue; }
    if (a === '-h') { flags.add('help'); continue; }
    if (a.startsWith('--')) {
      const eq = a.indexOf('=');
      const name = eq > 0 ? a.slice(2, eq) : a.slice(2);
      if (VALUE_OPTIONS.has(name)) options[name] = eq > 0 ? a.slice(eq + 1) : argv[++i];
      else flags.add(name);
    } else positionals.push(a);
  }
  let cmd = positionals[0] || 'help';
  if (flags.has('version') && !positionals.length) cmd = 'version';
  if (flags.has('help')) cmd = 'help';
  return { cmd, flags, options, flag: (n) => flags.has(n), opt: (n) => options[n] };
}

const intIn = (value, min, max) => typeof value === 'string' && /^\d+$/.test(value) && Number(value) >= min && Number(value) <= max;

// Returns a list of error keys with their values (for i18n). Empty list = valid.
export function validateArgs(parsed) {
  const errors = [];
  const { options } = parsed;
  for (const [name, value] of Object.entries(options)) {
    if (value === undefined || value === '' || (typeof value === 'string' && value.startsWith('--'))) errors.push({ key: 'err.optionValue', vars: { name } });
  }
  if (options.port !== undefined && !intIn(options.port, 1024, 65535)) errors.push({ key: 'err.port', vars: { value: options.port } });
  for (const name of ['delay', 'relaunch-delay']) {
    if (options[name] !== undefined && !intIn(options[name], 0, 300)) errors.push({ key: 'err.delay', vars: { name, value: options[name] } });
  }
  if (options.lang !== undefined && !/^(auto|zh(-[A-Za-z]+)*|en(-[A-Za-z]+)*)$/i.test(options.lang)) errors.push({ key: 'err.lang', vars: { value: options.lang } });
  if (options['launcher-name'] !== undefined) {
    const n = options['launcher-name'];
    if (!n || !n.trim() || /[/\\\0:]/.test(n) || ['.', '..'].includes(n) || n.length > 100) errors.push({ key: 'err.launcherName', vars: { value: n } });
  }
  return errors;
}

export function buildConfig(parsed, options) {
  const o = {};
  if (parsed.opt('port') !== undefined) o.debugPort = Number(parsed.opt('port'));
  if (parsed.opt('app') !== undefined) o.appNames = [parsed.opt('app')];
  if (parsed.opt('codex-bin') !== undefined) o.codexBin = parsed.opt('codex-bin');
  return loadConfig(o, options);
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
