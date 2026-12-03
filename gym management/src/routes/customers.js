const express = require('express');
const bcrypt = require('bcryptjs');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const pool = require('../config/db');
const { requireAuth, requireRole } = require('../middleware/auth');
const { asyncHandler, addDays, computeStatus } = require('../utils/helpers');
const { sendNotification, templates } = require('../services/notificationService');

const router = express.Router();
router.use(requireAuth, requireRole('trainer'));

const uploadDir = path.join(__dirname, '..', '..', 'public', 'uploads', 'customers');
fs.mkdirSync(uploadDir, { recursive: true });
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadDir),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase() || '.jpg';
    cb(null, `cust_${Date.now()}_${Math.random().toString(36).slice(2,8)}${ext}`);
  }
});
const upload = multer({ storage, limits: { fileSize: 5 * 1024 * 1024 } });

router.get('/', asyncHandler(async (req, res) => {
  const { q, status } = req.query;
  let sql = `
    SELECT c.*, p.name AS package_name, p.duration_days
    FROM customers c JOIN packages p ON p.id = c.package_id
    WHERE c.trainer_id = ?`;
  const params = [req.user.id];
  if (q) { sql += ' AND (c.full_name LIKE ? OR c.email LIKE ? OR c.phone LIKE ?)'; params.push(`%${q}%`, `%${q}%`, `%${q}%`); }
  if (status) { sql += ' AND c.status = ?'; params.push(status); }
  sql += ' ORDER BY c.created_at DESC';
  const [rows] = await pool.query(sql, params);
  res.json({ customers: rows });
}));

router.post('/', upload.single('photo'), asyncHandler(async (req, res) => {
  const { fullName, age, gender, phone, email, packageId, startDate, amountPaid, password } = req.body || {};
  if (!fullName || !age || !gender || !phone || !email || !packageId || !startDate || amountPaid == null) {
    return res.status(400).json({ error: 'All customer fields are required' });
  }
  const [[pkg]] = await pool.query('SELECT * FROM packages WHERE id = ? AND is_active = 1', [packageId]);
  if (!pkg) return res.status(400).json({ error: 'Invalid package' });
  const endDate = addDays(startDate, pkg.duration_days);
  const today = new Date().toISOString().slice(0, 10);
  const status = computeStatus(endDate, today);
  const passwordHash = password && String(password).length >= 6 ? await bcrypt.hash(String(password), 10) : null;
  const photoPath = req.file ? `/uploads/customers/${req.file.filename}` : null;

  const [result] = await pool.query(
    `INSERT INTO customers (trainer_id, full_name, age, gender, phone, email, photo_path, password_hash, package_id, start_date, end_date, amount_paid, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [req.user.id, fullName.trim(), Number(age), gender, phone.trim(), email.toLowerCase().trim(), photoPath, passwordHash, pkg.id, startDate, endDate, Number(amountPaid), status]
  );
  const customerId = result.insertId;
  await pool.query(
    `INSERT INTO transactions (customer_id, trainer_id, package_id, amount, payment_date, payment_type, notes)
     VALUES (?, ?, ?, ?, NOW(), 'New', ?)`,
    [customerId, req.user.id, pkg.id, Number(amountPaid), 'Initial membership payment']
  );

  const msg = templates().paymentRecorded({ fullName, packageName: pkg.name, amount: amountPaid, startDate, endDate });
  await sendNotification({ toEmail: email, toPhone: phone, ...msg });
  res.status(201).json({ message: 'Customer added', customerId });
}));

router.put('/:id', upload.single('photo'), asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const [[existing]] = await pool.query('SELECT * FROM customers WHERE id = ? AND trainer_id = ?', [id, req.user.id]);
  if (!existing) return res.status(404).json({ error: 'Customer not found' });
  const { fullName, age, gender, phone, email, packageId, startDate, amountPaid, password } = req.body || {};
  const pkgId = packageId || existing.package_id;
  const [[pkg]] = await pool.query('SELECT * FROM packages WHERE id = ?', [pkgId]);
  if (!pkg) return res.status(400).json({ error: 'Invalid package' });
  const sDate = startDate || existing.start_date;
  const endDate = addDays(sDate, pkg.duration_days);
  const today = new Date().toISOString().slice(0, 10);
  const status = computeStatus(endDate, today);
  const passwordHash = password && String(password).length >= 6 ? await bcrypt.hash(String(password), 10) : existing.password_hash;
  const photoPath = req.file ? `/uploads/customers/${req.file.filename}` : (existing.photo_path || null);

  await pool.query(
    `UPDATE customers SET full_name=?, age=?, gender=?, phone=?, email=?, photo_path=?, password_hash=?, package_id=?, start_date=?, end_date=?, amount_paid=?, status=?
     WHERE id=? AND trainer_id=?`,
    [
      (fullName || existing.full_name).trim(), Number(age || existing.age), gender || existing.gender,
      (phone || existing.phone).trim(), (email || existing.email).toLowerCase().trim(), photoPath, passwordHash, pkg.id, sDate, endDate,
      Number(amountPaid ?? existing.amount_paid), status, id, req.user.id
    ]
  );
  res.json({ message: 'Customer updated' });
}));

router.delete('/:id', asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const [result] = await pool.query('DELETE FROM customers WHERE id = ? AND trainer_id = ?', [id, req.user.id]);
  if (!result.affectedRows) return res.status(404).json({ error: 'Customer not found' });
  res.json({ message: 'Customer deleted' });
}));

module.exports = router;
