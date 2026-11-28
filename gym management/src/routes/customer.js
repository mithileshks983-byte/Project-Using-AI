const express = require('express');
const pool = require('../config/db');
const { requireAuth, requireRole } = require('../middleware/auth');
const { asyncHandler } = require('../utils/helpers');

const router = express.Router();
router.use(requireAuth, requireRole('customer'));

router.get('/me', asyncHandler(async (req, res) => {
  const [[c]] = await pool.query(`
    SELECT c.id, c.full_name, c.age, c.gender, c.phone, c.email, c.start_date, c.end_date, c.amount_paid, c.status,
           p.name AS package_name, p.duration_days, p.price AS package_price,
           t.name AS trainer_name
    FROM customers c
    JOIN packages p ON p.id = c.package_id
    JOIN trainers t ON t.id = c.trainer_id
    WHERE c.id = ?`, [req.user.id]);
  if (!c) return res.status(404).json({ error: 'Customer not found' });
  res.json({ customer: c });
}));

module.exports = router;
