'use strict';
// Ollama provider + hybrid vector retrieval, against mock servers. Env must be set BEFORE the app is required.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { server, send, toyEmbed, writeVectorData } = require('./helpers');

let ollama; let embed; let app; let api; let seenSystem = '';
before(async () => {
  ollama = await server((req, res, body) => {
    if (req.url === '/api/tags') return send(res, 200, { models: [] });
    seenSystem = body.messages[0].content;
    return send(res, 200, { message: { content: '🏆 **Best pick: Health Plan - HNB Assurance** [1]\n\nBEST_INSURER: HNB Assurance' } });
  });
  embed = await server((_req, res, body) => send(res, 200, [toyEmbed(body.inputs[0])]));
  process.env.OLLAMA_HOST = ollama.url; process.env.POOL = 'off'; process.env.LLM_PROVIDER = 'auto';
  process.env.EMBED_URL = embed.url;
  process.env.DATA_DIR = writeVectorData([
    { kind: 'web', insurer: 'HNB Assurance', source: 'https://hnb.example/car-protection', text: 'car protection plan for your automobile' },
    { kind: 'web', insurer: 'Union Assurance', source: 'https://union.example/life', text: 'term life riders and endowment savings' },
  ]);
  app = require('../src/app'); await new Promise((r) => { api = app.listen(0, r); });
});
after(() => { api.close(); ollama.close(); embed.close(); });
const base = () => `http://127.0.0.1:${api.address().port}`;
const post = (p, b) => fetch(base() + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }).then((r) => r.json());

test('health reports Ollama and vector search readiness', async () => {
  const h = await (await fetch(`${base()}/api/health`)).json();
  assert.match(h.model, /Ollama/); assert.equal(h.vector.vectors, 2); assert.equal(h.vector.queryEmbedding, true);
});

test('semantic hit with ZERO keyword overlap is found via vectors (hybrid)', async () => {
  // "vehicle" shares no token with the chunk text, but the toy model maps vehicle~car, so only vectors can find it.
  const j = await post('/api/chat', { messages: [{ role: 'user', content: 'vehicle cover' }] });
  assert.equal(j.retrieval, 'hybrid');
  assert.ok(j.sources.some((s) => s.source === 'https://hnb.example/car-protection'), 'vector hit present in sources');
  assert.match(seenSystem, /car protection plan/);
});

test('Ollama answer is parsed and best insurer resolved', async () => {
  const j = await post('/api/chat', { messages: [{ role: 'user', content: 'family health cover please' }] });
  assert.equal(j.mode, 'ai'); assert.match(j.model, /Ollama/); assert.equal(j.bestInsurer?.name, 'HNB Assurance');
  assert.ok(!j.reply.includes('BEST_INSURER'));
});
