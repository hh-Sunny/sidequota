#!/usr/bin/env node
// Syntax check without dependencies (CI-03): `node --check` for every JavaScript file and
// `bash -n` for every shell script in the repository.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { ROOT, repoFiles, isMain, report } from './lib.js';

export function checkSyntax(files = repoFiles()) {
  const problems = [];
  for (const f of files) {
    const full = path.join(ROOT, f);
    let r = null;
    if (/\.(m?js)$/.test(f)) r = spawnSync(process.execPath, ['--check', full], { encoding: 'utf8' });
    else if (/\.sh$/.test(f)) r = spawnSync('/bin/bash', ['-n', full], { encoding: 'utf8' });
    if (r && r.status !== 0) problems.push(`${f}: ${(r.stderr || '').trim().split('\n').slice(0, 4).join(' | ')}`);
  }
  return problems;
}

if (isMain(import.meta.url)) process.exit(report('syntax (node --check, bash -n)', checkSyntax()));
