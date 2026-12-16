'use strict';
const { Router } = require('express');
const { SPECS } = require('../data/specs');
const { runQuote } = require('../services/underwriting');
const { buildQuotePdf } = require('../services/pdf');

const r = Router();

function parse(body = {}) {
  const category = String(body.category || '');
  if (!Object.prototype.hasOwnProperty.call(SPECS, category)) return { error: 'Unknown insurance category.' };
  const quotes = {};
  if (body.quotes && typeof body.quotes === 'object') {
    Object.entries(body.quotes).slice(0, 60).forEach(([k, v]) => { const n = Number(v); if (Number.isFinite(n) && n > 0 && n < 1e10) quotes[String(k).slice(0, 120)] = n; });
  }
  return { input: { category, answers: body.answers || {}, levy: body.levy, quotes } };
}

r.post('/quote', (req, res) => {
  const { input, error } = parse(req.body);
  if (error) return res.status(400).json({ error });
  res.json(runQuote(input));
});

r.post('/quote/pdf', (req, res) => {
  const { input, error } = parse(req.body);
  if (error) return res.status(400).json({ error });
  const result = runQuote(input);
  const entry = result.results.find((x) => x.insurer === req.body.insurer);
  if (!entry) return res.status(400).json({ error: 'Choose an insurer from the results.' });
  const { doc, ref } = buildQuotePdf(result, entry, String(req.body.name || '').slice(0, 80));
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${ref}.pdf"`);
  doc.pipe(res);
});

module.exports = r;
