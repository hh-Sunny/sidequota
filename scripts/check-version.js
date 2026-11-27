#!/usr/bin/env node
// Version consistency (M4, M5, VER-02/03, CI-06).
//   node scripts/check-version.js            package.json version is valid; no version literals in src/ or bin/
//   node scripts/check-version.js --tag v1.2.3   additionally: tag == package.json version and CHANGELOG has an entry
//   node scripts/check-version.js --notes    prints the CHANGELOG section of the package version (release notes)
// In GitHub Actions a tag push (GITHUB_REF_TYPE=tag) is checked like --tag.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, walk, isMain, report } from './lib.js';

const SEMVER = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
// A dotted triple that is not part of a longer dotted number (so 127.0.0.1 is not a version).
const LITERAL = /(?<![\d.])\d+\.\d+\.\d+(?:-[0-9A-Za-z]+(?:\.[0-9A-Za-z]+)*)?(?![\d.])/g;

export const readVersion = (root = ROOT) => JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;

// Version-looking literals in source files: the version must come from package.json only.
export function findVersionLiterals(files, { root = ROOT } = {}) {
  const hits = [];
  for (const f of files) {
    const lines = fs.readFileSync(path.join(root, f), 'utf8').split('\n');
    lines.forEach((line, i) => { for (const m of line.matchAll(LITERAL)) hits.push(`${f}:${i + 1}: ${m[0]}`); });
  }
  return hits;
}

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const baseVersion = (v) => v.split(/[-+]/)[0];

// The CHANGELOG section for a version ("## [1.2.3]", "## 1.2.3", "## v1.2.3 - date", ...).
// A pre-release may be described under its final version's heading.
export function changelogSection(text, version) {
  for (const v of [...new Set([version, baseVersion(version)])]) {
    const re = new RegExp(`^##\\s+\\[?v?${escape(v)}\\]?(?![\\w.-])[^\\n]*\\n`, 'm');
    const m = re.exec(text);
    if (!m) continue;
    const rest = text.slice(m.index + m[0].length);
    const next = rest.search(/^##\s/m);
    return (next < 0 ? rest : rest.slice(0, next)).trim();
  }
  return null;
}

export function checkVersion({ root = ROOT, tag = null } = {}) {
  const problems = [];
  const version = readVersion(root);
  if (!SEMVER.test(version)) problems.push(`package.json version "${version}" is not semver`);
  const sources = [...walk('src', { root }), ...walk('bin', { root })].filter((f) => f.endsWith('.js'));
  for (const hit of findVersionLiterals(sources, { root })) problems.push(`version literal (read it from package.json): ${hit}`);
  if (tag !== null) {
    if (tag !== `v${version}`) problems.push(`tag ${tag} does not match package.json version ${version}`);
    let changelog = '';
    try { changelog = fs.readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8'); } catch {}
    if (!changelogSection(changelog, version)) problems.push(`CHANGELOG.md has no entry for ${version}`);
  }
  return problems;
}

if (isMain(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args.includes('--notes')) {
    const text = fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8');
    const section = changelogSection(text, readVersion());
    if (!section) { console.error(`CHANGELOG.md has no entry for ${readVersion()}`); process.exit(1); }
    console.log(section);
    process.exit(0);
  }
  const i = args.indexOf('--tag');
  const tag = i >= 0 ? args[i + 1] : process.env.GITHUB_REF_TYPE === 'tag' ? process.env.GITHUB_REF_NAME : null;
  process.exit(report(`version ${readVersion()}${tag ? ` (tag ${tag})` : ''}`, checkVersion({ tag })));
}
