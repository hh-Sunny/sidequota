// Fake Chromium debugger for process-level tests (TEST-PLAN INF-03). Zero dependencies:
// /json/version, /json/list and a minimal WebSocket endpoint (text frames, close, ping) on a
// loopback port. Every CDP message received is recorded; tests can push events (for example
// Runtime.bindingCalled) to the connected sessions. It is a test double only: it never talks to
// a real Codex or browser.
import { createHash } from 'node:crypto';
import http from 'node:http';

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

function encodeFrame(text, opcode = 0x1) {
  const body = Buffer.from(text);
  let head;
  if (body.length < 126) head = Buffer.from([0x80 | opcode, body.length]);
  else if (body.length < 65536) { head = Buffer.alloc(4); head[0] = 0x80 | opcode; head[1] = 126; head.writeUInt16BE(body.length, 2); }
  else { head = Buffer.alloc(10); head[0] = 0x80 | opcode; head[1] = 127; head.writeBigUInt64BE(BigInt(body.length), 2); }
  return Buffer.concat([head, body]);
}

// Parses complete client frames (always masked) from buf; returns { frames, rest }.
function decodeFrames(buf) {
  const frames = [];
  let off = 0;
  while (buf.length - off >= 2) {
    const b0 = buf[off], b1 = buf[off + 1];
    let len = b1 & 0x7f, p = off + 2;
    if (len === 126) { if (buf.length - p < 2) break; len = buf.readUInt16BE(p); p += 2; }
    else if (len === 127) { if (buf.length - p < 8) break; len = Number(buf.readBigUInt64BE(p)); p += 8; }
    const masked = (b1 & 0x80) !== 0;
    const maskLen = masked ? 4 : 0;
    if (buf.length - p < maskLen + len) break;
    const mask = masked ? buf.subarray(p, p + 4) : null;
    p += maskLen;
    const payload = Buffer.from(buf.subarray(p, p + len));
    if (mask) for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i % 4];
    frames.push({ fin: (b0 & 0x80) !== 0, opcode: b0 & 0x0f, payload });
    off = p + len;
  }
  return { frames, rest: buf.subarray(off) };
}

// targets: [{ id, title, url, type }]; answer(method, params, session) may return a result object.
export async function startFakeCdp({ targets = [], answer = () => undefined } = {}) {
  const messages = [];
  const sockets = new Set();
  const server = http.createServer((req, res) => {
    const { port } = server.address();
    if (req.url === '/json/version') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ Browser: 'FakeCdp/1.0', 'Protocol-Version': '1.3' }));
    } else if (req.url === '/json/list' || req.url === '/json') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(targets.map((t) => ({ type: 'page', ...t, webSocketDebuggerUrl: `ws://127.0.0.1:${port}/devtools/page/${t.id}` }))));
    } else { res.writeHead(404); res.end(); }
  });
  server.on('upgrade', (req, socket) => {
    const key = req.headers['sec-websocket-key'];
    const accept = createHash('sha1').update(key + GUID).digest('base64');
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    const session = { target: req.url.split('/').pop(), socket, send: (obj) => { try { socket.write(encodeFrame(JSON.stringify(obj))); } catch {} } };
    sockets.add(session);
    let buf = Buffer.alloc(0), parts = [];
    socket.on('data', (chunk) => {
      const { frames, rest } = decodeFrames(Buffer.concat([buf, chunk]));
      buf = Buffer.from(rest);
      for (const f of frames) {
        if (f.opcode === 0x8) { try { socket.write(encodeFrame('', 0x8)); } catch {} socket.end(); continue; }
        if (f.opcode === 0x9) { try { socket.write(encodeFrame(f.payload.toString(), 0xa)); } catch {} continue; }
        if (f.opcode === 0x1 || f.opcode === 0x0) {
          parts.push(f.payload);
          if (!f.fin) continue;
          const text = Buffer.concat(parts).toString('utf8');
          parts = [];
          let msg;
          try { msg = JSON.parse(text); } catch { continue; }
          messages.push({ target: session.target, ...msg });
          const result = answer(msg.method, msg.params || {}, session) ?? {};
          session.send({ id: msg.id, result });
        }
      }
    });
    socket.on('error', () => {});
    socket.on('close', () => sockets.delete(session));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    port: server.address().port,
    messages,
    // Sends a CDP event to every connected session.
    emit(method, params = {}) { for (const s of sockets) s.send({ method, params }); },
    sessions: () => sockets.size,
    async close() {
      for (const s of sockets) s.socket.destroy();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}
