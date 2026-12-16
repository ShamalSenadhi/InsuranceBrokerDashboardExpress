'use strict';
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const DIM = 64;
const SYN = { vehicle: 'car', automobile: 'car', cover: 'protection' }; // pretend the model knows synonyms
/** Deterministic toy "embedding": hashed bag of (synonym-mapped) words, L2-normalised. */
function toyEmbed(text) {
  const v = new Array(DIM).fill(0);
  String(text).toLowerCase().split(/[^a-z]+/).filter(Boolean).forEach((w) => {
    w = SYN[w] || w; let h = 7; for (const c of w) h = (h * 31 + c.charCodeAt(0)) % DIM; v[h] += 1;
  });
  const n = Math.hypot(...v) || 1; return v.map((x) => x / n);
}

function server(handler) {
  return new Promise((resolve) => {
    const s = http.createServer((req, res) => {
      let b = ''; req.on('data', (d) => { b += d; });
      req.on('end', () => { let j = {}; try { j = JSON.parse(b); } catch { /* none */ } handler(req, res, j); });
    });
    s.listen(0, '127.0.0.1', () => resolve({ s, url: `http://127.0.0.1:${s.address().port}`, close: () => s.close() }));
  });
}
const send = (res, code, obj) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };

/** Writes chunks.json + vectors.bin + meta into a temp dir, exactly like scripts/export_chunks.py. */
function writeVectorData(chunks) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vec-'));
  fs.writeFileSync(path.join(dir, 'chunks.json'), JSON.stringify(chunks));
  fs.writeFileSync(path.join(dir, 'vectors.bin'), Buffer.from(new Float32Array(chunks.flatMap((c) => toyEmbed(c.text))).buffer));
  fs.writeFileSync(path.join(dir, 'vectors.meta.json'), JSON.stringify({ count: chunks.length, dim: DIM, model: 'toy' }));
  return dir;
}
module.exports = { server, send, toyEmbed, writeVectorData };
