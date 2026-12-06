const pool = require('../config/db');

function asyncHandler(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}

// The gym runs on IST. Hosted servers (Render) run in UTC, so use an explicit
// timezone instead of the server clock when deciding "today".
const APP_TIMEZONE = process.env.APP_TIMEZONE || 'Asia/Kolkata';

function today() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: APP_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date());
}

function toDateOnly(value) {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 10);
}

function addDays(dateStr, days) {
  const d = new Date(dateStr + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + Number(days));
  return d.toISOString().slice(0, 10);
}

function daysBetween(fromDateStr, toDateStr) {
  const a = new Date(fromDateStr + 'T00:00:00Z');
  const b = new Date(toDateStr + 'T00:00:00Z');
  return Math.round((b - a) / 86400000);
}

function computeStatus(endDateStr, todayStr) {
  const diff = daysBetween(todayStr, endDateStr);
  if (diff < 0) return 'Expired';
  if (diff <= 3) return 'Expiring Soon';
  return 'Active';
}

function generateOtp() {
  return String(Math.floor(100000 + Math.random() * 900000));
}

async function logActivity({ actorType, actorId, action, entityType, entityId, details }) {
  try {
    await pool.query(
      `INSERT INTO activity_log (actor_type, actor_id, action, entity_type, entity_id, details)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [actorType, actorId, action, entityType, entityId == null ? null : Number(entityId),
        details ? JSON.stringify(details) : null]
    );
  } catch (err) {
    console.warn('[activity] log failed:', err.message);
  }
}

module.exports = { asyncHandler, today, toDateOnly, addDays, daysBetween, computeStatus, generateOtp, logActivity };
