const express = require('express');
const pool = require('../config/db');
const { asyncHandler } = require('../utils/helpers');

const router = express.Router();

router.get('/', asyncHandler(async (req, res) => {
  const [rows] = await pool.query('SELECT id, name, duration_days, price, description FROM packages WHERE is_active = 1 ORDER BY duration_days ASC');
  res.json({ packages: rows });
}));

module.exports = router;
