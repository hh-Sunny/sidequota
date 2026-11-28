import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

// The leaf itself must not be a symbolic link. Parent folders may be (for example a relocated
// or synced ~/Applications), so they are resolved before comparing (P2-14).
function leafIsReal(p) {
  try {
    const abs = path.resolve(p);
    return fs.realpathSync(abs) === path.join(fs.realpathSync(path.dirname(abs)), path.basename(abs));
  } catch {
    return false;
  }
}

// Reads a real plist field before any cleanup. Unknown formats, symbolic links and unreadable
// files never count as ours.
export function readPlistString(file, key) {
  try {
    if (!fs.lstatSync(file).isFile() || !leafIsReal(file)) return null;
    return execFileSync('/usr/bin/plutil', ['-extract', key, 'raw', '-expect', 'string', '-n', '-o', '-', file], {
      encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 3000,
    });
  } catch {
    return null;
  }
}

// Exact bundle id match on a real directory whose Info.plist lives inside it (nothing in the
// bundle may point elsewhere).
export function isOwnedApp(appPath, identifiers) {
  try {
    if (!fs.lstatSync(appPath).isDirectory() || !leafIsReal(appPath)) return false;
    const plist = path.join(appPath, 'Contents', 'Info.plist');
    if (fs.realpathSync(plist) !== path.join(fs.realpathSync(appPath), 'Contents', 'Info.plist')) return false;
    return identifiers.includes(readPlistString(plist, 'CFBundleIdentifier'));
  } catch {
    return false;
  }
}
