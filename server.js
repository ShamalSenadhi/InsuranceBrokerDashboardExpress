'use strict';
// Local / traditional hosting entry point. On Vercel, api/index.js is used instead.
const app = require('./src/app');
const { port } = require('./src/config');
app.listen(port, () => console.log(`Broker Advisor Dashboard -> http://localhost:${port}`));
