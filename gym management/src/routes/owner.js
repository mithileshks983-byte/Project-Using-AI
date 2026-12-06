const express = require('express');
const bcrypt = require('bcryptjs');
const pool = require('../config/db');
const { requireAuth, requireRole } = require('../middleware/auth');
const { asyncHandler, today, logActivity } = require('../utils/helpers');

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
  const [[due]] = await pool.query(`
    SELECT COUNT(*) AS pendingPayments FROM customers WHERE balance_due > 0
  `);
  const [[counts]] = await pool.query(`
    SELECT
      (SELECT COUNT(*) FROM customers) AS totalCustomers,
      (SELECT COUNT(*) FROM customers WHERE status='Active') AS activeMembers,
      (SELECT COUNT(*) FROM trainers WHERE status='approved') AS approvedTrainers,
      (SELECT COUNT(*) FROM trainers WHERE status='pending') AS pendingTrainers
  `);
  res.json({ ...totals, ...pending, ...due, ...counts });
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
  await logActivity({ actorType: 'owner', actorId: req.user.id, action: 'trainer_status', entityType: 'trainer', entityId: id, details: { status } });
  res.json({ message: `Trainer ${status}` });
}));

// Owner can reset any trainer's password without trainer verification.
router.put('/trainers/:id/password', asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const { password } = req.body || {};
  if (!password) return res.status(400).json({ error: 'Password is required' });
  if (String(password).length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters' });
  }

  const [[trainer]] = await pool.query('SELECT id, name, employee_id FROM trainers WHERE id = ?', [id]);
  if (!trainer) return res.status(404).json({ error: 'Trainer not found' });

  const hash = await bcrypt.hash(String(password), 10);
  await pool.query('UPDATE trainers SET password_hash = ?, password_changed_at = NOW() WHERE id = ?', [hash, id]);
  await logActivity({ actorType: 'owner', actorId: req.user.id, action: 'reset_trainer_password', entityType: 'trainer', entityId: id, details: { trainerName: trainer.name, employeeId: trainer.employee_id } });
  res.json({ message: 'Trainer password reset successfully' });
}));

// Owner can edit trainer details (name, email, phone, password, status).
router.put('/trainers/:id', asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const { name, email, phone, password, status } = req.body || {};
  const missing = [];
  if (!name || !String(name).trim()) missing.push('Name');
  if (missing.length) return res.status(400).json({ error: 'Missing fields: ' + missing.join(', ') });

  const [[trainer]] = await pool.query('SELECT id, employee_id FROM trainers WHERE id = ?', [id]);
  if (!trainer) return res.status(404).json({ error: 'Trainer not found' });

  const updates = [];
  const params = [];
  if (name) { updates.push('name = ?'); params.push(String(name).trim()); }
  if (email !== undefined) { updates.push('email = ?'); params.push(email ? String(email).toLowerCase().trim() : null); }
  if (phone !== undefined) { updates.push('phone = ?'); params.push(phone ? String(phone).trim() : null); }
  if (status && ['approved', 'pending', 'rejected'].includes(status)) { updates.push('status = ?'); params.push(status); }
  if (password) {
    if (String(password).length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters' });
    }
    updates.push('password_hash = ?, password_changed_at = NOW()');
    params.push(await bcrypt.hash(String(password), 10));
  }
  if (updates.length === 0) {
    return res.status(400).json({ error: 'No fields to update' });
  }
  params.push(id);

  try {
    await pool.query(`UPDATE trainers SET ${updates.join(', ')} WHERE id = ?`, params);
    await logActivity({ actorType: 'owner', actorId: req.user.id, action: 'update_trainer', entityType: 'trainer', entityId: id, details: { name, email, phone, status, passwordChanged: !!password } });
    const [[updated]] = await pool.query(
      'SELECT id, employee_id, name, email, phone, status, is_verified, created_at FROM trainers WHERE id = ?',
      [id]
    );
    res.json({ message: 'Trainer updated', trainer: updated });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ error: 'Employee ID or email already exists' });
    }
    throw err;
  }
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
    await logActivity({ actorType: 'owner', actorId: req.user.id, action: 'create_trainer', entityType: 'trainer', entityId: result.insertId, details: { employeeId: String(employeeId).trim(), name: String(name).trim() } });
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
  await logActivity({ actorType: 'owner', actorId: req.user.id, action: 'delete_trainer', entityType: 'trainer', entityId: id, details: { name: trainer.name, employeeId: trainer.employee_id } });
  res.json({ message: 'Trainer deleted' });
}));

// Owner accounts (partnership). Any owner can add another owner account.
router.get('/owners', asyncHandler(async (req, res) => {
  const [rows] = await pool.query(
    'SELECT id, name, email, phone, role, photo_path, last_login_at, created_at FROM owners ORDER BY created_at ASC, id ASC'
  );
  res.json({ owners: rows, currentOwnerId: req.user.id });
}));

router.post('/owners', asyncHandler(async (req, res) => {
  const { name, email, password, phone, role } = req.body || {};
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
      'INSERT INTO owners (name, email, password_hash, phone, role) VALUES (?, ?, ?, ?, ?)',
      [String(name).trim(), String(email).toLowerCase().trim(), hash,
        phone ? String(phone).trim() : null,
        role ? String(role).trim() : 'Partner']
    );
    await logActivity({ actorType: 'owner', actorId: req.user.id, action: 'create_owner', entityType: 'owner', entityId: result.insertId, details: { email: String(email).toLowerCase().trim(), role: role ? String(role).trim() : 'Partner' } });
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
  const { name, email, password, phone, role } = req.body || {};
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
        'UPDATE owners SET name = ?, email = ?, password_hash = ?, phone = ?, role = ?, password_changed_at = NOW() WHERE id = ?',
        [String(name).trim(), String(email).toLowerCase().trim(), hash,
          phone ? String(phone).trim() : null,
          role ? String(role).trim() : 'Partner', id]
      );
    } else {
      await pool.query(
        'UPDATE owners SET name = ?, email = ?, phone = ?, role = ? WHERE id = ?',
        [String(name).trim(), String(email).toLowerCase().trim(),
          phone ? String(phone).trim() : null,
          role ? String(role).trim() : 'Partner', id]
      );
    }
    await logActivity({ actorType: 'owner', actorId: req.user.id, action: 'update_owner', entityType: 'owner', entityId: id, details: { name: String(name).trim(), email: String(email).toLowerCase().trim() } });
    const [[updated]] = await pool.query(
      'SELECT id, name, email, phone, role, created_at FROM owners WHERE id = ?',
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
  await logActivity({ actorType: 'owner', actorId: req.user.id, action: 'remove_owner', entityType: 'owner', entityId: id });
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

// ---------- Payments, dues, renewals ----------

// Partial payment / payment towards dues.
router.post('/customers/:id/payment', asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const { amount, paymentType, notes } = req.body || {};
  if (!amount || Number(amount) <= 0) return res.status(400).json({ error: 'Valid amount is required' });

  const [[customer]] = await pool.query(
    `SELECT c.*, p.name AS package_name, tr.name AS trainer_name
     FROM customers c
     JOIN packages p ON p.id = c.package_id
     LEFT JOIN trainers tr ON tr.id = c.trainer_id
     WHERE c.id = ?`,
    [id]
  );
  if (!customer) return res.status(404).json({ error: 'Customer not found' });

  const payAmount = Number(amount);
  const newAmountPaid = Number(customer.amount_paid || 0) + payAmount;
  const newBalanceDue = Math.max(0, Number(customer.balance_due || 0) - payAmount);

  await pool.query(
    'UPDATE customers SET amount_paid = ?, balance_due = ? WHERE id = ?',
    [newAmountPaid, newBalanceDue, id]
  );

  await pool.query(
    `INSERT INTO transactions
       (customer_id, trainer_id, package_id, amount, payment_date, payment_type, notes)
     VALUES (?, ?, ?, ?, NOW(), ?, ?)`,
    [id, customer.trainer_id, customer.package_id, payAmount,
      paymentType || 'Other', notes || null]
  );

  await logActivity({ actorType: 'owner', actorId: req.user.id, action: 'customer_payment', entityType: 'customer', entityId: id, details: { amount: payAmount, paymentType: paymentType || 'Other', balanceDue: newBalanceDue } });

  res.json({ message: 'Payment recorded', amountPaid: newAmountPaid, balanceDue: newBalanceDue });
}));

// Renew membership: extend end date and record renewal payment.
router.post('/customers/:id/renewal', asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const { packageId, amountPaid, paymentType, notes } = req.body || {};
  if (!packageId) return res.status(400).json({ error: 'Package is required' });

  const [[customer]] = await pool.query('SELECT * FROM customers WHERE id = ?', [id]);
  if (!customer) return res.status(404).json({ error: 'Customer not found' });

  const [[pkg]] = await pool.query('SELECT id, name, duration_days, price FROM packages WHERE id = ? AND is_active = 1', [packageId]);
  if (!pkg) return res.status(400).json({ error: 'Invalid package' });

  const addDays = (dateStr, days) => {
    const d = new Date(dateStr + 'T00:00:00Z');
    d.setUTCDate(d.getUTCDate() + Number(days));
    return d.toISOString().slice(0, 10);
  };

  const startDate = addDays(customer.end_date, 1);
  const endDate = addDays(startDate, pkg.duration_days);
  const payAmount = amountPaid != null ? Number(amountPaid) : Number(pkg.price);
  const newBalanceDue = Math.max(0, Number(pkg.price) - payAmount);

  await pool.query(
    `UPDATE customers
       SET package_id = ?, start_date = ?, end_date = ?,
           amount_paid = ?, balance_due = ?, status = 'Active'
     WHERE id = ?`,
    [pkg.id, startDate, endDate, payAmount, newBalanceDue, id]
  );

  await pool.query(
    `INSERT INTO transactions
       (customer_id, trainer_id, package_id, amount, payment_date, payment_type, notes)
     VALUES (?, ?, ?, ?, NOW(), 'Renewal', ?)`,
    [id, customer.trainer_id, pkg.id, payAmount, notes || null]
  );

  await logActivity({ actorType: 'owner', actorId: req.user.id, action: 'customer_renewal', entityType: 'customer', entityId: id, details: { package: pkg.name, startDate, endDate, amount: payAmount, balanceDue: newBalanceDue } });

  res.json({ message: 'Membership renewed', startDate, endDate, amountPaid: payAmount, balanceDue: newBalanceDue });
}));

// PDF receipt for a transaction.
router.get('/transactions/:id/receipt', asyncHandler(async (req, res) => {
  const PDFDocument = (await import('pdfkit')).default;

  const id = Number(req.params.id);
  const [[tx]] = await pool.query(`
    SELECT t.*, c.full_name AS customer_name, c.phone AS customer_phone,
           p.name AS package_name, p.duration_days,
           tr.name AS trainer_name, tr.employee_id
    FROM transactions t
    JOIN customers c ON c.id = t.customer_id
    JOIN packages p ON p.id = t.package_id
    JOIN trainers tr ON tr.id = t.trainer_id
    WHERE t.id = ?`,
    [id]
  );
  if (!tx) return res.status(404).json({ error: 'Transaction not found' });

  const doc = new PDFDocument({ size: 'A4', margin: 50 });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="365fitness-receipt-${id}.pdf"`);
  doc.pipe(res);

  doc.fontSize(22).fillColor('#c6f21d').text('365 FITNESS', 50, 40);
  doc.fontSize(10).fillColor('#9aa7b7').text('Marsandra, Yelahanka-Doddaballapura Main Road, Near Arjun Hospital, Bengaluru', 50, 70);
  doc.fontSize(16).fillColor('#fff').text('PAYMENT RECEIPT', 50, 95);
  doc.strokeColor('#c6f21d').lineWidth(1).moveTo(50, 110).lineTo(550, 110).stroke();

  doc.fontSize(10).fillColor('#f4f7fb');
  doc.text(`Receipt #: ${tx.id}`, 50, 125);
  doc.text(`Date: ${String(tx.payment_date).slice(0, 16).replace('T', ' ')}`, 50, 138);
  doc.text(`Customer: ${tx.customer_name}`, 50, 151);
  doc.text(`Phone: ${tx.customer_phone || '-'}`, 50, 164);
  doc.text(`Trainer: ${tx.trainer_name} (${tx.employee_id})`, 50, 177);
  doc.text(`Package: ${tx.package_name}`, 50, 190);
  doc.text(`Type: ${tx.payment_type}`, 50, 203);
  doc.text(`Amount: ₹${Number(tx.amount).toLocaleString('en-IN')}`, 50, 216);
  if (tx.notes) doc.text(`Notes: ${tx.notes}`, 50, 229);

  doc.strokeColor('rgba(255,255,255,0.08)').lineWidth(1).moveTo(50, 250).lineTo(550, 250).stroke();
  doc.fontSize(10).fillColor('#9aa7b7').text('Thank you for choosing 365 FITNESS!', 50, 265);
  doc.fontSize(9).text('This is a computer-generated receipt.', 50, 278);

  await logActivity({ actorType: 'owner', actorId: req.user.id, action: 'download_receipt', entityType: 'transaction', entityId: id });
  doc.end();
}));

// ---------- Activity log ----------

router.get('/activity', asyncHandler(async (req, res) => {
  const { limit } = req.query;
  const lim = Math.min(Number(limit || 50), 200);
  const [rows] = await pool.query(
    `SELECT al.*, a.name AS actor_name
     FROM activity_log al
     LEFT JOIN owners a ON a.id = al.actor_id AND al.actor_type = 'owner'
     ORDER BY al.created_at DESC
     LIMIT ?`,
    [lim]
  );
  res.json({ activities: rows });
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
