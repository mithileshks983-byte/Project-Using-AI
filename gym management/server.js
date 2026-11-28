const path = require('path');
const express = require('express');
const cors = require('cors');
const dotenv = require('dotenv');

dotenv.config();

const authRoutes = require('./src/routes/auth');
const packageRoutes = require('./src/routes/packages');
const customerRoutes = require('./src/routes/customers');
const ownerRoutes = require('./src/routes/owner');
const customerPortalRoutes = require('./src/routes/customer');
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
app.use('/api/customer', customerPortalRoutes);

app.get('/api/health', (req, res) => res.json({ ok: true, time: new Date().toISOString() }));

app.use(express.static(path.join(__dirname, 'public')));
app.get('*', (req, res) => {
  if (req.path.startsWith('/api/')) return res.status(404).json({ error: 'Not found' });
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: err.message || 'Internal server error' });
});

app.listen(PORT, () => {
  console.log(`Gym Management server running at http://localhost:${PORT}`);
  startExpiryJob();
  // Optional startup check; logs errors but does not crash server if DB is unavailable.
  runExpiryCheck().catch((err) => console.error('[startup] Expiry check skipped:', err.message));
});

