const express = require('express');
const bcrypt = require('bcryptjs');
const pool = require('../config/db');
const { requireAuth, requireRole } = require('../middleware/auth');
const { asyncHandler, today } = require('../utils/helpers');

const router = express.Router();
router.use(requireAuth, requireRole('owner'));

function csvCell(value) {
  let text = value == null ? '' : String(value);
  // Prevent spreadsheet formula injection from user-entered values.
  if (/^[=+\-@]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

function sendCsv(res, filename, headers, rows) {
  const lines = [headers.map(csvCell).join(',')];
  for (const row of rows) lines.push(row.map(csvCell).join(','));
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send('\uFEFF' + lines.join('\r\n'));
}

function downloadName(prefix, ext) {
  return `365fitness-${prefix}-${today()}.${ext}`;
}

router.get('/stats', asyncHandler(async (req, res) => {
  const todayDate = today();
  const [[totals]] = await pool.query(`
    SELECT
      COALESCE(SUM(amount), 0) AS totalRevenue,
      COALESCE(SUM(CASE WHEN YEAR(payment_date)=YEAR(?) AND MONTH(payment_date)=MONTH(?) THEN amount ELSE 0 END), 0) AS monthlyIncome
    FROM transactions
  `, [todayDate, todayDate]);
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

// Owner can create a trainer account directly.
router.post('/trainers', asyncHandler(async (req, res) => {
  const { employeeId, name, email, phone, password, status } = req.body || {};
  const missing = [];
  if (!employeeId) missing.push('Employee ID');
  if (!name) missing.push('Name');
  if (!password) missing.push('Password');
  if (missing.length) return res.status(400).json({ error: 'Missing fields: ' + missing.join(', ') });
  if (String(password).length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters' });
  }

  const emailValue = email == null || String(email).trim() === '' ? null : String(email).toLowerCase().trim();
  const finalStatus = ['approved', 'pending', 'rejected'].includes(status) ? status : 'approved';
  const hash = await bcrypt.hash(String(password), 10);

  try {
    const [result] = await pool.query(
      `INSERT INTO trainers
         (employee_id, name, email, phone, password_hash, status, is_verified)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        String(employeeId).trim(),
        String(name).trim(),
        emailValue,
        phone ? String(phone).trim() : null,
        hash,
        finalStatus,
        finalStatus === 'approved' ? 1 : 0
      ]
    );
    res.status(201).json({ message: 'Trainer added', trainerId: result.insertId });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ error: 'Employee ID or email already exists' });
    }
    throw err;
  }
}));

// Owner can delete a trainer only when no clients or transactions are linked.
router.delete('/trainers/:id', asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const [[trainer]] = await pool.query(
    'SELECT id, employee_id, name FROM trainers WHERE id = ?',
    [id]
  );
  if (!trainer) return res.status(404).json({ error: 'Trainer not found' });

  const [[counts]] = await pool.query(
    `SELECT
       (SELECT COUNT(*) FROM customers WHERE trainer_id = ?) AS clients,
       (SELECT COUNT(*) FROM transactions WHERE trainer_id = ?) AS transactions`,
    [id, id]
  );
  if (Number(counts.clients) > 0 || Number(counts.transactions) > 0) {
    return res.status(409).json({
      error: `Cannot delete ${trainer.name}: ${counts.clients} client(s) and ${counts.transactions} transaction(s) are linked. Reassign or remove those records first.`
    });
  }

  await pool.query('DELETE FROM trainers WHERE id = ?', [id]);
  res.json({ message: 'Trainer deleted' });
}));

// Owner accounts (partnership). Any owner can add another owner account.
router.get('/owners', asyncHandler(async (req, res) => {
  const [rows] = await pool.query(
    'SELECT id, name, email, created_at FROM owners ORDER BY created_at ASC, id ASC'
  );
  res.json({ owners: rows, currentOwnerId: req.user.id });
}));

router.post('/owners', asyncHandler(async (req, res) => {
  const { name, email, password } = req.body || {};
  const missing = [];
  if (!name || !String(name).trim()) missing.push('Name');
  if (!email || !String(email).trim()) missing.push('Email');
  if (!password) missing.push('Password');
  if (missing.length) return res.status(400).json({ error: 'Missing fields: ' + missing.join(', ') });
  if (String(password).length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters' });
  }

  const hash = await bcrypt.hash(String(password), 10);
  try {
    const [result] = await pool.query(
      'INSERT INTO owners (name, email, password_hash) VALUES (?, ?, ?)',
      [String(name).trim(), String(email).toLowerCase().trim(), hash]
    );
    res.status(201).json({ message: 'Owner added', ownerId: result.insertId });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ error: 'An owner with this email already exists' });
    }
    throw err;
  }
}));

router.put('/owners/:id', asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const { name, email, password } = req.body || {};
  const missing = [];
  if (!name || !String(name).trim()) missing.push('Name');
  if (!email || !String(email).trim()) missing.push('Email');
  if (missing.length) return res.status(400).json({ error: 'Missing fields: ' + missing.join(', ') });

  const [[owner]] = await pool.query('SELECT id FROM owners WHERE id = ?', [id]);
  if (!owner) return res.status(404).json({ error: 'Owner not found' });

  const newPassword = password == null ? '' : String(password);
  if (newPassword && newPassword.length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters' });
  }

  try {
    if (newPassword) {
      const hash = await bcrypt.hash(newPassword, 10);
      await pool.query(
        'UPDATE owners SET name = ?, email = ?, password_hash = ? WHERE id = ?',
        [String(name).trim(), String(email).toLowerCase().trim(), hash, id]
      );
    } else {
      await pool.query(
        'UPDATE owners SET name = ?, email = ? WHERE id = ?',
        [String(name).trim(), String(email).toLowerCase().trim(), id]
      );
    }
    const [[updated]] = await pool.query(
      'SELECT id, name, email, created_at FROM owners WHERE id = ?',
      [id]
    );
    res.json({ message: 'Owner updated', owner: updated });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ error: 'An owner with this email already exists' });
    }
    throw err;
  }
}));

router.delete('/owners/:id', asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  if (id === Number(req.user.id)) {
    return res.status(400).json({ error: 'You cannot remove your own owner account' });
  }
  const [[count]] = await pool.query('SELECT COUNT(*) AS total FROM owners');
  if (Number(count.total) <= 1) {
    return res.status(400).json({ error: 'At least one owner account is required' });
  }
  const [result] = await pool.query('DELETE FROM owners WHERE id = ?', [id]);
  if (!result.affectedRows) return res.status(404).json({ error: 'Owner not found' });
  res.json({ message: 'Owner removed' });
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

// ---------- CSV exports ----------

router.get('/export/:type', asyncHandler(async (req, res) => {
  const type = String(req.params.type || '').toLowerCase();

  if (type === 'clients') {
    const [rows] = await pool.query(`
      SELECT c.id, c.full_name, c.age, c.gender, c.phone, c.email,
             COALESCE(tr.name, '') AS trainer_name, p.name AS package_name,
             c.start_date, c.end_date, c.amount_paid, c.status, c.created_at
      FROM customers c
      JOIN packages p ON p.id = c.package_id
      LEFT JOIN trainers tr ON tr.id = c.trainer_id
      ORDER BY c.created_at DESC
    `);
    return sendCsv(res, downloadName('clients', 'csv'),
      ['ID', 'Full Name', 'Age', 'Gender', 'Phone', 'Email', 'Trainer', 'Package', 'Start Date', 'End Date', 'Amount Paid', 'Status', 'Created At'],
      rows.map(r => [r.id, r.full_name, r.age, r.gender, r.phone, r.email, r.trainer_name, r.package_name, r.start_date, r.end_date, r.amount_paid, r.status, r.created_at]));
  }

  if (type === 'transactions') {
    const [rows] = await pool.query(`
      SELECT t.id, t.payment_date, c.full_name AS customer_name, p.name AS package_name,
             tr.name AS trainer_name, t.payment_type, t.amount, t.notes
      FROM transactions t
      JOIN customers c ON c.id = t.customer_id
      JOIN packages p ON p.id = t.package_id
      JOIN trainers tr ON tr.id = t.trainer_id
      ORDER BY t.payment_date DESC
    `);
    return sendCsv(res, downloadName('transactions', 'csv'),
      ['ID', 'Payment Date', 'Customer', 'Package', 'Trainer', 'Type', 'Amount', 'Notes'],
      rows.map(r => [r.id, r.payment_date, r.customer_name, r.package_name, r.trainer_name, r.payment_type, r.amount, r.notes || '']));
  }

  if (type === 'trainers') {
    const [rows] = await pool.query(`
      SELECT id, employee_id, name, email, phone, status, is_verified, created_at
      FROM trainers ORDER BY created_at DESC
    `);
    return sendCsv(res, downloadName('trainers', 'csv'),
      ['ID', 'Employee ID', 'Name', 'Email', 'Phone', 'Status', 'Verified', 'Created At'],
      rows.map(r => [r.id, r.employee_id, r.name, r.email, r.phone || '', r.status, r.is_verified ? 'Yes' : 'No', r.created_at]));
  }

  if (type === 'progress') {
    const [rows] = await pool.query(`
      SELECT pe.id, c.full_name AS customer_name, pe.entry_date, pe.weight_kg, pe.body_fat_pct,
             pe.chest_cm, pe.waist_cm, pe.hips_cm, pe.arms_cm, pe.thighs_cm,
             pe.notes, pe.photo_path, pe.recorded_by_role, pe.created_at
      FROM progress_entries pe
      JOIN customers c ON c.id = pe.customer_id
      ORDER BY pe.entry_date DESC
    `);
    return sendCsv(res, downloadName('progress', 'csv'),
      ['ID', 'Customer', 'Date', 'Weight (kg)', 'Body Fat (%)', 'Chest (cm)', 'Waist (cm)', 'Hips (cm)', 'Arms (cm)', 'Thighs (cm)', 'Notes', 'Photo', 'Recorded By', 'Created At'],
      rows.map(r => [r.id, r.customer_name, r.entry_date, r.weight_kg, r.body_fat_pct, r.chest_cm, r.waist_cm, r.hips_cm, r.arms_cm, r.thighs_cm, r.notes || '', r.photo_path || '', r.recorded_by_role, r.created_at]));
  }

  if (type === 'packages') {
    const [rows] = await pool.query(`
      SELECT id, name, duration_days, price, description, is_active, created_at
      FROM packages ORDER BY duration_days ASC
    `);
    return sendCsv(res, downloadName('packages', 'csv'),
      ['ID', 'Name', 'Duration (days)', 'Price', 'Description', 'Active', 'Created At'],
      rows.map(r => [r.id, r.name, r.duration_days, r.price, r.description || '', r.is_active ? 'Yes' : 'No', r.created_at]));
  }

  res.status(400).json({ error: 'Unknown export type. Use clients, transactions, trainers, progress, or packages.' });
}));

// Full JSON backup of application data (no password hashes).
router.get('/backup', asyncHandler(async (req, res) => {
  const [owners] = await pool.query('SELECT id, name, email, created_at FROM owners ORDER BY id');
  const [trainers] = await pool.query('SELECT id, employee_id, name, email, phone, status, is_verified, created_at, updated_at FROM trainers ORDER BY id');
  const [packages] = await pool.query('SELECT * FROM packages ORDER BY id');
  const [customers] = await pool.query('SELECT * FROM customers ORDER BY id');
  const [transactions] = await pool.query('SELECT * FROM transactions ORDER BY id');
  const [progress] = await pool.query('SELECT * FROM progress_entries ORDER BY id');

  const payload = {
    application: '365 FITNESS',
    version: 1,
    exportedAt: new Date().toISOString(),
    tables: { owners, trainers, packages, customers, transactions, progress_entries: progress }
  };
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${downloadName('backup', 'json')}"`);
  res.send(JSON.stringify(payload, null, 2));
}));

// ---------- Expiry status operations ----------

router.post('/expiry/run', asyncHandler(async (req, res) => {
  const { runExpiryCheck } = require('../jobs/expiryJob');
  const result = await runExpiryCheck();
  res.json({ message: 'Expiry check complete', ...result });
}));

module.exports = router;
