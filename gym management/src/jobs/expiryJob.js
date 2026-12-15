const cron = require('node-cron');
const pool = require('../config/db');
const notificationService = require('../services/notificationService');
const {
  todayInTz,
  addDays,
  isValidDateString,
  refreshCustomerStatuses
} = require('../utils/helpers');

let scheduledTask = null;

async function processReminders(rows, daysBefore, flagColumn, today) {
  const results = [];
  for (const row of rows) {
    const outcome = await notificationService.sendExpiryReminder({
      customer: row,
      daysBefore,
      endDate: String(row.end_date).slice(0, 10)
    });

    // Mark the attempt for today. This keeps the job idempotent when the
    // server restarts, the startup catch-up runs, or an external cron fires.
    await pool.query(`UPDATE customers SET ${flagColumn} = $1::date WHERE id = $2`, [today, row.id]);

    results.push({
      customerId: row.id,
      customer: row.full_name,
      endDate: String(row.end_date).slice(0, 10),
      sent: outcome.sent,
      failed: outcome.failed,
      channels: outcome.channels
    });
  }
  return results;
}

/**
 * Daily expiry job:
 *  1. Recalculate every client's status against the app timezone date.
 *  2. Remind members whose package expires in exactly 5 days.
 *  3. Remind members whose package expires today.
 *
 * Notification columns prevent the same reminder from being sent twice.
 */
async function runExpiryJob(options = {}) {
  const today = options.today && isValidDateString(options.today)
    ? options.today
    : todayInTz();

  const statusesUpdated = await refreshCustomerStatuses(pool, today);

  const soonDate = addDays(today, 5);
  const { rows: soonRows } = await pool.query(
    `SELECT c.id, c.full_name, c.email, c.phone, c.end_date, p.name AS package_name
     FROM customers c
     JOIN packages p ON p.id = c.package_id
     WHERE c.end_date = $1::date
       AND (c.last_expiry_soon_notified_at IS NULL OR c.last_expiry_soon_notified_at <> $2::date)
     ORDER BY c.id ASC`,
    [soonDate, today]
  );

  const { rows: expiryRows } = await pool.query(
    `SELECT c.id, c.full_name, c.email, c.phone, c.end_date, p.name AS package_name
     FROM customers c
     JOIN packages p ON p.id = c.package_id
     WHERE c.end_date = $1::date
       AND (c.last_expiry_day_notified_at IS NULL OR c.last_expiry_day_notified_at <> $2::date)
     ORDER BY c.id ASC`,
    [today, today]
  );

  const expiringSoon = await processReminders(
    soonRows,
    5,
    'last_expiry_soon_notified_at',
    today
  );
  const expiresToday = await processReminders(
    expiryRows,
    0,
    'last_expiry_day_notified_at',
    today
  );

  const all = [...expiringSoon, ...expiresToday];
  return {
    date: today,
    statusesUpdated,
    expiringSoon: { found: soonRows.length, results: expiringSoon },
    expiresToday: { found: expiryRows.length, results: expiresToday },
    notificationsSent: all.reduce((sum, item) => sum + item.sent, 0),
    notificationsFailed: all.reduce((sum, item) => sum + item.failed, 0)
  };
}

/** Schedule the job for 00:00 every day in APP_TIMEZONE (skipped on serverless hosts). */
function startExpiryJob() {
  if (scheduledTask) return scheduledTask;
  if (process.env.VERCEL) return null;
  const timezone = process.env.APP_TIMEZONE || 'Asia/Kolkata';

  scheduledTask = cron.schedule(
    '0 0 * * *',
    () => {
      runExpiryJob()
        .then((result) => {
          console.log(
            `[cron] ${result.date} expiry check: ${result.expiringSoon.found} five-day reminder(s), ` +
              `${result.expiresToday.found} expiry-day reminder(s), ` +
              `${result.notificationsSent} sent, ${result.notificationsFailed} failed.`
          );
        })
        .catch((err) => console.error('[cron] Expiry job failed:', err.message));
    },
    { timezone }
  );

  console.log(`[cron] Expiry job scheduled daily at 00:00 (${timezone}).`);
  return scheduledTask;
}

function stopExpiryJob() {
  if (scheduledTask) {
    scheduledTask.stop();
    scheduledTask = null;
  }
}

module.exports = { runExpiryJob, startExpiryJob, stopExpiryJob };
