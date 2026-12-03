const cron = require('node-cron');
const pool = require('../config/db');
const { computeStatus } = require('../utils/helpers');
const { sendNotification, templates, wasDelivered } = require('../services/notificationService');

async function notifyCustomer(customer, payload) {
  try {
    const results = await sendNotification({
      toEmail: customer.email,
      toPhone: customer.phone,
      channels: ['whatsapp', 'sms', 'email'],
      ...payload
    });
    return wasDelivered(results);
  } catch (err) {
    console.error(`[cron] Notification failed for customer #${customer.id}:`, err.message);
    return false;
  }
}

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

    const daysLeft = Math.round(
      (new Date(c.end_date + 'T00:00:00Z') - new Date(today + 'T00:00:00Z')) / 86400000
    );

    // Reminder once during the 5 days before expiry. Sends on the first
    // check in that window, so a missed day still gets a reminder.
    if (daysLeft >= 1 && daysLeft <= 5 && !c.last_expiry_soon_notified_at) {
      const delivered = await notifyCustomer(
        c,
        tpl.expirySoon({
          fullName: c.full_name,
          packageName: c.packageName,
          endDate: c.end_date,
          daysLeft
        })
      );
      if (delivered) {
        await pool.query('UPDATE customers SET last_expiry_soon_notified_at = ? WHERE id = ?', [today, c.id]);
        notified++;
      }
    }

    // Reminder on the expiry day (sent once).
    if (daysLeft === 0 && !c.last_expiry_notified_at) {
      const delivered = await notifyCustomer(
        c,
        tpl.expiryToday({
          fullName: c.full_name,
          packageName: c.packageName,
          endDate: c.end_date
        })
      );
      if (delivered) {
        await pool.query('UPDATE customers SET last_expiry_notified_at = ? WHERE id = ?', [today, c.id]);
        notified++;
      }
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
