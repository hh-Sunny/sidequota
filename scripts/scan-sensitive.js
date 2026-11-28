#!/usr/bin/env node
// Sensitive content scan (M11, CI-04) over every tracked (and untracked, not ignored) text file:
// - absolute paths into a home or temporary folder (documents use ~ instead);
// - words from the maintainer's private list, which is NOT stored in the repository:
//   environment variable SENSITIVE_WORDS (comma or newline separated; a CI secret) and/or a
//   local, git-ignored file .sensitive-words (one word per line). Matches are reported by
//   file and line only, never echoing the word itself (CI logs may be public).
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, repoFiles, isMain, report } from './lib.js';

const ABSOLUTE = [
  { name: 'home folder path', re: /(?<![\w.~-])\/(?:Users|home)\/(?!Shared\/)[A-Za-z0-9._-]+\//g },
  { name: 'temporary folder path', re: /(?<![\w.~-])\/(?:private\/)?(?:tmp|var\/folders)\/[A-Za-z0-9._-]/g },
];
const BINARY = /\.(png|gif|jpe?g|ico|icns|tgz|gz|zip|pdf|woff2?)$/i;

// Lines starting with # are comments in both sources. They are dropped before the secret is split
// on commas, so a comment that contains a comma never turns into a word.
const wordLines = (text) => String(text || '').split('\n').filter((l) => !l.trim().startsWith('#'));

export function loadWords({ env = process.env, root = ROOT } = {}) {
  const words = wordLines(env.SENSITIVE_WORDS).flatMap((l) => l.split(','));
  try { words.push(...wordLines(fs.readFileSync(path.join(root, '.sensitive-words'), 'utf8'))); } catch {}
  return [...new Set(words.map((w) => w.trim().toLowerCase()).filter(Boolean))];
}

export function scanText(file, text, words = []) {
  const problems = [];
  text.split('\n').forEach((line, i) => {
    for (const { name, re } of ABSOLUTE) if (line.match(re)) problems.push(`${file}:${i + 1}: ${name}`);
    const lower = line.toLowerCase();
    words.forEach((w, n) => { if (lower.includes(w)) problems.push(`${file}:${i + 1}: private word #${n + 1}`); });
  });
  return problems;
}

export function scanRepo({ root = ROOT, files = repoFiles({ root }), words = loadWords({ root }) } = {}) {
  const problems = [];
  for (const f of files) {
    if (BINARY.test(f) || f === '.sensitive-words') continue;
    let text;
    try { text = fs.readFileSync(path.join(root, f), 'utf8'); } catch { continue; }
    if (text.includes('\0')) continue;
    problems.push(...scanText(f, text, words));
  }
  return problems;
}

if (isMain(import.meta.url)) {
  const words = loadWords();
  process.exit(report(`sensitive content (${words.length} private word(s) loaded)`, scanRepo({ words })));
}
