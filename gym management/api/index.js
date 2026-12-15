// Vercel serverless entry point. The Express app handles both /api routes
// and the static frontend (bundled via vercel.json includeFiles).
const { app } = require('../server');

module.exports = app;
