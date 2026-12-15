const express = require('express');
const pool = require('../config/db');
const { asyncHandler } = require('../middleware/auth');

const router = express.Router();

// GET /api/packages — public list of active membership plans.
router.get(
  '/',
  asyncHandler(async (req, res) => {
    const { rows } = await pool.query(
      `SELECT id, name, duration_days, price, description
       FROM packages
       WHERE is_active = 1
       ORDER BY id ASC`
    );
    const packages = rows.map((row) => ({
      ...row,
      duration_days: Number(row.duration_days),
      price: Number(row.price)
    }));
    return res.json({ packages });
  })
);

module.exports = router;
