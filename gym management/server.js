const path = require('path');
const express = require('express');
const cors = require('cors');
const dotenv = require('dotenv');

dotenv.config();

const authRoutes = require('./src/routes/auth');
const packageRoutes = require('./src/routes/packages');
const customerRoutes = require('./src/routes/customers');
const ownerRoutes = require('./src/routes/owner');
const aiRoutes = require('./src/routes/ai');
const ensureSchema = require('./src/config/ensureSchema');
const { startExpiryJob, runDailyExpiryIfNeeded } = require('./src/jobs/expiryJob');

const app = express();
const PORT = Number(process.env.PORT || 3000);

// Render (and similar hosts) put the app behind a reverse proxy.
app.set('trust proxy', 1);
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// On free hosts the process may sleep through 00:00. Catch up once per day on
// the first API request after a wake-up. Database flags prevent duplicates.
app.use('/api', (req, res, next) => {
  runDailyExpiryIfNeeded();
  next();
});

app.use('/api/auth', authRoutes);
app.use('/api/packages', packageRoutes);
app.use('/api/customers', customerRoutes);
app.use('/api/owner', ownerRoutes);
app.use('/api/ai', aiRoutes);

app.get('/api/health', (req, res) => res.json({ ok: true, name: '365 FITNESS', time: new Date().toISOString() }));

// Optional external scheduler hook (for example cron-job.org) that can run the
// expiry check even when a free Render instance is asleep.
app.all('/api/cron/expiry', async (req, res) => {
  const secret = process.env.CRON_SECRET;
  if (!secret) return res.status(503).json({ error: 'CRON_SECRET is not configured' });
  const provided = req.get('x-cron-key') || req.query.key || '';
  if (provided !== secret) return res.status(401).json({ error: 'Unauthorized' });

  try {
    const result = await runDailyExpiryIfNeeded();
    if (!result) return res.json({ ok: true, skipped: true, message: 'Expiry check already ran today' });
    res.json({ ok: true, ...result });
  } catch (err) {
    console.error('[cron] Manual expiry check failed:', err.message);
    res.status(500).json({ error: 'Expiry check failed' });
  }
});

app.get('/api/public/stats', async (req, res) => {
  try {
    const pool = require('./src/config/db');
    const [[members]] = await pool.query('SELECT COUNT(*) AS total FROM customers');
    const [[trainers]] = await pool.query("SELECT COUNT(*) AS total FROM trainers WHERE status='approved'");
    res.json({ members: members.total || 0, trainers: trainers.total || 0, days: 365 });
  } catch {
    res.json({ members: 1, trainers: 3, days: 365 });
  }
});

app.use(express.static(path.join(__dirname, 'public')));
app.get('*', (req, res) => {
  if (req.path.startsWith('/api/')) return res.status(404).json({ error: 'Not found' });
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.use((err, req, res, next) => {
  console.error(err);
  res.status(err.status || 500).json({ error: err.message || 'Internal server error' });
});

async function start() {
  try {
    await ensureSchema();
  } catch (err) {
    console.error('[db] Schema check failed:', err.message);
  }

  app.listen(PORT, () => {
    console.log(`365 FITNESS server running at http://localhost:${PORT}`);
    startExpiryJob();
    runDailyExpiryIfNeeded();
  });
}

start();
