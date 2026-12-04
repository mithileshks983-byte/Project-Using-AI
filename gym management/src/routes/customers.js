const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const pool = require('../config/db');
const { requireAuth, requireStaff } = require('../middleware/auth');
const { asyncHandler, addDays, computeStatus, today } = require('../utils/helpers');
const { sendNotification, templates } = require('../services/notificationService');

const router = express.Router();
router.use(requireAuth, requireStaff);

const uploadDir = path.join(__dirname, '..', '..', 'public', 'uploads', 'customers');
fs.mkdirSync(uploadDir, { recursive: true });

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadDir),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase() || '.jpg';
    cb(null, `cust_${Date.now()}_${Math.random().toString(36).slice(2, 8)}${ext}`);
  }
});
const upload = multer({ storage, limits: { fileSize: 5 * 1024 * 1024 } });

const progressDir = path.join(__dirname, '..', '..', 'public', 'uploads', 'progress');
fs.mkdirSync(progressDir, { recursive: true });

const progressStorage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, progressDir),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase() || '.jpg';
    cb(null, `progress_${Date.now()}_${Math.random().toString(36).slice(2, 8)}${ext}`);
  }
});
const uploadProgress = multer({ storage: progressStorage, limits: { fileSize: 5 * 1024 * 1024 } });

function optionalNumber(value) {
  if (value === undefined || value === null || String(value).trim() === '') return null;
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

async function accessibleCustomer(req, id) {
  const [[existing]] = await pool.query(
    'SELECT id, trainer_id, full_name FROM customers WHERE id = ?',
    [id]
  );
  if (!existing) return { error: { status: 404, message: 'Customer not found' } };
  if (req.user.role === 'trainer' && existing.trainer_id !== req.user.id) {
    return { error: { status: 403, message: 'Forbidden: not your customer' } };
  }
  return { customer: existing };
}

async function defaultTrainerId() {
  const [[trainer]] = await pool.query(
    "SELECT id FROM trainers WHERE status = 'approved' ORDER BY id ASC LIMIT 1"
  );
  return trainer ? trainer.id : null;
}

// Owner sees all clients; Trainer sees only their assigned clients.
router.get('/', asyncHandler(async (req, res) => {
  const { q, status } = req.query;
  let sql = `
    SELECT c.*, p.name AS package_name, p.duration_days
    FROM customers c
    JOIN packages p ON p.id = c.package_id
    WHERE 1 = 1`;
  const params = [];

  if (req.user.role === 'trainer') {
    sql += ' AND c.trainer_id = ?';
    params.push(req.user.id);
  }
  if (q) {
    sql += ' AND (c.full_name LIKE ? OR c.email LIKE ? OR c.phone LIKE ?)';
    params.push(`%${q}%`, `%${q}%`, `%${q}%`);
  }
  if (status) {
    sql += ' AND c.status = ?';
    params.push(status);
  }
  sql += ' ORDER BY c.created_at DESC';

  const [rows] = await pool.query(sql, params);
  res.json({ customers: rows });
}));

// Owner and Trainer can add clients.
router.post('/', upload.single('photo'), asyncHandler(async (req, res) => {
  const { fullName, age, gender, phone, email, packageId, startDate, amountPaid, trainerId } = req.body || {};
  const missing = [];
  if (!fullName) missing.push('Full Name');
  if (!gender) missing.push('Gender');
  if (!phone) missing.push('Phone');
  if (!packageId) missing.push('Package');
  if (!startDate) missing.push('Start Date');
  if (amountPaid == null || amountPaid === '') missing.push('Amount Paid');
  if (missing.length) {
    if (req.file) fs.promises.unlink(req.file.path).catch(() => {});
    return res.status(400).json({ error: 'Missing fields: ' + missing.join(', ') });
  }

  const ageValue = age == null || String(age).trim() === '' ? null : Number(age);
  if (ageValue !== null && (!Number.isInteger(ageValue) || ageValue < 1 || ageValue > 120)) {
    if (req.file) fs.promises.unlink(req.file.path).catch(() => {});
    return res.status(400).json({ error: 'Age must be a whole number between 1 and 120' });
  }
  const emailValue = email == null || String(email).trim() === '' ? null : String(email).toLowerCase().trim();

  const [[pkg]] = await pool.query(
    'SELECT id, name, duration_days FROM packages WHERE id = ? AND is_active = 1',
    [packageId]
  );
  if (!pkg) {
    if (req.file) fs.promises.unlink(req.file.path).catch(() => {});
    return res.status(400).json({ error: 'Invalid package' });
  }

  let assignedTrainerId;
  if (req.user.role === 'trainer') {
    assignedTrainerId = req.user.id;
  } else {
    assignedTrainerId = trainerId ? Number(trainerId) : await defaultTrainerId();
  }
  if (!assignedTrainerId) {
    if (req.file) fs.promises.unlink(req.file.path).catch(() => {});
    return res.status(400).json({ error: 'Add and approve a trainer first, then assign the client to that trainer' });
  }

  const endDate = addDays(startDate, pkg.duration_days);
  const status = computeStatus(endDate, today());
  const photoPath = req.file ? `/uploads/customers/${req.file.filename}` : null;

  const [result] = await pool.query(
    `INSERT INTO customers
       (trainer_id, full_name, age, gender, phone, email, photo_path,
        password_hash, package_id, start_date, end_date, amount_paid, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?)`,
    [
      assignedTrainerId,
      fullName.trim(),
      ageValue,
      gender,
      phone.trim(),
      emailValue,
      photoPath,
      pkg.id,
      startDate,
      endDate,
      Number(amountPaid),
      status
    ]
  );

  await pool.query(
    `INSERT INTO transactions
       (customer_id, trainer_id, package_id, amount, payment_date, payment_type, notes)
     VALUES (?, ?, ?, ?, NOW(), 'New', ?)`,
    [result.insertId, assignedTrainerId, pkg.id, Number(amountPaid), 'Initial membership payment']
  );

  const msg = templates().paymentRecorded({
    fullName,
    packageName: pkg.name,
    amount: amountPaid,
    startDate,
    endDate
  });
  await sendNotification({ toEmail: emailValue, toPhone: phone, ...msg });

  res.status(201).json({ message: 'Customer added', customerId: result.insertId });
}));

// Owner can update any client; Trainer can update only their own clients.
router.put('/:id', upload.single('photo'), asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const [[existing]] = await pool.query('SELECT * FROM customers WHERE id = ?', [id]);
  if (!existing) return res.status(404).json({ error: 'Customer not found' });
  if (req.user.role === 'trainer' && existing.trainer_id !== req.user.id) {
    return res.status(403).json({ error: 'Forbidden: not your customer' });
  }

  const { fullName, age, gender, phone, email, packageId, startDate, amountPaid, trainerId } = req.body || {};
  const pkgId = packageId || existing.package_id;
  const [[pkg]] = await pool.query('SELECT id, duration_days FROM packages WHERE id = ?', [pkgId]);
  if (!pkg) return res.status(400).json({ error: 'Invalid package' });

  const ageValue = age == null || String(age).trim() === '' ? existing.age : Number(age);
  if (ageValue !== null && (!Number.isInteger(ageValue) || ageValue < 1 || ageValue > 120)) {
    return res.status(400).json({ error: 'Age must be a whole number between 1 and 120' });
  }
  const emailValue = email == null || String(email).trim() === '' ? existing.email : String(email).toLowerCase().trim();

  let newTrainerId = existing.trainer_id;
  if (req.user.role === 'owner' && trainerId) newTrainerId = Number(trainerId);

  const sDate = startDate || existing.start_date;
  const endDate = addDays(sDate, pkg.duration_days);
  const status = computeStatus(endDate, today());
  const photoPath = req.file ? `/uploads/customers/${req.file.filename}` : (existing.photo_path || null);

  await pool.query(
    `UPDATE customers
     SET trainer_id = ?, full_name = ?, age = ?, gender = ?, phone = ?, email = ?,
         photo_path = ?, package_id = ?, start_date = ?, end_date = ?, amount_paid = ?, status = ?
     WHERE id = ?`,
    [
      newTrainerId,
      (fullName || existing.full_name).trim(),
      ageValue,
      gender || existing.gender,
      (phone || existing.phone).trim(),
      emailValue,
      photoPath,
      pkg.id,
      sDate,
      endDate,
      Number(amountPaid ?? existing.amount_paid),
      status,
      id
    ]
  );

  // A renewal (new package or start date) should allow fresh expiry reminders.
  if (String(sDate) !== String(existing.start_date) || Number(pkg.id) !== Number(existing.package_id)) {
    await pool.query(
      `UPDATE customers
       SET last_expiry_soon_notified_at = NULL, last_expiry_notified_at = NULL
       WHERE id = ?`,
      [id]
    );
  }

  res.json({ message: 'Customer updated' });
}));

// Owner can delete any client; Trainer can delete only their own clients.
router.delete('/:id', asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const [[existing]] = await pool.query('SELECT id, trainer_id FROM customers WHERE id = ?', [id]);
  if (!existing) return res.status(404).json({ error: 'Customer not found' });
  if (req.user.role === 'trainer' && existing.trainer_id !== req.user.id) {
    return res.status(403).json({ error: 'Forbidden: not your customer' });
  }

  await pool.query('DELETE FROM customers WHERE id = ?', [id]);
  res.json({ message: 'Customer deleted' });
}));

// ---------- Client progress: photos and body measurements ----------

router.get('/:id/progress', asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const access = await accessibleCustomer(req, id);
  if (access.error) return res.status(access.error.status).json({ error: access.error.message });

  const [entries] = await pool.query(
    `SELECT * FROM progress_entries
     WHERE customer_id = ?
     ORDER BY entry_date DESC, id DESC`,
    [id]
  );
  res.json({ customerName: access.customer.full_name, entries });
}));

router.post('/:id/progress', uploadProgress.single('photo'), asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const access = await accessibleCustomer(req, id);
  if (access.error) {
    if (req.file) fs.promises.unlink(req.file.path).catch(() => {});
    return res.status(access.error.status).json({ error: access.error.message });
  }

  const body = req.body || {};
  const entryDate = body.entryDate ? String(body.entryDate).slice(0, 10) : today();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(entryDate)) {
    if (req.file) fs.promises.unlink(req.file.path).catch(() => {});
    return res.status(400).json({ error: 'entryDate must be YYYY-MM-DD' });
  }

  const values = {
    weight_kg: optionalNumber(body.weightKg),
    body_fat_pct: optionalNumber(body.bodyFatPct),
    chest_cm: optionalNumber(body.chestCm),
    waist_cm: optionalNumber(body.waistCm),
    hips_cm: optionalNumber(body.hipsCm),
    arms_cm: optionalNumber(body.armsCm),
    thighs_cm: optionalNumber(body.thighsCm)
  };
  const notes = body.notes ? String(body.notes).trim().slice(0, 500) : null;
  const photoPath = req.file ? `/uploads/progress/${req.file.filename}` : null;

  const hasMeasurement = Object.values(values).some((value) => value !== null);
  if (!hasMeasurement && !notes && !photoPath) {
    if (req.file) fs.promises.unlink(req.file.path).catch(() => {});
    return res.status(400).json({ error: 'Add at least one measurement, a note, or a photo' });
  }

  const [result] = await pool.query(
    `INSERT INTO progress_entries
       (customer_id, entry_date, weight_kg, body_fat_pct, chest_cm, waist_cm,
        hips_cm, arms_cm, thighs_cm, notes, photo_path, recorded_by_role, recorded_by_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      entryDate,
      values.weight_kg,
      values.body_fat_pct,
      values.chest_cm,
      values.waist_cm,
      values.hips_cm,
      values.arms_cm,
      values.thighs_cm,
      notes,
      photoPath,
      req.user.role,
      req.user.id
    ]
  );

  const [[entry]] = await pool.query('SELECT * FROM progress_entries WHERE id = ?', [result.insertId]);
  res.status(201).json({ message: 'Progress entry added', entry });
}));

router.delete('/:id/progress/:entryId', asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const entryId = Number(req.params.entryId);
  const access = await accessibleCustomer(req, id);
  if (access.error) return res.status(access.error.status).json({ error: access.error.message });

  const [[entry]] = await pool.query(
    'SELECT * FROM progress_entries WHERE id = ? AND customer_id = ?',
    [entryId, id]
  );
  if (!entry) return res.status(404).json({ error: 'Progress entry not found' });

  await pool.query('DELETE FROM progress_entries WHERE id = ?', [entryId]);

  if (entry.photo_path) {
    const publicRoot = path.join(__dirname, '..', '..', 'public');
    const absolute = path.resolve(publicRoot, entry.photo_path.replace(/^\/+/, ''));
    if (absolute.startsWith(path.resolve(progressDir))) {
      fs.promises.unlink(absolute).catch(() => {});
    }
  }

  res.json({ message: 'Progress entry deleted' });
}));

module.exports = router;
