const express = require('express');
const pool = require('../config/db');
const { requireAuth, requireRole } = require('../middleware/auth');
const { asyncHandler } = require('../utils/helpers');

const router = express.Router();
router.use(requireAuth, requireRole('owner'));

router.get('/stats', asyncHandler(async (req, res) => {
  const [[totals]] = await pool.query(`
    SELECT
      COALESCE(SUM(amount), 0) AS totalRevenue,
      COALESCE(SUM(CASE WHEN YEAR(payment_date)=YEAR(CURDATE()) AND MONTH(payment_date)=MONTH(CURDATE()) THEN amount ELSE 0 END), 0) AS monthlyIncome
    FROM transactions
  `);
  const [[pending]] = await pool.query(`
    SELECT COUNT(*) AS pendingRenewals FROM customers WHERE status IN ('Expiring Soon', 'Expired')
  `);
  const [[counts]] = await pool.query(`
    SELECT
      (SELECT COUNT(*) FROM customers) AS totalCustomers,
      (SELECT COUNT(*) FROM customers WHERE status='Active') AS activeMembers,
      (SELECT COUNT(*) FROM trainers WHERE status='approved') AS approvedTrainers,
      (SELECT COUNT(*) FROM trainers WHERE status='pending') AS pendingTrainers
  `);
  res.json({ ...totals, ...pending, ...counts });
}));

router.get('/transactions', asyncHandler(async (req, res) => {
  const { from, to, packageId, customer } = req.query;
  let sql = `
    SELECT t.*, c.full_name AS customer_name, c.email AS customer_email,
           p.name AS package_name, tr.name AS trainer_name, tr.employee_id
    FROM transactions t
    JOIN customers c ON c.id = t.customer_id
    JOIN packages p ON p.id = t.package_id
    JOIN trainers tr ON tr.id = t.trainer_id
    WHERE 1=1`;
  const params = [];
  if (from) { sql += ' AND DATE(t.payment_date) >= ?'; params.push(from); }
  if (to) { sql += ' AND DATE(t.payment_date) <= ?'; params.push(to); }
  if (packageId) { sql += ' AND t.package_id = ?'; params.push(packageId); }
  if (customer) { sql += ' AND c.full_name LIKE ?'; params.push(`%${customer}%`); }
  sql += ' ORDER BY t.payment_date DESC LIMIT 500';
  const [rows] = await pool.query(sql, params);
  res.json({ transactions: rows });
}));

router.get('/trainers', asyncHandler(async (req, res) => {
  const [rows] = await pool.query(
    `SELECT id, employee_id, name, email, phone, status, is_verified, created_at
     FROM trainers ORDER BY created_at DESC`
  );
  res.json({ trainers: rows });
}));

router.patch('/trainers/:id/status', asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const { status } = req.body || {};
  if (!['approved', 'rejected', 'pending'].includes(status)) {
    return res.status(400).json({ error: 'Status must be approved, rejected, or pending' });
  }
  const [result] = await pool.query('UPDATE trainers SET status = ? WHERE id = ?', [status, id]);
  if (!result.affectedRows) return res.status(404).json({ error: 'Trainer not found' });
  res.json({ message: `Trainer ${status}` });
}));

module.exports = router;
