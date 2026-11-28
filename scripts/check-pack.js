#!/usr/bin/env node
// npm package contents (M9, CI-05): only runtime files and user documents, at most 200 KB packed.
// The allowlist below is the main guard (no images, tests or agent notes); the size cap only
// catches a large file slipping through. Uses `npm pack --dry-run --json` (no network, nothing written).
import { spawnSync } from 'node:child_process';
import { ROOT, isMain, report } from './lib.js';

export const MAX_PACKED_BYTES = 200 * 1024;
const ALLOWED = [/^bin\/[^/]+\.js$/, /^src\/[^/]+\.js$/, /^config\/[^/]+\.json$/, /^package\.json$/, /^LICENSE$/,
  /^README(\.[A-Za-z-]+)?\.md$/, /^CHANGELOG\.md$/, /^PRIVACY\.md$/, /^SECURITY\.md$/];
const REQUIRED = ['package.json', 'LICENSE', 'bin/sidequota.js', 'src/commands.js', 'config/default.json'];

// pack: { files: [{ path }], size } as printed by `npm pack --json`.
export function checkPackList(pack) {
  const problems = [];
  const files = pack.files.map((f) => f.path);
  for (const f of files) if (!ALLOWED.some((re) => re.test(f))) problems.push(`not allowed in the package: ${f}`);
  for (const f of REQUIRED) if (!files.includes(f)) problems.push(`missing from the package: ${f}`);
  if (pack.size > MAX_PACKED_BYTES) problems.push(`packed size ${pack.size} B exceeds ${MAX_PACKED_BYTES} B`);
  return problems;
}

export function npmPackDryRun(root = ROOT) {
  const r = spawnSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], { cwd: root, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`npm pack failed: ${(r.stderr || '').trim()}`);
  const parsed = JSON.parse(r.stdout);
  return Array.isArray(parsed) ? parsed[0] : parsed;
}

if (isMain(import.meta.url)) {
  const pack = npmPackDryRun();
  for (const f of pack.files) console.log(`  ${String(f.size).padStart(7)}  ${f.path}`);
  console.log(`  packed ${pack.size} B, unpacked ${pack.unpackedSize} B, ${pack.files.length} files`);
  process.exit(report('npm package contents', checkPackList(pack)));
}
