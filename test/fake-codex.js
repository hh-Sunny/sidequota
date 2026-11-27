#!/usr/bin/env node
// Fake `codex app-server` for tests. FAKE_MODE selects a behaviour:
//   (unset)          normal: initialize, read, one push
//   close-stdin      closes its stdin after initialize but stays alive (EPIPE on the next write)
//   exit-after-init  exits right after answering initialize (later requests are never answered)
//   request-then-exit  sends a server-initiated request, then exits immediately
//   hang             never answers account/rateLimits/read
// FAKE_FAIL_FILE: when the file contains "1", reads fail with an error response.
// FAKE_INIT_FILE: the initialize params are written there (JSON).
// FAKE_COUNT_FILE: one line is appended per account/rateLimits/read request received.
import fs from 'node:fs';
import readline from 'node:readline';

const mode = process.env.FAKE_MODE || '';
const out = (m) => process.stdout.write(JSON.stringify(m) + '\n');
const rl = readline.createInterface({ input: process.stdin });
rl.on('line', (l) => {
  const m = JSON.parse(l);
  if (m.method === 'initialize') {
    if (process.env.FAKE_INIT_FILE) fs.writeFileSync(process.env.FAKE_INIT_FILE, JSON.stringify(m.params));
    out({ id: m.id, result: { userAgent: 'fake' } });
    if (mode === 'close-stdin') {
      // Close fd 0 itself (destroying the stream alone keeps the pipe open) so the parent's next write fails with EPIPE.
      rl.close(); process.stdin.destroy(); try { fs.closeSync(0); } catch {}
      setInterval(() => {}, 1000);
    }
    if (mode === 'exit-after-init') setTimeout(() => process.exit(0), 10);
    if (mode === 'request-then-exit') { out({ id: 'srv-1', method: 'item/approval/request', params: {} }); process.exit(0); }
    return;
  }
  if (m.method === 'account/rateLimits/read' && process.env.FAKE_COUNT_FILE) fs.appendFileSync(process.env.FAKE_COUNT_FILE, 'read\n');
  if (m.method === 'account/rateLimits/read' && (mode === 'hang' || mode === 'exit-after-init')) return;
  if (m.method === 'account/rateLimits/read' && process.env.FAKE_FAIL_FILE && fs.existsSync(process.env.FAKE_FAIL_FILE)
      && fs.readFileSync(process.env.FAKE_FAIL_FILE, 'utf8').trim() === '1') {
    out({ id: m.id, error: { code: -1, message: 'failed to fetch codex rate limits: error sending request' } });
    return;
  }
  if (m.method === 'account/rateLimits/read') {
    out({ id: m.id, result: { rateLimits: {
      primary: { usedPercent: 15, windowDurationMins: 300, resetsAt: 1793809099 },
      secondary: { usedPercent: 54, windowDurationMins: 10080, resetsAt: 1793896079 },
      planType: 'plus' } } });
    out({ method: 'account/rateLimits/updated', params: { rateLimits: { primary: { usedPercent: 16, windowDurationMins: 300, resetsAt: 1793809099 } } } });
  }
});
