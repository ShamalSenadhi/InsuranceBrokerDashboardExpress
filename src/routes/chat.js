'use strict';
const { Router } = require('express');
const { limits } = require('../config');
const retrieval = require('../services/retrieval');
const llm = require('../services/llm');
const insurers = require('../data/insurers.json');

const r = Router();

r.post('/chat', async (req, res) => {
  const raw = Array.isArray(req.body?.messages) ? req.body.messages : [];
  const history = raw
    .filter((m) => m && ['user', 'assistant'].includes(m.role) && typeof m.content === 'string' && m.content.trim())
    .slice(-limits.maxHistory)
    .map((m) => ({ role: m.role, content: m.content.slice(0, limits.maxMessageChars) }));
  if (!history.length || history[history.length - 1].role !== 'user') return res.status(400).json({ error: 'Send at least one user message.' });

  const query = history.filter((m) => m.role === 'user').slice(-4).map((m) => m.content).join(' ');
  const { hits, mode: retrievalMode } = await retrieval.search(query, 8);
  const sources = hits.map((h, i) => ({ n: i + 1, insurer: h.insurer, kind: h.kind, source: h.source }));
  const context = hits.map((h, i) => `[${i + 1}] ${h.insurer} (${h.kind}) - ${h.text.slice(0, 700)}`).join('\n\n') || '(no matching sources)';

  try {
    const { text, label } = await llm.complete(history, context);
    const { reply, best } = llm.parseReply(text);
    const bestInsurer = best ? insurers.find((i) => i.name === best) || null : null;
    return res.json({ reply, best, bestInsurer, sources, mode: 'ai', model: label, retrieval: retrievalMode });
  } catch (e) {
    console.error('[chat] LLM error:', e.message); // fall through to retrieval-only answer
  }
  const lines = hits.filter((h) => h.kind !== 'class').slice(0, 4).map((h) => `**${h.insurer}** - ${h.display.slice(0, 280)}`);
  res.json({
    reply: lines.length
      ? `I couldn't reach an AI model, so here are the closest passages I have:\n\n${lines.join('\n\n')}`
      : 'I could not find anything matching that. Tell me what you want to insure (vehicle, health, life, travel or property).',
    best: null, bestInsurer: null, sources, mode: 'retrieval', model: null, retrieval: retrievalMode,
  });
});

module.exports = r;
