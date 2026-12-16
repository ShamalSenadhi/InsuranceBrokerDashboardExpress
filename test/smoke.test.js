'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
process.env.LLM_PROVIDER = 'none';
const app = require('../src/app');
const { SPECS } = require('../src/data/specs');

let server; let base;
before(async () => { await new Promise((r) => { server = app.listen(0, r); }); base = `http://127.0.0.1:${server.address().port}`; });
after(() => server.close());

const get = (p) => fetch(base + p).then(async (r) => ({ status: r.status, body: await r.json() }));
const post = (p, b) => fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) });

test('health + overview', async () => {
  const h = await get('/api/health');
  assert.equal(h.status, 200); assert.equal(h.body.ok, true);
  const o = await get('/api/overview');
  assert.ok(o.body.kpis.insurers > 20); assert.ok(o.body.ncb.length >= 2);
});

test('every spec class runs through the quote engine with defaults', async () => {
  for (const [name, s] of Object.entries(SPECS)) {
    const answers = Object.fromEntries(s.spec.map((f) => [f.k, f.d]));
    const res = await post('/api/quote', { category: name, answers, levy: 2.5 });
    const j = await res.json();
    assert.equal(res.status, 200, name);
    assert.ok(j.results.length > 0, `${name}: has insurers`);
    assert.ok(j.results.every((x) => Number.isFinite(x.premium.total)), `${name}: finite premiums`);
  }
});

test('rejects bad input and clamps hostile values', async () => {
  assert.equal((await post('/api/quote', { category: '__proto__' })).status, 400);
  const j = await (await post('/api/quote', { category: 'Motor', answers: { value: 9e99, dage: -5, vtype: 'Spaceship' } })).json();
  assert.equal(j.answers.value, 500000000); assert.equal(j.answers.dage, 18); assert.equal(j.answers.vtype, 'Car');
});

test('real quote overrides the placeholder', async () => {
  const base1 = await (await post('/api/quote', { category: 'Motor', answers: {} })).json();
  const name = base1.results[0].insurer;
  const j = await (await post('/api/quote', { category: 'Motor', answers: {}, quotes: { [name]: 123456 } })).json();
  const row = j.results.find((x) => x.insurer === name);
  assert.equal(row.premium.real, true); assert.equal(row.premium.total, 123456);
});

test('pdf export returns a PDF', async () => {
  const q = await (await post('/api/quote', { category: 'Motor', answers: {} })).json();
  const res = await post('/api/quote/pdf', { category: 'Motor', answers: {}, insurer: q.results[0].insurer, name: 'Test Customer' });
  assert.equal(res.status, 200); assert.match(res.headers.get('content-type'), /pdf/);
  const buf = Buffer.from(await res.arrayBuffer()); assert.equal(buf.subarray(0, 4).toString(), '%PDF'); assert.ok(buf.length > 2000);
});

test('chat falls back to retrieval without an API key', async () => {
  const res = await post('/api/chat', { messages: [{ role: 'user', content: 'motor insurance no claim bonus' }] });
  const j = await res.json();
  assert.equal(res.status, 200); assert.equal(j.mode, 'retrieval'); assert.ok(j.sources.length > 0);
  assert.equal((await post('/api/chat', { messages: [] })).status, 400);
});
