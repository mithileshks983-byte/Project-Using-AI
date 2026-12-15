require('dotenv').config();

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const pool = require('./src/config/db');
const { DEV_SECRET } = require('./src/middleware/auth');
const { startExpiryJob, stopExpiryJob, runExpiryJob } = require('./src/jobs/expiryJob');

const authRoutes = require('./src/routes/auth');
const packageRoutes = require('./src/routes/packages');
const customerRoutes = require('./src/routes/customers');
const ownerRoutes = require('./src/routes/owner');
const aiRoutes = require('./src/routes/ai');

const app = express();
const PORT = Number(process.env.PORT || 3000);
const PUBLIC_DIR =
  [
    path.join(__dirname, 'public'),
    path.join(process.cwd(), 'public'),
    path.join(__dirname, '..', 'public')
  ].find((dir) => fs.existsSync(path.join(dir, 'index.html'))) || path.join(__dirname, 'public');
const isProduction = process.env.NODE_ENV === 'production';

app.disable('x-powered-by');
app.set('trust proxy', 1);

// ── Security headers & CORS ──────────────────────────────────
app.use(
  helmet({
    contentSecurityPolicy: {
      useDefaults: true,
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
        imgSrc: ["'self'", 'data:', 'blob:', 'https://*.supabase.co'],
        connectSrc: ["'self'", 'https://*.supabase.co'],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
        upgradeInsecureRequests: isProduction ? [] : null
      }
    },
    crossOriginEmbedderPolicy: false,
    crossOriginResourcePolicy: { policy: 'cross-origin' }
  })
);

const allowedOrigins = String(process.env.CORS_ORIGIN || '')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

app.use(
  cors({
    origin(origin, callback) {
      // Same-origin requests and tools like curl have no Origin header.
      // If CORS_ORIGIN is blank, allow all origins (handy for local mobile testing).
      if (!origin || !allowedOrigins.length || allowedOrigins.includes(origin)) {
        return callback(null, true);
      }
      return callback(null, false);
    }
  })
);

app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));

// API responses contain session-scoped data and should never be cached.
app.use('/api', (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

// ── API routes ───────────────────────────────────────────────
app.use('/api/auth', authRoutes);
app.use('/api/packages', packageRoutes);
app.use('/api/customers', customerRoutes);
app.use('/api/owner', ownerRoutes);
app.use('/api/ai', aiRoutes);

app.get('/api/health', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    return res.json({
      ok: true,
      name: '365 FITNESS',
      database: 'connected',
      time: new Date().toISOString()
    });
  } catch (err) {
    return res.status(503).json({
      ok: false,
      name: '365 FITNESS',
      database: 'unavailable',
      error: 'Database connection failed.'
    });
  }
});

app.get('/api/public/stats', async (req, res, next) => {
  try {
    const { rows: [members] } = await pool.query('SELECT COUNT(*) AS total FROM customers');
    const { rows: [trainers] } = await pool.query(
      "SELECT COUNT(*) AS total FROM trainers WHERE status = 'approved'"
    );
    return res.json({
      members: Number(members.total || 0),
      trainers: Number(trainers.total || 0),
      days: 365
    });
  } catch (err) {
    return next(err);
  }
});

function timingSafeEqualText(a, b) {
  const left = Buffer.from(String(a || ''));
  const right = Buffer.from(String(b || ''));
  if (!left.length || left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
}

// External scheduler hook (Vercel Cron sends Authorization: Bearer <CRON_SECRET>;
// cron-job.org / GitHub Actions can use ?key= or x-cron-key). On long-running
// hosts the in-process 00:00 cron job also runs daily.
app.all('/api/cron/expiry', async (req, res) => {
  const secret = process.env.CRON_SECRET;
  if (!secret) return res.status(503).json({ error: 'CRON_SECRET is not configured.' });

  const authHeader = String(req.get('authorization') || '');
  const bearer = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
  const provided = String(req.get('x-cron-key') || req.query.key || bearer || '');
  if (!timingSafeEqualText(provided, secret)) {
    return res.status(401).json({ error: 'Unauthorized.' });
  }

  try {
    const result = await runExpiryJob();
    return res.json({ ok: true, ...result });
  } catch (err) {
    console.error('[cron] External expiry trigger failed:', err.message);
    return res.status(500).json({ error: 'Expiry check failed.' });
  }
});

// Unknown API routes should return JSON, never the SPA shell.
app.use('/api', (req, res) => {
  res.status(404).json({ error: 'API route not found.' });
});

// ── Static frontend ──────────────────────────────────────────
app.use(
  express.static(PUBLIC_DIR, {
    etag: true,
    maxAge: isProduction ? '1h' : 0,
    setHeaders(res, filePath) {
      if (filePath.endsWith('index.html')) res.setHeader('Cache-Control', 'no-cache');
    }
  })
);

// Missing static assets should be a real 404, not the SPA shell.
app.get(['/uploads/*', '/assets/*', '/css/*', '/js/*'], (req, res) => {
  res.status(404).type('text/plain').send('Not found');
});

// SPA fallback for non-API GET requests (only extension-less page routes).
app.get('*', (req, res, next) => {
  if (path.extname(req.path)) return next();
  return res.sendFile(path.join(PUBLIC_DIR, 'index.html'));
});

app.use((req, res) => {
  res.status(404).type('text/plain').send('Not found');
});

// ── Error handler ────────────────────────────────────────────
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);

  let status = Number(err.status || err.statusCode) || 500;
  let message = err.message || 'Internal server error.';

  if (err.name === 'MulterError') {
    if (err.code === 'LIMIT_FILE_SIZE') {
      status = 413;
      message = 'Photo is too large. Maximum size is 5 MB.';
    } else if (err.code === 'LIMIT_UNEXPECTED_FILE') {
      status = 400;
      message = "Only one photo can be uploaded in the 'photo' field.";
    } else {
      status = 400;
      message = 'Photo upload failed. Please try another image.';
    }
  } else if (err.type === 'entity.parse.failed') {
    status = 400;
    message = 'Invalid JSON body.';
  } else if (err.type === 'entity.too.large') {
    status = 413;
    message = 'Request body is too large.';
  } else if (err.code === '23505' || err.code === 'ER_DUP_ENTRY') {
    status = 409;
    message = 'A record with those details already exists.';
  } else if (err.code === '23503' || err.code === 'ER_NO_REFERENCED_ROW_2') {
    if (err.code === '23503' && /still referenced/i.test(String(err.detail || ''))) {
      status = 409;
      message = 'This record is still in use and cannot be deleted.';
    } else {
      status = 400;
      message = 'A related record does not exist.';
    }
  } else if (err.code === '23502' || err.code === '23514' || err.code === '22001' || err.code === '22P02') {
    status = 400;
    message = 'One of the values is invalid, too long or out of range.';
  } else if (err.code === 'ER_DATA_TOO_LONG' || err.code === 'ER_WARN_DATA_OUT_OF_RANGE') {
    status = 400;
    message = 'One of the values is too long or out of range.';
  } else if (err.code === 'ER_ROW_IS_REFERENCED_2') {
    status = 409;
    message = 'This record is still in use and cannot be deleted.';
  }

  if (status >= 500) {
    console.error('[server] Unhandled error:', err);
    message = 'Something went wrong on the server. Please try again.';
  }

  return res.status(status).json({
    error: message,
    ...(!isProduction && status >= 500 ? { detail: err.message } : {})
  });
});

// ── Startup (long-running hosts) ─────────────────────────────
function validateConfig() {
  const secret = process.env.JWT_SECRET || '';
  if (isProduction) {
    if (!secret || secret === DEV_SECRET || secret.length < 32) {
      console.error('[config] JWT_SECRET must be set to a unique value of at least 32 characters in production.');
      process.exit(1);
    }
    const hasDatabase = Boolean(
      process.env.DATABASE_URL ||
        process.env.POSTGRES_URL ||
        process.env.SUPABASE_DB_URL ||
        process.env.DB_HOST
    );
    if (!hasDatabase) {
      console.error('[config] Set DATABASE_URL (Supabase PostgreSQL connection string) before starting in production.');
      process.exit(1);
    }
  } else if (!secret || secret === DEV_SECRET) {
    console.warn('[config] JWT_SECRET is not set. Using the development secret — set a strong secret in .env.');
  }
}

function start() {
  validateConfig();

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`365 FITNESS server running at http://localhost:${PORT}`);
    console.log(`[cron] Timezone: ${process.env.APP_TIMEZONE || 'Asia/Kolkata'}`);
    if (!process.env.VERCEL) {
      startExpiryJob();

      // Catch-up run: if the server was offline at 00:00, process today's
      // statuses/reminders now. Notification date columns keep this idempotent.
      runExpiryJob()
        .then((result) => {
          console.log(
            `[expiry] Startup check (${result.date}): ${result.statusesUpdated} status row(s) refreshed, ` +
              `${result.expiringSoon.found} five-day reminder(s), ${result.expiresToday.found} expiry-day reminder(s).`
          );
        })
        .catch((err) => console.error('[expiry] Startup check failed:', err.message));
    }
  });

  const shutdown = (signal) => {
    console.log(`\n[server] ${signal} received, shutting down...`);
    stopExpiryJob();
    server.close(() => {
      pool.end().catch(() => {}).finally(() => process.exit(0));
    });
    setTimeout(() => process.exit(1), 8000).unref();
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  return server;
}

if (require.main === module) {
  start();
}

module.exports = { app, start, validateConfig };
