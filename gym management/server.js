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
const { startExpiryJob, runExpiryCheck } = require('./src/jobs/expiryJob');

const app = express();
const PORT = Number(process.env.PORT || 3000);

app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.use('/api/auth', authRoutes);
app.use('/api/packages', packageRoutes);
app.use('/api/customers', customerRoutes);
app.use('/api/owner', ownerRoutes);
app.use('/api/ai', aiRoutes);

app.get('/api/health', (req, res) => res.json({ ok: true, name: '365 FITNESS', time: new Date().toISOString() }));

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
    runExpiryCheck().catch((err) => console.error('[startup] Expiry check skipped:', err.message));
  });
}

start();
