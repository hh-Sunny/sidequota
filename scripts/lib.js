// Shared helpers for the zero-dependency repository checks in scripts/.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const SKIP_DIRS = new Set(['.git', 'node_modules', '.claude']);

// All files below `dir` (relative to ROOT), skipping VCS and dependency folders.
export function walk(dir, { root = ROOT } = {}) {
  const out = [];
  const visit = (rel) => {
    let entries = [];
    try { entries = fs.readdirSync(path.join(root, rel), { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const child = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) visit(child); }
      else if (e.isFile()) out.push(child);
    }
  };
  visit(dir);
  return out.sort();
}

// Files tracked by git (plus untracked, not ignored ones), or a plain walk outside a checkout.
export function repoFiles({ root = ROOT } = {}) {
  const r = spawnSync('git', ['-C', root, 'ls-files', '-z', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8' });
  if (r.status === 0 && r.stdout) return [...new Set(r.stdout.split('\0').filter(Boolean))].filter((f) => fs.existsSync(path.join(root, f))).sort();
  return walk('', { root });
}

export const isMain = (url) => process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(url);

export function report(name, problems) {
  if (!problems.length) { console.log(`✓ ${name}`); return 0; }
  console.error(`✗ ${name}`);
  for (const p of problems) console.error(`  ${p}`);
  return 1;
}
