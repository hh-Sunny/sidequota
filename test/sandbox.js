// Test sandbox (INF-01). Every test file that touches HOME-based paths imports this first:
// HOME points at a fresh temporary folder for the whole test process, so nothing can reach the
// real ~/Applications, ~/.sidequota, ~/Library or the Dock preferences.
import assert from 'node:assert/strict';
import childProcess, { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import os from 'node:os';
import path from 'node:path';

// Commands that would act on the real desktop (Dock, apps, dialogs, launchd) are refused for
// the whole test process (DOCK-10). A test that needs them must inject a fake.
const FORBIDDEN = [
  [/(^|\/)defaults$/, (args) => args.some((a) => /com\.apple\.dock/i.test(a))],
  [/(^|\/)(killall|launchctl|open|osascript|codesign)$/, () => true],
];
export const refused = [];
for (const name of ['execFileSync', 'spawnSync', 'spawn', 'execFile']) {
  const original = childProcess[name];
  childProcess[name] = function guarded(file, args, ...rest) {
    const list = Array.isArray(args) ? args.map(String) : [];
    if (FORBIDDEN.some(([re, match]) => re.test(String(file)) && match(list))) {
      refused.push([String(file), ...list]);
      throw new Error(`test sandbox refused: ${file} ${list.join(' ')}`);
    }
    return original.call(this, file, args, ...rest);
  };
}
syncBuiltinESMExports();

const tmpRoot = fs.realpathSync(os.tmpdir());
export const HOME = fs.realpathSync(fs.mkdtempSync(path.join(tmpRoot, 'sq-home-')));
process.env.HOME = HOME;
delete process.env.CODEX_HOME;

export function assertSandboxHome() {
  const home = fs.realpathSync(os.homedir());
  assert.ok(home.startsWith(tmpRoot + path.sep), 'tests must run with HOME inside the temporary folder');
}
assertSandboxHome();

export const tmp = (prefix = 'sq-') => fs.realpathSync(fs.mkdtempSync(path.join(tmpRoot, prefix)));

export function writeJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n');
}

// A minimal .app folder: Info.plist with the given bundle id (and Electron framework if asked).
export function fakeApp(appPath, { id = 'com.example.synthetic', electron = true, extra = {} } = {}) {
  fs.mkdirSync(path.join(appPath, 'Contents', 'MacOS'), { recursive: true });
  if (electron) fs.mkdirSync(path.join(appPath, 'Contents', 'Frameworks', 'Electron Framework.framework'), { recursive: true });
  const keys = { CFBundleIdentifier: id, ...extra };
  const body = Object.entries(keys).map(([k, v]) => `<key>${k}</key><string>${v}</string>`).join('');
  fs.writeFileSync(path.join(appPath, 'Contents', 'Info.plist'),
    `<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0"><dict>${body}</dict></plist>\n`);
  return appPath;
}

// A Dock preferences fixture with the given app paths as persistent tiles (each tile has the
// fields the real Dock writes: book, bundle-identifier, file-label).
export function dockFixture(file, appPaths) {
  const tile = (p) => `<dict><key>tile-type</key><string>file-tile</string><key>tile-data</key><dict>
<key>book</key><data>AAAA</data><key>bundle-identifier</key><string>com.example.${path.basename(p, '.app').replace(/[^A-Za-z]/g, '')}</string>
<key>file-label</key><string>${path.basename(p, '.app')}</string>
<key>file-data</key><dict><key>_CFURLString</key><string>${new URL(`file://${encodeURI(p)}/`).href}</string><key>_CFURLStringType</key><integer>15</integer></dict>
</dict></dict>`;
  fs.writeFileSync(file, `<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0"><dict><key>persistent-apps</key><array>${appPaths.map(tile).join('')}</array></dict></plist>\n`);
  return file;
}

// Dock I/O against a fixture file. Records imports and Dock restarts; never touches the system.
export function fixtureDockIO(file) {
  const calls = { imports: 0, restarts: 0 };
  return {
    calls,
    exportTo(tmpFile) { fs.copyFileSync(file, tmpFile); },
    importFrom(tmpFile) { calls.imports++; fs.copyFileSync(tmpFile, file); },
    restart() { calls.restarts++; },
  };
}

export const plistValue = (file, keyPath) => {
  try { return execFileSync('/usr/libexec/PlistBuddy', ['-c', `Print ${keyPath}`, file], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return null; }
};

export const git = (cwd, ...args) => {
  const r = spawnSync('/usr/bin/git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', '-c', 'init.defaultBranch=main', '-c', 'commit.gpgsign=false', ...args],
    { cwd, encoding: 'utf8', env: Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_'))) });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${r.stderr}`);
  return r.stdout.trim();
};
