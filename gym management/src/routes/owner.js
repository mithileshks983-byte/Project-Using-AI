const express = require('express');
const bcrypt = require('bcryptjs');
const pool = require('../config/db');
const { authenticate, requireOwner, asyncHandler } = require('../middleware/auth');
const customerRoutes = require('./customers');
const {
  todayInTz,
  computeStatus,
  daysLeft,
  lastMonths,
  round2,
  escapeLike,
  normalizePhone,
  isValidPhone,
  isValidEmail,
  normalizeEmail,
  isValidDateString,
  toPositiveInt,
  refreshCustomerStatuses
} = require('../utils/helpers');

const router = express.Router();

const TRAINER_STATUSES = ['pending', 'approved', 'rejected'];
const PAYMENT_TYPES = ['New', 'Renewal', 'Upgrade', 'Other'];
const BCRYPT_ROUNDS = 10;

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function parseId(value) {
  const number = Number(value);
  return Number.isInteger(number) && number > 0 ? number : null;
}

function emptyToNull(value) {
  const text = String(value ?? '').trim();
  return text ? text : null;
}

function appTimezone() {
  return process.env.APP_TIMEZONE || 'Asia/Kolkata';
}

router.use(authenticate, requireOwner);

// ── Dashboard stats ───────────────────────────────────────────
router.get(
  '/stats',
  asyncHandler(async (req, res) => {
    const today = todayInTz();
    const currentMonth = today.slice(0, 7);
    const tz = appTimezone();
    await refreshCustomerStatuses(pool, today);

    const { rows: [revenueRow] } = await pool.query(
      'SELECT COALESCE(SUM(amount), 0) AS total FROM transactions'
    );
    const { rows: [monthRow] } = await pool.query(
      `SELECT COALESCE(SUM(amount), 0) AS total
       FROM transactions
       WHERE TO_CHAR(payment_date AT TIME ZONE $1::text, 'YYYY-MM') = $2`,
      [tz, currentMonth]
    );

    const { rows: [clientRow] } = await pool.query(
      `SELECT
         COUNT(*) AS total_clients,
         COUNT(*) FILTER (WHERE status = 'Active') AS active_clients,
         COUNT(*) FILTER (WHERE status = 'Expiring Soon') AS expiring_soon,
         COUNT(*) FILTER (WHERE status = 'Expired') AS expired
       FROM customers`
    );

    const { rows: [trainerRow] } = await pool.query(
      `SELECT
         COUNT(*) FILTER (WHERE status = 'approved') AS approved_trainers,
         COUNT(*) FILTER (WHERE status = 'pending') AS pending_trainers
       FROM trainers`
    );

    const months = lastMonths(today, 6);
    const { rows: monthlyRows } = await pool.query(
      `SELECT TO_CHAR(payment_date AT TIME ZONE $1::text, 'YYYY-MM') AS month,
              COALESCE(SUM(amount), 0) AS total
       FROM transactions
       WHERE TO_CHAR(payment_date AT TIME ZONE $1::text, 'YYYY-MM') = ANY($2::text[])
       GROUP BY 1`,
      [tz, months.map((month) => month.key)]
    );
    const monthlyMap = new Map(monthlyRows.map((row) => [row.month, Number(row.total)]));
    const revenueByMonth = months.map((month) => ({
      month: month.key,
      label: month.label,
      fullLabel: month.fullLabel,
      total: round2(monthlyMap.get(month.key) || 0)
    }));

    const { rows: attentionRows } = await pool.query(
      `SELECT c.id, c.full_name, c.phone, c.photo_path, c.end_date, c.package_id,
              p.name AS package_name, t.name AS trainer_name
       FROM customers c
       JOIN packages p ON p.id = c.package_id
       JOIN trainers t ON t.id = c.trainer_id
       WHERE c.end_date <= $1::date + 5
       ORDER BY (c.end_date < $1::date) ASC, c.end_date ASC, c.id ASC
       LIMIT 6`,
      [today]
    );
    const attention = attentionRows.map((row) => {
      const endDate = String(row.end_date).slice(0, 10);
      return {
        id: row.id,
        full_name: row.full_name,
        phone: row.phone,
        photo_path: row.photo_path || null,
        package_name: row.package_name,
        trainer_name: row.trainer_name,
        end_date: endDate,
        status: computeStatus(endDate, today),
        days_left: daysLeft(endDate, today)
      };
    });

    const { rows: recentRows } = await pool.query(
      `SELECT tr.id, tr.customer_id, c.full_name AS customer_name, tr.amount,
              tr.payment_date, tr.payment_type, tr.notes,
              p.name AS package_name, t.name AS trainer_name
       FROM transactions tr
       JOIN customers c ON c.id = tr.customer_id
       JOIN packages p ON p.id = tr.package_id
       JOIN trainers t ON t.id = tr.trainer_id
       ORDER BY tr.payment_date DESC, tr.id DESC
       LIMIT 5`
    );
    const recentTransactions = recentRows.map((row) => ({
      ...row,
      amount: Number(row.amount)
    }));

    const { rows: packageRows } = await pool.query(
      `SELECT p.id AS package_id, p.name AS package_name, p.price,
              COUNT(c.id) AS clients, COALESCE(SUM(c.amount_paid), 0) AS revenue
       FROM packages p
       LEFT JOIN customers c ON c.package_id = p.id
       GROUP BY p.id, p.name, p.price
       ORDER BY clients DESC, p.id ASC`
    );
    const packageBreakdown = packageRows.map((row) => ({
      package_id: row.package_id,
      package_name: row.package_name,
      price: Number(row.price),
      clients: Number(row.clients),
      revenue: Number(row.revenue)
    }));

    const activeClients = Number(clientRow.active_clients || 0);
    const expiringSoon = Number(clientRow.expiring_soon || 0);
    const expired = Number(clientRow.expired || 0);

    return res.json({
      today,
      totalRevenue: round2(Number(revenueRow.total || 0)),
      monthlyIncome: round2(Number(monthRow.total || 0)),
      pendingRenewals: expiringSoon + expired,
      activeMembers: activeClients + expiringSoon,
      totalClients: Number(clientRow.total_clients || 0),
      activeClients,
      expiringSoon,
      expired,
      approvedTrainers: Number(trainerRow.approved_trainers || 0),
      pendingTrainers: Number(trainerRow.pending_trainers || 0),
      revenueByMonth,
      attention,
      recentTransactions,
      packageBreakdown
    });
  })
);

// ── Owners (partners with full owner access) ──────────────────
router.get(
  '/owners',
  asyncHandler(async (req, res) => {
    const { rows } = await pool.query(
      `SELECT id, name, email, last_login_at, created_at
       FROM owners
       ORDER BY id ASC`
    );
    const owners = rows.map((row) => ({
      ...row,
      is_self: Number(row.id) === Number(req.user.id)
    }));
    return res.json({ owners });
  })
);

router.post(
  '/owners',
  asyncHandler(async (req, res) => {
    const name = String(req.body?.name ?? '').trim().replace(/\s+/g, ' ');
    const email = normalizeEmail(req.body?.email);
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (name.length < 2 || name.length > 120) {
      throw httpError(400, 'Owner name must be between 2 and 120 characters.');
    }
    if (!isValidEmail(email)) throw httpError(400, 'Enter a valid email address.');
    if (password.length < 6) throw httpError(400, 'Password must be at least 6 characters.');
    if (password.length > 72) throw httpError(400, 'Password must be at most 72 characters.');

    const { rows: duplicates } = await pool.query(
      'SELECT id FROM owners WHERE LOWER(email) = LOWER($1) LIMIT 1',
      [email]
    );
    if (duplicates.length) {
      throw httpError(409, 'That email address is already used by another owner.');
    }

    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
    const { rows } = await pool.query(
      `INSERT INTO owners (name, email, password_hash)
       VALUES ($1, $2, $3)
       RETURNING id, name, email, last_login_at, created_at`,
      [name, email, passwordHash]
    );

    return res.status(201).json({
      message: 'Owner added. They can now log in with their email and password.',
      owner: { ...rows[0], is_self: false }
    });
  })
);

router.delete(
  '/owners/:id',
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    if (!id) throw httpError(400, 'Invalid owner id.');
    if (id === Number(req.user.id)) {
      throw httpError(400, 'You cannot remove your own owner account.');
    }

    const { rows: existing } = await pool.query('SELECT id FROM owners WHERE id = $1 LIMIT 1', [id]);
    if (!existing.length) throw httpError(404, 'Owner not found.');

    const { rows: countRows } = await pool.query('SELECT COUNT(*) AS total FROM owners');
    if (Number(countRows[0].total) <= 1) {
      throw httpError(400, 'At least one owner account must remain.');
    }

    await pool.query('DELETE FROM owners WHERE id = $1', [id]);
    return res.json({ message: 'Owner account removed.', id });
  })
);

// ── Transaction history with filters ──────────────────────────
router.get(
  '/transactions',
  asyncHandler(async (req, res) => {
    const tz = appTimezone();
    const where = [];
    const params = [];
    const add = (value) => {
      params.push(value);
      return `$${params.length}`;
    };
    let tzParam = null;
    const tzPlaceholder = () => {
      if (!tzParam) tzParam = add(tz);
      return tzParam;
    };

    const from = typeof req.query.from === 'string' ? req.query.from.trim() : '';
    const to = typeof req.query.to === 'string' ? req.query.to.trim() : '';
    if (from && !isValidDateString(from)) throw httpError(400, 'Invalid "from" date.');
    if (to && !isValidDateString(to)) throw httpError(400, 'Invalid "to" date.');
    if (from && to && from > to) throw httpError(400, '"From" date cannot be after "to" date.');
    if (from) {
      where.push(`(tr.payment_date AT TIME ZONE ${tzPlaceholder()}::text)::date >= ${add(from)}::date`);
    }
    if (to) {
      where.push(`(tr.payment_date AT TIME ZONE ${tzPlaceholder()}::text)::date <= ${add(to)}::date`);
    }

    const packageId = toPositiveInt(req.query.package_id);
    if (packageId) {
      where.push(`tr.package_id = ${add(packageId)}`);
    }

    const trainerId = toPositiveInt(req.query.trainer_id);
    if (trainerId) {
      where.push(`tr.trainer_id = ${add(trainerId)}`);
    }

    const type = typeof req.query.type === 'string' ? req.query.type.trim() : '';
    if (type && PAYMENT_TYPES.includes(type)) {
      where.push(`tr.payment_type = ${add(type)}`);
    }

    const search = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 100) : '';
    if (search) {
      const likeRaw = `%${escapeLike(search)}%`;
      const likePhone = `%${escapeLike(normalizePhone(search))}%`;
      const p1 = add(likeRaw);
      const p2 = add(likeRaw);
      const p3 = add(likePhone);
      where.push(`(c.full_name ILIKE ${p1} OR c.email ILIKE ${p2} OR c.phone ILIKE ${p3})`);
    }

    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const { rows } = await pool.query(
      `SELECT tr.id, tr.customer_id, c.full_name AS customer_name, c.phone AS customer_phone,
              c.photo_path AS customer_photo, tr.trainer_id, t.name AS trainer_name,
              t.employee_id AS trainer_employee_id, tr.package_id, p.name AS package_name,
              tr.amount, tr.payment_date, tr.payment_type, tr.notes
       FROM transactions tr
       JOIN customers c ON c.id = tr.customer_id
       JOIN packages p ON p.id = tr.package_id
       JOIN trainers t ON t.id = tr.trainer_id
       ${whereSql}
       ORDER BY tr.payment_date DESC, tr.id DESC
       LIMIT 1000`,
      params
    );

    const transactions = rows.map((row) => ({ ...row, amount: Number(row.amount) }));
    const summary = {
      count: transactions.length,
      total: round2(transactions.reduce((sum, row) => sum + row.amount, 0))
    };

    return res.json({
      transactions,
      summary,
      filters: { from, to, package_id: packageId, trainer_id: trainerId, type, search }
    });
  })
);

// ── Trainer management ────────────────────────────────────────
router.get(
  '/trainers',
  asyncHandler(async (req, res) => {
    const today = todayInTz();
    await refreshCustomerStatuses(pool, today);

    const { rows } = await pool.query(
      `SELECT t.id, t.employee_id, t.name, t.email, t.phone, t.status, t.is_verified,
              t.last_login_at, t.created_at,
              (SELECT COUNT(*) FROM customers c WHERE c.trainer_id = t.id) AS client_count,
              (SELECT COUNT(*) FROM customers c
                WHERE c.trainer_id = t.id AND c.status IN ('Active', 'Expiring Soon')) AS active_clients,
              (SELECT COALESCE(SUM(tr.amount), 0) FROM transactions tr WHERE tr.trainer_id = t.id) AS revenue
       FROM trainers t
       ORDER BY CASE t.status WHEN 'pending' THEN 0 WHEN 'approved' THEN 1 WHEN 'rejected' THEN 2 ELSE 3 END,
                t.name ASC, t.id ASC`
    );

    const trainers = rows.map((row) => ({
      ...row,
      is_verified: Number(row.is_verified) ? 1 : 0,
      client_count: Number(row.client_count || 0),
      active_clients: Number(row.active_clients || 0),
      revenue: round2(Number(row.revenue || 0))
    }));

    return res.json({ trainers });
  })
);

router.post(
  '/trainers',
  asyncHandler(async (req, res) => {
    const name = String(req.body?.name ?? '').trim().replace(/\s+/g, ' ');
    const employeeId = String(req.body?.employee_id ?? '').trim().toUpperCase();
    const emailRaw = emptyToNull(req.body?.email);
    const phoneRaw = emptyToNull(req.body?.phone);
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const status = String(req.body?.status ?? 'approved').trim().toLowerCase();

    if (name.length < 2 || name.length > 120) {
      throw httpError(400, 'Trainer name must be between 2 and 120 characters.');
    }
    if (!/^[A-Z0-9][A-Z0-9_-]{2,19}$/.test(employeeId)) {
      throw httpError(400, 'Employee ID must be 3-20 characters (letters, numbers, hyphen or underscore).');
    }
    if (emailRaw && !isValidEmail(emailRaw)) throw httpError(400, 'Enter a valid email address.');
    if (phoneRaw && !isValidPhone(phoneRaw)) throw httpError(400, 'Enter a valid phone number.');
    if (password.length < 6) throw httpError(400, 'Password must be at least 6 characters.');
    if (password.length > 72) throw httpError(400, 'Password must be at most 72 characters.');
    if (!['approved', 'pending'].includes(status)) {
      throw httpError(400, 'New trainers can be added as Approved or Pending.');
    }

    const email = emailRaw ? normalizeEmail(emailRaw) : null;
    const phone = phoneRaw ? normalizePhone(phoneRaw) : null;

    const { rows: duplicates } = await pool.query(
      `SELECT employee_id, email FROM trainers
       WHERE UPPER(employee_id) = UPPER($1) OR ($2::text IS NOT NULL AND LOWER(email) = LOWER($2))
       LIMIT 1`,
      [employeeId, email]
    );
    if (duplicates.length) {
      const duplicate = duplicates[0];
      if (String(duplicate.employee_id).toUpperCase() === employeeId) {
        throw httpError(409, `Employee ID ${employeeId} is already in use.`);
      }
      throw httpError(409, 'That email address is already used by another trainer.');
    }

    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
    const isVerified = status === 'approved' ? 1 : 0;

    const { rows } = await pool.query(
      `INSERT INTO trainers (employee_id, name, email, phone, password_hash, status, is_verified)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id, employee_id, name, email, phone, status, is_verified, last_login_at, created_at`,
      [employeeId, name, email, phone, passwordHash, status, isVerified]
    );

    return res.status(201).json({
      message:
        status === 'approved'
          ? 'Trainer added and approved. They can log in now with their Employee ID and password.'
          : 'Trainer added as pending. Approve the account to allow login.',
      trainer: {
        ...rows[0],
        is_verified: Number(rows[0].is_verified) ? 1 : 0,
        client_count: 0,
        active_clients: 0,
        revenue: 0
      }
    });
  })
);

router.patch(
  '/trainers/:id/status',
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    const status = String(req.body?.status ?? '').trim().toLowerCase();
    if (!id) throw httpError(400, 'Invalid trainer id.');
    if (!TRAINER_STATUSES.includes(status)) {
      throw httpError(400, 'Status must be pending, approved or rejected.');
    }

    const { rows: existing } = await pool.query('SELECT id FROM trainers WHERE id = $1 LIMIT 1', [id]);
    if (!existing.length) throw httpError(404, 'Trainer not found.');

    const isVerified = status === 'approved' ? 1 : 0;
    const { rows } = await pool.query(
      `UPDATE trainers SET status = $1, is_verified = $2
       WHERE id = $3
       RETURNING id, employee_id, name, email, phone, status, is_verified, last_login_at, created_at`,
      [status, isVerified, id]
    );

    const message =
      status === 'approved'
        ? 'Trainer approved. They can now log in with their Employee ID and password.'
        : status === 'rejected'
          ? 'Trainer rejected. Their login access has been disabled.'
          : 'Trainer moved back to pending. Their login access is paused until approved.';

    return res.json({
      message,
      trainer: { ...rows[0], is_verified: Number(rows[0].is_verified) ? 1 : 0 }
    });
  })
);

router.delete(
  '/trainers/:id',
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    if (!id) throw httpError(400, 'Invalid trainer id.');

    const { rows: existing } = await pool.query(
      `SELECT t.id,
              (SELECT COUNT(*) FROM customers c WHERE c.trainer_id = t.id) AS client_count,
              (SELECT COUNT(*) FROM transactions tr WHERE tr.trainer_id = t.id) AS transaction_count
       FROM trainers t WHERE t.id = $1 LIMIT 1`,
      [id]
    );
    if (!existing.length) throw httpError(404, 'Trainer not found.');

    if (Number(existing[0].client_count) > 0 || Number(existing[0].transaction_count) > 0) {
      throw httpError(
        409,
        'This trainer has clients or payment history. Reassign their clients before deleting the account.'
      );
    }

    await pool.query('DELETE FROM trainers WHERE id = $1', [id]);
    return res.json({ message: 'Trainer account deleted.', id });
  })
);

// ── All clients (same shape as /api/customers, owner-scoped) ──
router.get('/customers', asyncHandler(customerRoutes.listCustomers));

module.exports = router;
