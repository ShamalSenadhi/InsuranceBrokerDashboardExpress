'use strict';
const path = require('path');
const express = require('express');
const helmet = require('helmet');
const compression = require('compression');
const rateLimit = require('express-rate-limit');
const cfg = require('./config');

const app = express();
app.set('trust proxy', 1); // Vercel sits behind a proxy: needed for correct client IPs in rate limiting
app.disable('x-powered-by');

app.use(helmet({
  contentSecurityPolicy: {
    useDefaults: false,
    directives: {
      'default-src': ["'self'"],
      'script-src': ["'self'"],
      'style-src': ["'self'", "'unsafe-inline'"],
      'img-src': ["'self'", 'data:'],
      'connect-src': ["'self'"],
      'frame-ancestors': ["'none'"],
      'base-uri': ["'self'"],
      'form-action': ["'self'"],
    },
  },
  crossOriginEmbedderPolicy: false,
}));
app.use(compression());
app.use(express.json({ limit: '100kb' }));

const json429 = (msg) => (_req, res) => res.status(429).json({ error: msg });
// NOTE: the default store is per serverless instance. For strict global limits use Upstash/Vercel KV as a store.
app.use('/api', rateLimit({ windowMs: 60_000, limit: cfg.limits.apiPerMinute, standardHeaders: 'draft-7', legacyHeaders: false, handler: json429('Too many requests - please slow down.') }));
app.use('/api/chat', rateLimit({ windowMs: 60_000, limit: cfg.limits.chatPerMinute, standardHeaders: 'draft-7', legacyHeaders: false, handler: json429('Chat limit reached - try again in a minute.') }));

app.use('/api', require('./routes/meta'));
app.use('/api', require('./routes/quote'));
app.use('/api', require('./routes/chat'));
app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found' }));

// Static + SPA fallback (on Vercel the CDN serves /public directly; this is for local & non-Vercel hosts)
app.use(express.static(path.join(__dirname, '..', 'public'), { maxAge: cfg.isProd ? '1h' : 0, etag: true }));
app.get('*', (_req, res) => res.sendFile(path.join(__dirname, '..', 'public', 'index.html')));

// eslint-disable-next-line no-unused-vars
app.use((err, _req, res, _next) => {
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON body.' });
  if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Request too large.' });
  console.error('[error]', err);
  res.status(500).json({ error: 'Something went wrong on our side.' });
});

module.exports = app;
