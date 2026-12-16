'use strict';
/**
 * Query embedding for vector search. Vectors for the *chunks* are computed offline (scripts/export_chunks.py),
 * so at request time only the short user query is embedded - via a hosted endpoint (Hugging Face Inference API by default,
 * or any compatible server via EMBED_URL). The model MUST match the one that built the index.
 */
const cfg = require('../config').embed;

const url = () => cfg.url || (cfg.token ? `https://router.huggingface.co/hf-inference/models/${cfg.model}/pipeline/feature-extraction` : '');
const available = () => Boolean(url());

const memo = new Map();
const meanPool = (tokens) => tokens[0].map((_, i) => tokens.reduce((s, t) => s + t[i], 0) / tokens.length);
const normalize = (v) => { const n = Math.hypot(...v) || 1; return Float32Array.from(v, (x) => x / n); };

async function embed(text) {
  const key = text.slice(0, 400);
  if (memo.has(key)) return memo.get(key);
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), cfg.timeoutMs);
  try {
    const res = await fetch(url(), {
      method: 'POST', signal: ctl.signal,
      headers: { 'content-type': 'application/json', ...(cfg.token ? { authorization: `Bearer ${cfg.token}` } : {}) },
      body: JSON.stringify({ inputs: [key], options: { wait_for_model: true } }),
    });
    const j = await res.json().catch(() => null);
    if (!res.ok || !Array.isArray(j)) throw new Error(`embedding HTTP ${res.status}`);
    let v = j[0];
    if (Array.isArray(v[0])) v = meanPool(v); // token-level output -> mean pool
    const out = normalize(v);
    if (memo.size > 200) memo.delete(memo.keys().next().value);
    memo.set(key, out);
    return out;
  } finally { clearTimeout(t); }
}

module.exports = { embed, available };
