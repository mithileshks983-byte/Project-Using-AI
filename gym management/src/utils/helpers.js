function asyncHandler(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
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

module.exports = { asyncHandler, toDateOnly, addDays, daysBetween, computeStatus, generateOtp };
