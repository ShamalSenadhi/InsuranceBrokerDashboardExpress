'use strict';
const num = (v, d) => (Number.isFinite(Number(v)) && v !== undefined && v !== '' ? Number(v) : d);

module.exports = {
  isProd: process.env.NODE_ENV === 'production',
  port: num(process.env.PORT, 3000),
  llm: {
    // auto = try everything configured, in order: ollama -> anthropic -> groq -> gemini -> keyless pool
    provider: (process.env.LLM_PROVIDER || 'auto').toLowerCase(), // auto | ollama | anthropic | groq | gemini | pool | none
    ollamaHost: process.env.OLLAMA_HOST || (process.env.VERCEL ? '' : 'http://localhost:11434'),
    ollamaModel: process.env.OLLAMA_MODEL || 'qwen2.5:7b',
    ollamaTimeoutMs: num(process.env.OLLAMA_TIMEOUT_MS, 60000),
    anthropicKey: process.env.ANTHROPIC_API_KEY || '',
    anthropicModel: process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5',
    groqKey: process.env.GROQ_API_KEY || '',
    groqModel: process.env.GROQ_MODEL || 'llama-3.3-70b-versatile',
    geminiKey: process.env.GOOGLE_API_KEY || '',
    geminiModel: process.env.GEMINI_MODEL || 'gemini-2.0-flash',
    // Keyless pool (Node equivalent of freellmpool): OpenAI-compatible endpoints tried in order with failover.
    poolEnabled: (process.env.POOL || 'on').toLowerCase() !== 'off',
    poolEndpoints: process.env.POOL_ENDPOINTS || '', // JSON: [{"name":"X","url":"https://.../v1/chat/completions","model":"m","key":""}]
    timeoutMs: num(process.env.LLM_TIMEOUT_MS, 25000),
    maxTokens: num(process.env.LLM_MAX_TOKENS, 900),
  },
  embed: {
    // Must be the SAME model that built your FAISS index (ingest.py: paraphrase-multilingual-MiniLM-L12-v2).
    model: process.env.EMBED_MODEL || 'sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2',
    token: process.env.HF_TOKEN || '',
    url: process.env.EMBED_URL || '', // override: any endpoint accepting {"inputs":[text]} and returning [[...floats]]
    timeoutMs: num(process.env.EMBED_TIMEOUT_MS, 8000),
  },
  limits: {
    chatPerMinute: num(process.env.RATE_CHAT_PER_MIN, 12),
    apiPerMinute: num(process.env.RATE_API_PER_MIN, 120),
    maxMessageChars: 800,
    maxHistory: 8,
  },
};
