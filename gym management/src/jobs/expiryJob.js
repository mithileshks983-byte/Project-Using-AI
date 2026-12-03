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
  let notified = 0;
  const tpl = templates();

  for (const c of customers) {
    const nextStatus = computeStatus(c.end_date, today);
    if (nextStatus !== c.status) {
      await pool.query('UPDATE customers SET status = ? WHERE id = ?', [nextStatus, c.id]);
      updated++;
    }

    const daysLeft = Math.round((new Date(c.end_date + 'T00:00:00Z') - new Date(today + 'T00:00:00Z')) / 86400000);

    // Expiry-soon notification: 5 days before, including day 1-5 before expiry
    if (daysLeft >= 1 && daysLeft <= 5 && String(c.last_expiry_soon_notified_at) !== today) {
      await sendNotification({
        toEmail: c.email,
        toPhone: c.phone,
        ...tpl.expirySoon({ ...c, fullName: c.full_name, packageName: c.packageName, daysLeft })
      });
      await pool.query('UPDATE customers SET last_expiry_soon_notified_at = ? WHERE id = ?', [today, c.id]);
      notified++;
    }

    // Expiry day notification
    if (daysLeft === 0 && String(c.last_expiry_notified_at) !== today) {
      await sendNotification({
        toEmail: c.email,
        toPhone: c.phone,
        ...tpl.expiryToday({ ...c, fullName: c.full_name, packageName: c.packageName })
      });
      await pool.query('UPDATE customers SET last_expiry_notified_at = ? WHERE id = ?', [today, c.id]);
      notified++;
    }
  }

  console.log(`[cron] Expiry check complete. Status updates: ${updated}, Notifications: ${notified}`);
  return { date: today, checked: customers.length, updated, notified };
}

function startExpiryJob() {
  cron.schedule('0 0 * * *', () => {
    runExpiryCheck().catch((err) => console.error('[cron] Expiry job failed:', err));
  });
  console.log('[cron] Daily expiry job scheduled for 00:00');
}

module.exports = { startExpiryJob, runExpiryCheck };
