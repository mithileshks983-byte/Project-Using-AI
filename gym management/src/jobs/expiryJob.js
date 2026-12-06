const cron = require('node-cron');
const pool = require('../config/db');
const { computeStatus, today } = require('../utils/helpers');

const APP_TIMEZONE = process.env.APP_TIMEZONE || 'Asia/Kolkata';

// Render's free tier sleeps when idle, so the in-process cron can be missed.
// These guards let the app catch up once per day on the first request after a
// wake-up.
let lastRunDate = null;
let currentRun = null;

async function runExpiryCheck() {
  const todayDate = today();
  console.log(`[cron] Running membership expiry check for ${todayDate}`);
  const [customers] = await pool.query(
    `SELECT c.*, p.name AS packageName
     FROM customers c
     JOIN packages p ON p.id = c.package_id`
  );

  let updated = 0;

  for (const c of customers) {
    const nextStatus = computeStatus(c.end_date, todayDate);
    if (nextStatus !== c.status) {
      await pool.query('UPDATE customers SET status = ? WHERE id = ?', [nextStatus, c.id]);
      updated++;
    }
  }

  console.log(`[cron] Expiry check complete. Status updates: ${updated}`);
  return { date: todayDate, checked: customers.length, updated };
}

// Runs at most once per day per running process. Safe to call from middleware
// and from the external cron endpoint; concurrent callers share one run.
async function runDailyExpiryIfNeeded() {
  const todayDate = today();
  if (lastRunDate === todayDate) return null;
  if (currentRun) return currentRun;

  currentRun = (async () => {
    try {
      const result = await runExpiryCheck();
      lastRunDate = todayDate;
      return result;
    } catch (err) {
      console.error('[cron] Daily expiry check failed:', err.message);
      return null;
    } finally {
      currentRun = null;
    }
  })();

  return currentRun;
}

function startExpiryJob() {
  cron.schedule('0 0 * * *', () => {
    runExpiryCheck()
      .then(() => { lastRunDate = today(); })
      .catch((err) => console.error('[cron] Expiry job failed:', err));
  }, { timezone: APP_TIMEZONE });
  console.log(`[cron] Daily expiry job scheduled for 00:00 ${APP_TIMEZONE}`);
}

module.exports = { startExpiryJob, runExpiryCheck, runDailyExpiryIfNeeded };
