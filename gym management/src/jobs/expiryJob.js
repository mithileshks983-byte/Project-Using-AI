const cron = require('node-cron');
const pool = require('../config/db');
const { computeStatus, today } = require('../utils/helpers');
const { sendNotification, templates, wasDelivered } = require('../services/notificationService');

const APP_TIMEZONE = process.env.APP_TIMEZONE || 'Asia/Kolkata';

// Render's free tier sleeps when idle, so the in-process cron can be missed.
// These guards let the app catch up once per day on the first request after a
// wake-up. Expiry flags in the database keep notifications from duplicating.
let lastRunDate = null;
let currentRun = null;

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
  const todayDate = today();
  console.log(`[cron] Running membership expiry check for ${todayDate}`);
  const [customers] = await pool.query(
    `SELECT c.*, p.name AS packageName
     FROM customers c
     JOIN packages p ON p.id = c.package_id`
  );

  let updated = 0;
  let notified = 0;
  const tpl = templates();

  for (const c of customers) {
    const nextStatus = computeStatus(c.end_date, todayDate);
    if (nextStatus !== c.status) {
      await pool.query('UPDATE customers SET status = ? WHERE id = ?', [nextStatus, c.id]);
      updated++;
    }

    const daysLeft = Math.round(
      (new Date(c.end_date + 'T00:00:00Z') - new Date(todayDate + 'T00:00:00Z')) / 86400000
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
        await pool.query('UPDATE customers SET last_expiry_soon_notified_at = ? WHERE id = ?', [todayDate, c.id]);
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
        await pool.query('UPDATE customers SET last_expiry_notified_at = ? WHERE id = ?', [todayDate, c.id]);
        notified++;
      }
    }

    // One follow-up reminder after expiry (within 30 days), so members who
    // missed the expiry-day message still get nudged to renew.
    if (daysLeft <= -1 && daysLeft >= -30 && !c.last_expiry_expired_notified_at) {
      const delivered = await notifyCustomer(
        c,
        tpl.expiryExpired({
          fullName: c.full_name,
          packageName: c.packageName,
          endDate: c.end_date,
          daysSinceExpiry: Math.abs(daysLeft)
        })
      );
      if (delivered) {
        await pool.query('UPDATE customers SET last_expiry_expired_notified_at = ? WHERE id = ?', [todayDate, c.id]);
        notified++;
      }
    }
  }

  console.log(`[cron] Expiry check complete. Status updates: ${updated}, Notifications: ${notified}`);
  return { date: todayDate, checked: customers.length, updated, notified };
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
