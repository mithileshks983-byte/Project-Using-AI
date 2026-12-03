const express = require('express');
const bcrypt = require('bcryptjs');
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
  const { from, to, packageId, customer, trainerId } = req.query;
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
  if (trainerId) { sql += ' AND t.trainer_id = ?'; params.push(trainerId); }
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

// Owner: manage all customers across trainers
router.get('/customers', asyncHandler(async (req, res) => {
  const { q, status, trainerId } = req.query;
  let sql = `
    SELECT c.*, p.name AS package_name, tr.name AS trainer_name, tr.employee_id
    FROM customers c
    JOIN packages p ON p.id = c.package_id
    LEFT JOIN trainers tr ON tr.id = c.trainer_id
    WHERE 1=1`;
  const params = [];
  if (trainerId) { sql += ' AND c.trainer_id = ?'; params.push(trainerId); }
  if (q) { sql += ' AND (c.full_name LIKE ? OR c.email LIKE ? OR c.phone LIKE ?)'; params.push(`%${q}%`, `%${q}%`, `%${q}%`); }
  if (status) { sql += ' AND c.status = ?'; params.push(status); }
  sql += ' ORDER BY c.created_at DESC LIMIT 500';
  const [rows] = await pool.query(sql, params);
  res.json({ customers: rows });
}));

router.delete('/customers/:id', asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const [result] = await pool.query('DELETE FROM customers WHERE id = ?', [id]);
  if (!result.affectedRows) return res.status(404).json({ error: 'Customer not found' });
  res.json({ message: 'Customer deleted' });
}));

router.patch('/customers/:id/trainer', asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const { trainerId } = req.body || {};
  if (!trainerId) return res.status(400).json({ error: 'trainerId is required' });
  const [result] = await pool.query('UPDATE customers SET trainer_id = ? WHERE id = ?', [trainerId, id]);
  if (!result.affectedRows) return res.status(404).json({ error: 'Customer not found' });
  res.json({ message: 'Customer trainer updated' });
}));

module.exports = router;
