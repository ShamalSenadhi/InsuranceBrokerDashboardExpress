'use strict';
const { Router } = require('express');
const insurers = require('../data/insurers.json');
const { rows, VERIFIED, getv, same } = require('../services/facts');
const { publicSpecs, GROUPS, CATS_BY_GROUP } = require('../data/specs');
const llm = require('../services/llm');
const retrieval = require('../services/retrieval');

const r = Router();

r.get('/health', async (_req, res) => {
  const ai = await llm.info();
  res.json({
    ok: true, time: new Date().toISOString(), model: ai.label, provider: ai.provider, providers: ai.order,
    insurers: insurers.length, facts: rows.length, knowledgeChunks: retrieval.size,
    vector: { chunks: retrieval.chunks, vectors: retrieval.vectors, queryEmbedding: retrieval.vectorSearchReady() },
  });
});

r.get('/overview', async (_req, res) => {
  const ai = await llm.info();
  const byType = { general: 0, life: 0, 'general+life': 0 };
  insurers.forEach((i) => { byType[i.type] += 1; });
  const perInsurer = insurers
    .map((i) => ({ insurer: i.name, verified: rows.filter((f) => same(f.insurer, i.name) && f.origin === VERIFIED).length, auto: rows.filter((f) => same(f.insurer, i.name) && f.origin !== VERIFIED).length }))
    .filter((x) => x.verified + x.auto > 0).sort((a, b) => b.verified + b.auto - (a.verified + a.auto));
  const ncb = insurers.map((i) => ({ insurer: i.name, motor: getv(i.name, ['Motor'], 'ncb_max_pct'), health: getv(i.name, ['Health'], 'ncb_max_pct') })).filter((x) => x.motor != null || x.health != null);
  const topics = [...new Set(rows.map((f) => f.label))].length;
  const coverage = Math.round((perInsurer.length / insurers.length) * 100);
  res.json({
    kpis: { insurers: insurers.length, facts: rows.length, verified: rows.filter((f) => f.origin === VERIFIED).length, classes: Object.keys(publicSpecs()).length, topics, coverage, model: ai.label },
    byType, perInsurer, ncb,
    groups: Object.fromEntries(GROUPS.map((g) => [g, CATS_BY_GROUP[g]])),
  });
});

r.get('/insurers', (_req, res) => {
  res.json(insurers.map((i) => ({ ...i, facts: rows.filter((f) => same(f.insurer, i.name)).length })));
});

r.get('/facts', (_req, res) => res.json(rows.map(({ insurer, category, topic, label, value, snippet, source, origin }) => ({ insurer, category, topic, label, value, snippet, source, origin }))));

r.get('/specs', (_req, res) => res.json({ groups: Object.fromEntries(GROUPS.map((g) => [g, CATS_BY_GROUP[g]])), specs: publicSpecs() }));

module.exports = r;
