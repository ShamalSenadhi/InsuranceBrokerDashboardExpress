'use strict';
/**
 * Provider-agnostic chat completion over plain fetch (small, fast cold starts on Vercel).
 * Providers, tried in this order with automatic failover (like the original get_llm + freellmpool):
 *   ollama (local / remote host) -> anthropic -> groq -> gemini -> keyless free pool
 */
const cfg = require('../config').llm;
const { names } = require('./facts');

const SYSTEM = `You are a friendly assistant for a licensed Sri Lankan insurance broker. Use ONLY the SOURCES below.
Rules:
1. If the message is not about insurance or the sources do not cover it, say so in one sentence and ask what they want to insure.
2. If basics are missing (what to cover, who/what is covered, age or dependants, budget), ask at most 2 short questions. No recommendation yet.
3. Otherwise answer in EXACTLY this format, in simple words, under 150 words:
🏆 **Best pick: <product> - <insurer>** [n]
*<one short, catchy, friendly line>*
**Why it wins**
- <three short bullets tied to what the customer said>
**How the others compare**
| Option | Good for | Trade-off |
|---|---|---|
<2 or 3 rows: other products from the sources, with [n]>
**Check with your broker:** <one short line>
BEST_INSURER: <exact insurer name of the best pick>
4. Never invent products, prices or benefits. If something is not in the sources write 'not stated - broker to confirm'.
5. Reply in the customer's language (English, Sinhala or Tamil), but keep the BEST_INSURER line in English.`;

async function post(url, headers, body, timeoutMs = cfg.timeoutMs) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body), signal: ctl.signal });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(json.error?.message || (typeof json.error === 'string' ? json.error : '') || `HTTP ${res.status}`), { status: res.status });
    return json;
  } finally { clearTimeout(t); }
}

const openAiStyle = (url, key, model, system, msgs, extra = {}) => post(url, key ? { authorization: `Bearer ${key}` } : {},
  { model, temperature: 0, max_tokens: cfg.maxTokens, messages: [{ role: 'system', content: system }, ...msgs], ...extra }, cfg.timeoutMs)
  .then((j) => j.choices?.[0]?.message?.content || '');

function poolEndpoints() {
  if (cfg.poolEndpoints) { try { return JSON.parse(cfg.poolEndpoints); } catch { console.error('[llm] POOL_ENDPOINTS is not valid JSON - using defaults'); } }
  return [{ name: 'Pollinations', url: 'https://text.pollinations.ai/openai', model: 'openai' }];
}

/** Ordered list of providers that are configured (reachability is only discovered on use / info()). */
function candidates() {
  const want = cfg.provider; if (want === 'none') return [];
  const on = (n) => want === 'auto' || want === n;
  const list = [];
  if (on('ollama') && cfg.ollamaHost) {
    list.push({ name: 'ollama', label: `Ollama (${cfg.ollamaModel})`, probe: true,
      run: async (system, msgs) => (await post(`${cfg.ollamaHost}/api/chat`, {}, { model: cfg.ollamaModel, stream: false, messages: [{ role: 'system', content: system }, ...msgs], options: { temperature: 0, num_predict: cfg.maxTokens } }, cfg.ollamaTimeoutMs)).message?.content || '' });
  }
  if (on('anthropic') && cfg.anthropicKey) {
    list.push({ name: 'anthropic', label: `Claude (${cfg.anthropicModel})`,
      run: async (system, msgs) => ((await post('https://api.anthropic.com/v1/messages', { 'x-api-key': cfg.anthropicKey, 'anthropic-version': '2023-06-01' }, { model: cfg.anthropicModel, max_tokens: cfg.maxTokens, temperature: 0, system, messages: msgs })).content || []).filter((b) => b.type === 'text').map((b) => b.text).join('\n') });
  }
  if (on('groq') && cfg.groqKey) {
    list.push({ name: 'groq', label: `Groq (${cfg.groqModel})`, run: (system, msgs) => openAiStyle('https://api.groq.com/openai/v1/chat/completions', cfg.groqKey, cfg.groqModel, system, msgs) });
  }
  if (on('gemini') && cfg.geminiKey) {
    list.push({ name: 'gemini', label: `Gemini (${cfg.geminiModel})`,
      run: async (system, msgs) => {
        const j = await post(`https://generativelanguage.googleapis.com/v1beta/models/${cfg.geminiModel}:generateContent`, { 'x-goog-api-key': cfg.geminiKey },
          { systemInstruction: { parts: [{ text: system }] }, contents: msgs.map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })), generationConfig: { temperature: 0, maxOutputTokens: cfg.maxTokens } });
        return (j.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('');
      } });
  }
  if (on('pool') && cfg.poolEnabled) {
    list.push({ name: 'pool', label: 'Free pool (no key)',
      run: async (system, msgs) => {
        let lastErr;
        for (const e of poolEndpoints()) {
          try { const t = await openAiStyle(e.url, e.key, e.model, system, msgs); if (t.trim()) return t; } catch (err) { lastErr = err; console.error(`[llm] pool endpoint ${e.name || e.url} failed:`, err.message); }
        }
        throw lastErr || new Error('pool exhausted');
      } });
  }
  return list;
}

/** Async status used by /api/health: probes Ollama quickly so the badge reflects reality. */
async function info() {
  const list = candidates(); const reachable = [];
  for (const c of list) {
    if (c.probe) {
      try { const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 800); const r = await fetch(`${cfg.ollamaHost}/api/tags`, { signal: ctl.signal }); clearTimeout(t); if (!r.ok) continue; } catch { continue; }
    }
    reachable.push(c);
  }
  return { label: reachable[0]?.label || null, provider: reachable[0]?.name || null, order: reachable.map((c) => c.name) };
}

/** Try providers in order; returns { text, label }. Throws only if every provider failed. */
async function complete(history, context) {
  const system = `${SYSTEM}\n\nSOURCES:\n${context}`;
  const msgs = history.map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: m.content }));
  const errors = [];
  for (const c of candidates()) {
    try { const text = await c.run(system, msgs); if (text && text.trim()) return { text, label: c.label, provider: c.name }; errors.push(`${c.name}: empty reply`); } catch (e) { errors.push(`${c.name}: ${e.message}`); console.error(`[llm] ${c.name} failed:`, e.message); }
  }
  throw new Error(errors.length ? `All AI providers failed (${errors.join('; ')})` : 'No AI provider configured');
}

/** Split off the BEST_INSURER line and map it to a directory name. */
function parseReply(text) {
  const m = /BEST_INSURER:\s*(.+)/i.exec(text);
  if (!m) return { reply: text.trim(), best: null };
  const cand = m[1].trim().toLowerCase();
  const best = names.find((n) => n.toLowerCase().includes(cand) || cand.includes(n.toLowerCase())) || m[1].trim();
  return { reply: text.slice(0, m.index).trim(), best };
}

module.exports = { complete, parseReply, info, candidates };
