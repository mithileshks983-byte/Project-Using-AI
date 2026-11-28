const cron = require('node-cron');
const pool = require('../config/db');
const { computeStatus } = require('../utils/helpers');
const { sendNotification, templates } = require('../services/notificationService');

async function runExpiryCheck() {
  const today = new Date().toISOString().slice(0, 10);
  console.log(`[cron] Running membership expiry check for ${today}`);
  const [customers] = await pool.query(
    `SELECT c.*, p.name AS packageName
     FROM customers c
     JOIN packages p ON p.id = c.package_id`
  );

  let updated = 0;
  for (const c of customers) {
    const nextStatus = computeStatus(c.end_date, today);
    if (nextStatus !== c.status) {
      await pool.query('UPDATE customers SET status = ? WHERE id = ?', [nextStatus, c.id]);
      updated++;
    }

    const daysLeft = Math.round((new Date(c.end_date + 'T00:00:00Z') - new Date(today + 'T00:00:00Z')) / 86400000);
    const tpl = templates();

    if (daysLeft === 3 && String(c.last_preexpiry_notified_at) !== today) {
      const msg = tpl.expiryIn3Days({ ...c, packageName: c.packageName });
      await sendNotification({ toEmail: c.email, toPhone: c.phone, ...msg });
      await pool.query('UPDATE customers SET last_preexpiry_notified_at = ? WHERE id = ?', [today, c.id]);
      console.log(`[cron] Pre-expiry notification sent to customer #${c.id}`);
    }

    if (daysLeft === 0 && String(c.last_expiry_notified_at) !== today) {
      const msg = tpl.expiryToday({ ...c, packageName: c.packageName });
      await sendNotification({ toEmail: c.email, toPhone: c.phone, ...msg });
      await pool.query('UPDATE customers SET last_expiry_notified_at = ? WHERE id = ?', [today, c.id]);
      console.log(`[cron] Expiry-day notification sent to customer #${c.id}`);
    }

    if (daysLeft < 0 && String(c.last_expiry_notified_at) !== today && c.status !== 'Expired') {
      // ensure expired customers also get a final expiry notification if missed
      const msg = tpl.expiryToday({ ...c, packageName: c.packageName });
      await sendNotification({ toEmail: c.email, toPhone: c.phone, ...msg });
      await pool.query('UPDATE customers SET last_expiry_notified_at = ? WHERE id = ?', [today, c.id]);
    }
  }

  console.log(`[cron] Expiry check complete. Status updates: ${updated}`);
  return { date: today, checked: customers.length, updated };
}

function startExpiryJob() {
  // Runs every day at 00:00 server time
  cron.schedule('0 0 * * *', () => {
    runExpiryCheck().catch((err) => console.error('[cron] Expiry job failed:', err));
  });
  console.log('[cron] Daily expiry job scheduled for 00:00');
}

module.exports = { startExpiryJob, runExpiryCheck };
