# Broker Advisor Dashboard (Express.js + Vercel)

Port of the Streamlit *InsuranceBrokerBot* to a deployable Express app with a custom dashboard:
**Overview · AI Advisor · Quote Studio (8 classes, PDF export) · Insurer Directory · Policy Terms Explorer**.
No build step, no front-end framework, strict CSP, dark mode, mobile-ready.

## Run locally
```bash
npm install
cp .env.example .env      # optional: add ANTHROPIC_API_KEY or GROQ_API_KEY
npm run dev               # http://localhost:3000
npm test                  # API smoke tests
```

## Deploy to Vercel
```bash
npm i -g vercel
vercel            # first deploy (preview)
vercel --prod
```
Or push to GitHub and import the repo at vercel.com/new (no framework preset needed).
Then add env vars in **Project → Settings → Environment Variables**: `ANTHROPIC_API_KEY` (or `GROQ_API_KEY`), optionally `ANTHROPIC_MODEL`.
Static files in `public/` are served by Vercel's CDN; `/api/*` is routed to `api/index.js` (the Express app) by `vercel.json`.

## Structure
```
api/index.js            Vercel entry (exports the Express app)
server.js               local entry
src/app.js              helmet CSP, compression, rate limits, routes
src/routes/             meta (overview/insurers/facts/specs), quote (+PDF), chat
src/services/           underwriting engine, facts, retrieval, LLM, PDF
src/data/               insurers.json, facts.json, specs.js (forms + risk indicators)
public/                 SPA (index.html, app.js, styles.css)
```

## Chat engine (what carried over from the Streamlit app)

**Providers - tried in order, with automatic failover:** Ollama → Anthropic → Groq → Gemini → keyless free pool (`LLM_PROVIDER=ollama|anthropic|groq|gemini|pool` forces one).
- **Ollama** works as before locally (`OLLAMA_HOST` defaults to `http://localhost:11434`; run `ollama serve`). A Vercel function cannot see your laptop, so on Vercel set `OLLAMA_HOST` to a reachable host or tunnel, or just leave it out.
- **Keyless pool** is a Node re-implementation of the `freellmpool` idea (the Python package can't run on Vercel): OpenAI-compatible free endpoints tried in order. The default is Pollinations; add more through `POOL_ENDPOINTS`. Free endpoints change and rate-limit, so treat this as a demo fallback.

**Vector search - hybrid (semantic + keyword, fused with Reciprocal Rank Fusion):**
1. In your old project: `python ingest.py` (as before), then
   `python /path/to/insurance-broker-dashboard/scripts/export_chunks.py /path/to/insurance-broker-dashboard/src/data`
   This writes `chunks.json`, `vectors.bin` (float32, normalised) and `vectors.meta.json` from the FAISS index.
2. Commit those three files (≈4.6 MB per 3,000 chunks).
3. Set `HF_TOKEN` (free Hugging Face token) in Vercel. Only the user's short *query* is embedded at request time, using the same multilingual MiniLM model that built the index, so Sinhala/Tamil questions still match. Or set `EMBED_URL` to your own endpoint.
If vectors or the embedding call are missing/failing, chat silently falls back to keyword search; the Sources panel and the About page show which mode is active.

**Still different from Streamlit:** crawling (`ingest.py`) stays an offline step; torch/FAISS aren't used at runtime.

## Other notes
- **Quote Studio** covers Motor, Health, Life-Term, Life-Endowment, Critical Illness, Personal Accident, Travel, Home & Fire. The other 12 classes in `uwspec.py` are not ported yet - add them in `src/data/specs.js` with the same `mk({...})` pattern.
- Your README says 29 insurers; `insurers.yaml` has 26, and only 17 verified facts exist (Allianz, NITF). Coverage is shown honestly on the Overview page.
- Premiums are placeholders unless you type a real quote.

## Testing
`npm test` runs 11 tests, including mock-server tests for Ollama, hybrid vector retrieval (a hit found with zero keyword overlap) and provider failover. **Not tested against live services:** the real Hugging Face endpoint, Gemini, and the default Pollinations pool endpoint (the build sandbox had no access to them), so verify those once with your own keys after deploying.

## Production notes
- Rate limiting is per serverless instance; use Upstash/Vercel KV as the store for strict global limits.
- Function `maxDuration` is 30 s (see `vercel.json`) - check your plan's limit.
- Quote answers are never stored or sent to the LLM; only typed chat text is.
