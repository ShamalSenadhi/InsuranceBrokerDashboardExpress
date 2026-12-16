'use strict';
/**
 * Hybrid retrieval over data that ships with the app:
 *  - the insurer directory, hand-verified facts, class-of-business notes (keyword search)
 *  - OPTIONAL crawled chunks exported from your FAISS index: src/data/chunks.json + vectors.bin (+ vectors.meta.json)
 *    -> semantic (cosine) search, fused with keyword search by Reciprocal Rank Fusion.
 * If vectors or the embedding endpoint are unavailable it silently degrades to keyword search.
 */
const fs = require('fs');
const path = require('path');
const insurers = require('../data/insurers.json');
const { rows: facts } = require('./facts');
const { SPECS } = require('../data/specs');
const embedder = require('./embedder');

const DATA = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
let chunks = [];
try { chunks = JSON.parse(fs.readFileSync(path.join(DATA, 'chunks.json'), 'utf8')); } catch { /* optional */ }

// ---- vectors (Float32, row-major, L2-normalised at export time) ----
let vec = null; let dim = 0;
try {
  const meta = JSON.parse(fs.readFileSync(path.join(DATA, 'vectors.meta.json'), 'utf8'));
  const buf = fs.readFileSync(path.join(DATA, 'vectors.bin'));
  const all = new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4);
  if (meta.count === chunks.length && all.length === meta.count * meta.dim) { vec = all; dim = meta.dim; } else console.warn('[retrieval] vectors.bin does not match chunks.json - vector search disabled');
} catch { /* optional */ }

const STOP = new Set('a an the and or of to in for on is are be i me my we you your do does what which with about need want get can how it at as by from that this have has'.split(' '));
const tok = (s) => String(s).toLowerCase().replace(/[^a-z0-9\u0D80-\u0DFF\u0B80-\u0BFF ]+/g, ' ').split(/\s+/).filter((w) => w && !STOP.has(w));
const pretty = (v) => (typeof v === 'number' ? v.toLocaleString('en-LK') : Array.isArray(v) ? JSON.stringify(v) : String(v));

const corpus = [];
insurers.forEach((i) => corpus.push({
  kind: 'directory', insurer: i.name, source: i.url, display: `${i.type.replace('+', ' + ')} insurer - ${i.url}`,
  text: `${i.name} is a ${i.type.replace('+', ' and ')} insurer in Sri Lanka. Website ${i.url}`,
}));
facts.forEach((f) => corpus.push({
  kind: 'fact', insurer: f.insurer, source: f.source, display: `${f.label}: ${pretty(f.value)}${f.snippet ? ` - ${f.snippet}` : ''}`,
  text: `${f.insurer} ${f.category} ${f.label}: ${JSON.stringify(f.value)}. ${f.snippet || ''} (${f.origin})`,
}));
Object.entries(SPECS).forEach(([name, s]) => corpus.push({
  kind: 'class', insurer: 'General guidance', source: '', display: `${name}: typical documents - ${s.docs}`,
  text: `${name} insurance. Typical documents: ${s.docs} Premium basis: ${s.unit}.`,
}));
chunks.forEach((c, vi) => corpus.push({ kind: c.kind || 'web', insurer: c.insurer, source: c.source, display: String(c.text || '').slice(0, 300), text: String(c.text || '').slice(0, 1200), vi }));

const docs = corpus.map((c, id) => ({ ...c, id, terms: tok(`${c.insurer} ${c.text}`) }));
const byVec = new Map(docs.filter((d) => d.vi !== undefined).map((d) => [d.vi, d]));
const df = new Map();
docs.forEach((d) => new Set(d.terms).forEach((t) => df.set(t, (df.get(t) || 0) + 1)));
const avgLen = docs.reduce((s, d) => s + d.terms.length, 0) / Math.max(1, docs.length);

function keywordRank(query, k) {
  const q = [...new Set(tok(query))]; const N = docs.length;
  return docs.map((d) => {
    const tf = new Map(); d.terms.forEach((t) => tf.set(t, (tf.get(t) || 0) + 1));
    let s = 0;
    q.forEach((t) => {
      const f = tf.get(t); if (!f) return;
      const idf = Math.log(1 + (N - (df.get(t) || 0) + 0.5) / ((df.get(t) || 0) + 0.5));
      s += idf * ((f * 2.2) / (f + 1.2 * (0.25 + 0.75 * (d.terms.length / avgLen))));
    });
    return { d, s };
  }).filter((x) => x.s > 0).sort((a, b) => b.s - a.s).slice(0, k).map((x) => x.d);
}

function vectorRank(qv, k) {
  if (!vec || qv.length !== dim) return [];
  const n = vec.length / dim; const scored = new Array(n);
  for (let i = 0; i < n; i++) { let s = 0; const o = i * dim; for (let j = 0; j < dim; j++) s += vec[o + j] * qv[j]; scored[i] = [i, s]; }
  return scored.sort((a, b) => b[1] - a[1]).slice(0, k).map(([i]) => byVec.get(i)).filter(Boolean);
}

/** @returns {Promise<{hits: object[], mode: 'hybrid'|'keyword'}>} */
async function search(query, k = 6) {
  const kw = keywordRank(query, 20);
  let sem = []; let mode = 'keyword';
  if (vec && embedder.available()) {
    try { sem = vectorRank(await embedder.embed(query), 20); mode = 'hybrid'; } catch (e) { console.error('[retrieval] embedding failed, keyword only:', e.message); }
  }
  const score = new Map(); // Reciprocal Rank Fusion
  [kw, sem].forEach((list) => list.forEach((d, r) => score.set(d.id, (score.get(d.id) || 0) + 1 / (60 + r))));
  const hits = [...score.entries()].sort((a, b) => b[1] - a[1]).slice(0, k).map(([id]) => {
    const d = docs[id]; return { kind: d.kind, insurer: d.insurer, source: d.source, text: d.text, display: d.display };
  });
  return { hits, mode };
}

module.exports = { search, size: docs.length, chunks: chunks.length, vectors: vec ? vec.length / dim : 0, vectorSearchReady: () => Boolean(vec) && embedder.available() };
