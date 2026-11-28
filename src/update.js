// `sidequota update` (M8): replace ~/.sidequota/runtime with the latest release, refresh the
// launcher in place, restart only the background process. Never restarts Codex, never touches
// the Dock, and rolls back on failure. No network access unless the user runs it or enables
// updateCheck ("daily" / "weekly"; default "off").
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PACKAGE_ROOT, REGISTRY_LATEST_URL, REGISTRY_URL, REPO, paths, tildify } from './paths.js';
import { VERSION, PACKAGE_NAME, compareVersions, isValidVersion, minNodeMajor } from './version.js';
import { copyRuntime, stopAllBackends, spawnBackend, readInstallState } from './install.js';
import { findApp } from './app.js';
import { loadConfig } from './config.js';
import { codexDebugSession } from './port.js';
import { MARK } from './log.js';
import { t } from './i18n.js';

const OFFICIAL_REMOTES = [`https://github.com/${REPO}`, `https://github.com/${REPO}.git`].map((s) => s.toLowerCase());

export async function fetchLatest({ fetchImpl = globalThis.fetch, timeoutMs = 10000 } = {}) {
  // No cookies, accounts or device identifiers: a plain GET with a product User-Agent.
  const res = await fetchImpl(REGISTRY_LATEST_URL, {
    headers: { 'user-agent': `sidequota/${VERSION}`, accept: 'application/json' },
    redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`registry answered ${res.status}`);
  const data = await res.json();
  if (!data || data.name !== PACKAGE_NAME || !isValidVersion(data.version)) throw new Error('unexpected registry response');
  return { version: data.version, nodeRange: data.engines?.node || '>=22' };
}

export function detectSource(root = PACKAGE_ROOT, { runtime = paths().runtime, exists = fs.existsSync } = {}) {
  const r = path.resolve(root);
  if (exists(path.join(r, '.git'))) return 'git';
  if (r === path.resolve(runtime)) return 'runtime';
  if (/\/_npx\//.test(r)) return 'npx';
  if (/\/Cellar\/sidequota\//i.test(r)) return 'brew';
  if (/\/lib\/node_modules\/sidequota$/.test(r)) return 'npm-global';
  return 'unknown';
}

export function runtimeVersion(dir = paths().runtime) {
  try { return JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).version || null; } catch { return null; }
}

const git = (run, root, args) => run('/usr/bin/git', ['-C', root, ...args], { encoding: 'utf8', timeout: 120000 });
const ok = (r) => r && !r.error && r.status === 0;

function defaultDeps() {
  return {
    out: (line) => console.log(tildify(line)),
    run: spawnSync,
    fetchLatest: () => fetchLatest(),
    packageRoot: PACKAGE_ROOT,
    nodeMajor: Number(process.versions.node.split('.')[0]),
    copyRuntime,
    // The NEW runtime regenerates the launcher, so its Info.plist carries the new version.
    refreshLauncher: () => spawnSync(process.execPath, [paths().runtimeEntry, 'refresh-launcher'], { encoding: 'utf8' }),
    stopBackends: () => stopAllBackends(),
    startBackend: spawnBackend,
    codexDebug: async () => {
      const cfg = loadConfig({}, { warn: () => {} });
      const state = readInstallState();
      const app = findApp(cfg.appNames, { appPath: state?.appPath });
      return app ? { app, session: await codexDebugSession(app, cfg.targetFilter) } : { app: null, session: null };
    },
    tmpDir: os.tmpdir(),
  };
}

// Returns { code, result }. Prints UPDATE_RESULT=<updated|up_to_date|available|refused|network_error|failed|manual>.
export async function update(opts = {}, overrides = {}) {
  const deps = { ...defaultDeps(), ...overrides };
  const { out, run } = deps;
  const P = paths();
  const finish = (code, result) => { out(`UPDATE_RESULT=${result}`); return { code, result }; };
  const source = detectSource(deps.packageRoot);
  const current = runtimeVersion(P.runtime) || VERSION;
  out(t('upd.current', { version: current, source }));
  if (source === 'brew') { out(t('upd.brew')); return finish(0, 'manual'); }

  const nodeOk = (range) => minNodeMajor(range) <= deps.nodeMajor;
  let latest, stagedFrom, cleanup = () => {}, gitRollback = null;

  if (source === 'git') {
    const root = deps.packageRoot;
    const remote = git(run, root, ['remote', 'get-url', 'origin']);
    const url = String(remote.stdout || '').trim().toLowerCase();
    if (!ok(remote) || !OFFICIAL_REMOTES.includes(url)) { out(`✗ ${t('upd.untrustedRemote', { url: url || '-' })}`); return finish(1, 'refused'); }
    const status = git(run, root, ['status', '--porcelain']);
    if (!ok(status) || String(status.stdout || '').trim()) { out(`✗ ${t('upd.dirty')}`); return finish(1, 'refused'); }
    if (!ok(git(run, root, ['fetch', '--quiet', 'origin']))) { out(`✗ ${t('upd.network')}`); return finish(1, 'network_error'); }
    const head = git(run, root, ['rev-parse', '--abbrev-ref', 'origin/HEAD']);
    const ref = ok(head) && String(head.stdout).trim().startsWith('origin/') ? String(head.stdout).trim() : 'origin/main';
    let remotePkg;
    try { remotePkg = JSON.parse(git(run, root, ['show', `${ref}:package.json`]).stdout); } catch { out(`✗ ${t('upd.badPackage')}`); return finish(1, 'failed'); }
    latest = { version: remotePkg.version, nodeRange: remotePkg.engines?.node || '>=22' };
    const behind = Number(String(git(run, root, ['rev-list', '--count', `HEAD..${ref}`]).stdout || '0').trim()) || 0;
    if (!behind && compareVersions(current, latest.version) >= 0) { out(`✓ ${t('upd.upToDate', { version: current })}`); return finish(0, 'up_to_date'); }
    if (opts.check) { out(t('upd.available', { from: current, to: latest.version })); return finish(0, 'available'); }
    if (!nodeOk(latest.nodeRange)) { out(`✗ ${t('upd.nodeTooOld', { range: latest.nodeRange })}`); return finish(1, 'refused'); }
    if (behind) {
      const before = String(git(run, root, ['rev-parse', 'HEAD']).stdout || '').trim();
      if (!ok(git(run, root, ['merge', '--ff-only', '--quiet', ref]))) { out(`✗ ${t('upd.diverged')}`); return finish(1, 'refused'); }
      gitRollback = before;
    }
    stagedFrom = root;
  } else {
    try { latest = await deps.fetchLatest(); } catch (e) { out(`✗ ${t('upd.network')} (${e.message})`); return finish(1, 'network_error'); }
    if (compareVersions(latest.version, current) <= 0) { out(`✓ ${t('upd.upToDate', { version: current })}`); return finish(0, 'up_to_date'); }
    if (opts.check) { out(t('upd.available', { from: current, to: latest.version })); return finish(0, 'available'); }
    if (!nodeOk(latest.nodeRange)) { out(`✗ ${t('upd.nodeTooOld', { range: latest.nodeRange })}`); return finish(1, 'refused'); }
    const tmp = fs.mkdtempSync(path.join(deps.tmpDir, 'sidequota-update-'));
    cleanup = () => fs.rmSync(tmp, { recursive: true, force: true });
    // Same registry as the version check above (never a mirror from ~/.npmrc).
    const pack = run('npm', ['pack', `${PACKAGE_NAME}@${latest.version}`, `--registry=${REGISTRY_URL}`, '--pack-destination', tmp, '--silent'], { encoding: 'utf8', timeout: 180000 });
    const tgz = String(pack.stdout || '').trim().split('\n').pop();
    if (!ok(pack) || !tgz || !fs.existsSync(path.join(tmp, tgz))) { cleanup(); out(`✗ ${t('upd.network')}`); return finish(1, 'network_error'); }
    if (!ok(run('/usr/bin/tar', ['-xzf', path.join(tmp, tgz), '-C', tmp], { encoding: 'utf8' }))) { cleanup(); out(`✗ ${t('upd.badPackage')}`); return finish(1, 'failed'); }
    stagedFrom = path.join(tmp, 'package');
    try {
      const pkg = JSON.parse(fs.readFileSync(path.join(stagedFrom, 'package.json'), 'utf8'));
      if (pkg.name !== PACKAGE_NAME || pkg.version !== latest.version) throw new Error('mismatch');
    } catch { cleanup(); out(`✗ ${t('upd.badPackage')}`); return finish(1, 'failed'); }
  }

  // ---- switch, with rollback of runtime, launcher and git checkout ----
  const prev = `${P.runtime}.prev-${process.pid}`;
  const state = readInstallState();
  const launcherBackup = state?.launcherPath ? path.join(deps.tmpDir, `sidequota-launcher-${process.pid}.app`) : null;
  try {
    fs.rmSync(prev, { recursive: true, force: true });
    if (fs.existsSync(P.runtime)) fs.cpSync(P.runtime, prev, { recursive: true });
    if (launcherBackup && fs.existsSync(state.launcherPath)) fs.cpSync(state.launcherPath, launcherBackup, { recursive: true, verbatimSymlinks: true });
    deps.copyRuntime({ from: stagedFrom, to: P.runtime });
    if (state?.launcherPath) {
      const r = deps.refreshLauncher();
      if (!ok(r)) throw new Error(String(r?.stderr || r?.stdout || 'launcher refresh failed').trim().split('\n').pop());
    }
  } catch (e) {
    if (fs.existsSync(prev)) { fs.rmSync(P.runtime, { recursive: true, force: true }); fs.renameSync(prev, P.runtime); }
    if (launcherBackup && fs.existsSync(launcherBackup)) { fs.rmSync(state.launcherPath, { recursive: true, force: true }); fs.cpSync(launcherBackup, state.launcherPath, { recursive: true, verbatimSymlinks: true }); }
    if (gitRollback) git(run, deps.packageRoot, ['reset', '--hard', '--quiet', gitRollback]);
    out(`✗ ${t('upd.failed', { reason: e.message })}`);
    return finish(1, 'failed');
  } finally {
    fs.rmSync(prev, { recursive: true, force: true });
    if (launcherBackup) fs.rmSync(launcherBackup, { recursive: true, force: true });
    cleanup();
  }

  // ---- restart only the background process; Codex keeps running ----
  await deps.stopBackends();
  const { app, session } = await deps.codexDebug();
  if (session) {
    deps.startBackend({ appPath: app.path });
    out(`✓ ${t('upd.restarted')}`);
  }
  out(`✓ ${t('upd.done', { from: current, to: latest.version })}`);
  if (source === 'npm-global') out(`· ${t('upd.cliHint')}`);
  return finish(0, 'updated');
}

// ---------- optional periodic check (off by default) ----------
const PERIOD_MS = { daily: 86400000, weekly: 7 * 86400000 };

export function readUpdateState(file = paths().updateState) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}

// At most one registry request per period. Only logs and records the result: no notification,
// no automatic installation.
export async function maybeCheckForUpdate(cfg, { log = () => {}, now = Date.now, fetchImpl = () => fetchLatest(), file = paths().updateState } = {}) {
  const period = PERIOD_MS[cfg.updateCheck];
  if (!period) return null;
  const prev = readUpdateState(file);
  if (prev?.checkedAt && now() - prev.checkedAt < period) return prev;
  let latest = null;
  try { latest = (await fetchImpl()).version; } catch {}
  const next = { checkedAt: now(), latest: latest || prev?.latest || null };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(next) + '\n');
  if (latest && compareVersions(latest, VERSION) > 0) log(`${MARK.updateAvailable} ${VERSION} -> ${latest}`);
  return next;
}
