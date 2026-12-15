const TIMEZONE = () => process.env.APP_TIMEZONE || 'Asia/Kolkata';

/** Return YYYY-MM-DD for the given instant in the app timezone. */
function dateInTz(date = new Date(), timeZone = TIMEZONE()) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(date);
  const map = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${map.year}-${map.month}-${map.day}`;
}

function todayInTz(timeZone = TIMEZONE(), date = new Date()) {
  return dateInTz(date, timeZone);
}

/** Strictly validate a YYYY-MM-DD calendar date. */
function isValidDateString(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  if (year < 1900 || year > 2200 || month < 1 || month > 12 || day < 1) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

function dateToUtc(dateString) {
  const [year, month, day] = dateString.split('-').map(Number);
  return Date.UTC(year, month - 1, day);
}

function addDays(dateString, days) {
  const date = new Date(dateToUtc(dateString) + Number(days) * 86400000);
  return date.toISOString().slice(0, 10);
}

function diffDays(fromDate, toDate) {
  return Math.round((dateToUtc(toDate) - dateToUtc(fromDate)) / 86400000);
}

/**
 * Membership end date follows the seeded convention:
 * 2026-12-03 + 30 days = 2027-01-02.
 */
function membershipEndDate(startDate, durationDays) {
  return addDays(startDate, Number(durationDays));
}

/** Active > 5 days left; Expiring Soon 0-5 days left; Expired below zero. */
function computeStatus(endDate, today = todayInTz()) {
  const daysLeft = diffDays(today, endDate);
  if (daysLeft < 0) return 'Expired';
  if (daysLeft <= 5) return 'Expiring Soon';
  return 'Active';
}

function daysLeft(endDate, today = todayInTz()) {
  return diffDays(today, endDate);
}

function round2(value) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

/** Escape %, _ and \ so user search text is treated literally in LIKE. */
function escapeLike(value) {
  return String(value).replace(/[\\%_]/g, '\\$&');
}

function normalizePhone(value) {
  return String(value || '').trim().replace(/[\s\-().]/g, '');
}

function isValidPhone(value) {
  const phone = normalizePhone(value);
  if (!/^\+?\d{7,15}$/.test(phone)) return false;
  return true;
}

function isValidEmail(value) {
  const email = String(value || '').trim();
  if (email.length < 5 || email.length > 150) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
}

function normalizeEmail(value) {
  return String(value || '').trim().toLowerCase();
}

function toPositiveInt(value) {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  if (!Number.isInteger(number) || number <= 0) return null;
  return number;
}

function toAmount(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return null;
  return round2(number);
}

function monthKey(dateString) {
  return dateString.slice(0, 7);
}

/** Last `count` months ending with the month of `today`, oldest first. */
function lastMonths(today, count = 6) {
  const [year, month] = today.split('-').map(Number);
  const months = [];
  for (let i = count - 1; i >= 0; i -= 1) {
    const date = new Date(Date.UTC(year, month - 1 - i, 1));
    const key = `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
    months.push({
      key,
      label: date.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' }),
      fullLabel: date.toLocaleString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' })
    });
  }
  return months;
}

/** Keep stored status values aligned with today's date. */
async function refreshCustomerStatuses(db, today = todayInTz()) {
  const result = await db.query(
    `UPDATE customers
     SET status = CASE
       WHEN end_date < $1::date THEN 'Expired'
       WHEN end_date <= $1::date + 5 THEN 'Expiring Soon'
       ELSE 'Active'
     END
     WHERE status IS DISTINCT FROM (CASE
       WHEN end_date < $1::date THEN 'Expired'
       WHEN end_date <= $1::date + 5 THEN 'Expiring Soon'
       ELSE 'Active'
     END)`,
    [today]
  );
  return result.rowCount || 0;
}

function statusFromRow(row, today = todayInTz()) {
  return computeStatus(String(row.end_date).slice(0, 10), today);
}

function publicUser(user) {
  if (!user) return null;
  if (user.role === 'owner') {
    return { id: user.id, role: 'owner', name: user.name, email: user.email };
  }
  return {
    id: user.id,
    role: 'trainer',
    name: user.name,
    email: user.email,
    phone: user.phone,
    employee_id: user.employee_id,
    status: user.status
  };
}

module.exports = {
  TODAY_TZ: TIMEZONE,
  dateInTz,
  todayInTz,
  isValidDateString,
  addDays,
  diffDays,
  membershipEndDate,
  computeStatus,
  daysLeft,
  round2,
  escapeLike,
  normalizePhone,
  isValidPhone,
  isValidEmail,
  normalizeEmail,
  toPositiveInt,
  toAmount,
  monthKey,
  lastMonths,
  refreshCustomerStatuses,
  statusFromRow,
  publicUser
};
