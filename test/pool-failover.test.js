'use strict';
// Keyless pool failover: Ollama unreachable -> pool endpoint #1 errors -> endpoint #2 answers. Embedding endpoint is down too.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { server, send, writeVectorData } = require('./helpers');

let bad; let good; let api; const calls = [];
before(async () => {
  bad = await server((_req, res) => { calls.push('bad'); send(res, 503, { error: 'overloaded' }); });
  good = await server((_req, res) => { calls.push('good'); send(res, 200, { choices: [{ message: { content: 'Try a term plan.\nBEST_INSURER: Union Assurance' } }] }); });
  process.env.OLLAMA_HOST = 'http://127.0.0.1:9'; // closed port
  process.env.LLM_PROVIDER = 'auto'; process.env.POOL = 'on';
  process.env.POOL_ENDPOINTS = JSON.stringify([{ name: 'bad', url: bad.url, model: 'm' }, { name: 'good', url: good.url, model: 'm' }]);
  process.env.EMBED_URL = 'http://127.0.0.1:9'; // dead -> must degrade to keyword search
  process.env.DATA_DIR = writeVectorData([{ kind: 'web', insurer: 'Union Assurance', source: 'https://union.example', text: 'term life' }]);
  await new Promise((r) => { api = require('../src/app').listen(0, r); });
});
after(() => { api.close(); bad.close(); good.close(); });

test('falls through ollama -> bad pool endpoint -> good pool endpoint, and degrades to keyword search', async () => {
  const res = await fetch(`http://127.0.0.1:${api.address().port}/api/chat`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ messages: [{ role: 'user', content: 'term life cover' }] }) });
  const j = await res.json();
  assert.equal(j.mode, 'ai'); assert.match(j.model, /Free pool/); assert.equal(j.bestInsurer?.name, 'Union Assurance');
  assert.equal(j.retrieval, 'keyword'); assert.deepEqual(calls, ['bad', 'good']);
});
