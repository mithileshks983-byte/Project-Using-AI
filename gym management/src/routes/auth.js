const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const pool = require('../config/db');
const { signToken, requireAuth } = require('../middleware/auth');
const { asyncHandler, generateOtp } = require('../utils/helpers');
const { sendNotification } = require('../services/notificationService');

const router = express.Router();
const JWT_SECRET = process.env.JWT_SECRET || 'dev_secret_change_me';

router.post('/owner/login', asyncHandler(async (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) return res.status(400).json({ error: 'Email and password are required' });
  const [rows] = await pool.query('SELECT * FROM owners WHERE email = ?', [email.toLowerCase().trim()]);
  const owner = rows[0];
  if (!owner || !(await bcrypt.compare(password, owner.password_hash))) return res.status(401).json({ error: 'Invalid credentials' });
  const token = signToken({ id: owner.id, role: 'owner', name: owner.name, email: owner.email });
  res.json({ token, user: { id: owner.id, role: 'owner', name: owner.name, email: owner.email } });
}));

router.post('/trainer/register', asyncHandler(async (req, res) => {
  const { employeeId, name, email, phone, password } = req.body || {};
  if (!employeeId || !name || !email || !password) return res.status(400).json({ error: 'employeeId, name, email, and password are required' });
  if (String(password).length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters' });
  const hash = await bcrypt.hash(password, 10);
  try {
    await pool.query('INSERT INTO trainers (employee_id, name, email, phone, password_hash, status) VALUES (?, ?, ?, ?, ?, ?)', [employeeId.trim(), name.trim(), email.toLowerCase().trim(), phone || null, hash, 'pending']);
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'Employee ID or email already exists' });
    throw err;
  }
  res.status(201).json({ message: 'Registration submitted. Wait for owner approval before logging in.' });
}));

router.post('/trainer/login', asyncHandler(async (req, res) => {
  const { employeeId, password } = req.body || {};
  if (!employeeId || !password) return res.status(400).json({ error: 'Employee ID and password are required' });
  const [rows] = await pool.query('SELECT * FROM trainers WHERE employee_id = ?', [employeeId.trim()]);
  const trainer = rows[0];
  if (!trainer || !(await bcrypt.compare(password, trainer.password_hash))) return res.status(401).json({ error: 'Invalid credentials' });
  if (trainer.status !== 'approved') return res.status(403).json({ error: `Trainer account is ${trainer.status}. Owner approval required.` });

  const code = generateOtp();
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000);
  await pool.query('INSERT INTO trainer_verifications (trainer_id, code, expires_at) VALUES (?, ?, ?)', [trainer.id, code, expiresAt]);
  const verificationToken = signToken({ id: trainer.id, role: 'trainer_pending', purpose: 'trainer_verification' });
  await sendNotification({
    toEmail: trainer.email, toPhone: trainer.phone,
    subject: 'Gym Management Trainer Verification Code',
    text: `Your Gym Management verification code is ${code}. It expires in 10 minutes. Do not share this code.`
  });
  console.log(`[auth] Trainer verification OTP for ${trainer.employee_id}: ${code}`);
  res.json({ message: 'Verification code sent to your registered mobile number/email.', verificationToken });
}));

router.post('/trainer/verify', asyncHandler(async (req, res) => {
  const { verificationToken, code } = req.body || {};
  if (!verificationToken || !code) return res.status(400).json({ error: 'verificationToken and code are required' });
  let payload;
  try { payload = jwt.verify(verificationToken, JWT_SECRET); } catch { return res.status(401).json({ error: 'Invalid or expired verification token' }); }
  if (payload.purpose !== 'trainer_verification' || payload.role !== 'trainer_pending') return res.status(401).json({ error: 'Invalid verification token' });
  const [rows] = await pool.query(`SELECT * FROM trainer_verifications WHERE trainer_id = ? AND code = ? AND consumed_at IS NULL AND expires_at > NOW() ORDER BY id DESC LIMIT 1`, [payload.id, String(code).trim()]);
  const record = rows[0];
  if (!record) return res.status(401).json({ error: 'Invalid or expired verification code' });
  await pool.query('UPDATE trainer_verifications SET consumed_at = NOW() WHERE id = ?', [record.id]);
  await pool.query('UPDATE trainers SET is_verified = 1 WHERE id = ?', [payload.id]);
  const [[trainer]] = await pool.query('SELECT id, employee_id, name, email FROM trainers WHERE id = ?', [payload.id]);
  const token = signToken({ id: trainer.id, role: 'trainer', name: trainer.name, email: trainer.email, employeeId: trainer.employee_id });
  res.json({ token, user: { id: trainer.id, role: 'trainer', name: trainer.name, email: trainer.email, employeeId: trainer.employee_id } });
}));

// Customer login (member portal)
router.post('/customer/login', asyncHandler(async (req, res) => {
  const { identifier, password } = req.body || {}; // identifier: email or phone
  if (!identifier || !password) return res.status(400).json({ error: 'Email/phone and password are required' });
  const idf = String(identifier).trim().toLowerCase();
  const [rows] = await pool.query('SELECT * FROM customers WHERE LOWER(email) = ? OR phone = ? LIMIT 1', [idf, String(identifier).trim()]);
  const customer = rows[0];
  if (!customer) return res.status(401).json({ error: 'Invalid credentials' });
  if (!customer.password_hash) return res.status(403).json({ error: 'Account password not set. Please contact your trainer to set a password.' });
  if (!(await bcrypt.compare(password, customer.password_hash))) return res.status(401).json({ error: 'Invalid credentials' });
  const token = signToken({ id: customer.id, role: 'customer', name: customer.full_name, email: customer.email });
  res.json({ token, user: { id: customer.id, role: 'customer', name: customer.full_name, email: customer.email } });
}));

// Forgot password - request OTP
router.post('/forgot-password', asyncHandler(async (req, res) => {
  const { userType, identifier } = req.body || {};
  if (!['owner', 'trainer', 'customer'].includes(userType)) return res.status(400).json({ error: 'Invalid user type' });
  if (!identifier) return res.status(400).json({ error: 'Identifier is required' });
  const idf = String(identifier).trim();
  let user;
  if (userType === 'owner') { [[user]] = await pool.query('SELECT id,email,phone,name FROM owners WHERE LOWER(email)=LOWER(?)', [idf]); }
  if (userType === 'trainer') { [[user]] = await pool.query('SELECT id,email,phone,name FROM trainers WHERE employee_id=? OR LOWER(email)=LOWER(?)', [idf, idf]); }
  if (userType === 'customer') { [[user]] = await pool.query('SELECT id,email,phone,full_name AS name FROM customers WHERE LOWER(email)=LOWER(?) OR phone=?', [idf, idf]); }
  // Always return success message to avoid user enumeration
  if (!user) return res.json({ message: 'If the account exists, a reset code has been sent to the registered mobile/email.' });
  const code = generateOtp();
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000);
  await pool.query('INSERT INTO password_resets (user_type, user_id, code, expires_at) VALUES (?, ?, ?, ?)', [userType, user.id, code, expiresAt]);
  await sendNotification({ toEmail: user.email, toPhone: user.phone, subject: 'Gym Management Password Reset Code', text: `Your Gym Management password reset code is ${code}. It expires in 10 minutes.` });
  console.log(`[auth] Password reset OTP for ${userType}#${user.id}: ${code}`);
  res.json({ message: 'If the account exists, a reset code has been sent to the registered mobile/email.' });
}));

// Forgot password - verify and reset
router.post('/reset-password', asyncHandler(async (req, res) => {
  const { userType, identifier, code, newPassword } = req.body || {};
  if (!['owner', 'trainer', 'customer'].includes(userType)) return res.status(400).json({ error: 'Invalid user type' });
  if (!identifier || !code || !newPassword) return res.status(400).json({ error: 'identifier, code, and newPassword are required' });
  if (String(newPassword).length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters' });
  const idf = String(identifier).trim();
  let user;
  if (userType === 'owner') { [[user]] = await pool.query('SELECT id FROM owners WHERE LOWER(email)=LOWER(?)', [idf]); }
  if (userType === 'trainer') { [[user]] = await pool.query('SELECT id FROM trainers WHERE employee_id=? OR LOWER(email)=LOWER(?)', [idf, idf]); }
  if (userType === 'customer') { [[user]] = await pool.query('SELECT id FROM customers WHERE LOWER(email)=LOWER(?) OR phone=?', [idf, idf]); }
  if (!user) return res.status(400).json({ error: 'Invalid reset request' });
  const [rows] = await pool.query(`SELECT * FROM password_resets WHERE user_type=? AND user_id=? AND code=? AND consumed_at IS NULL AND expires_at > NOW() ORDER BY id DESC LIMIT 1`, [userType, user.id, String(code).trim()]);
  const rec = rows[0];
  if (!rec) return res.status(400).json({ error: 'Invalid or expired reset code' });
  const hash = await bcrypt.hash(newPassword, 10);
  const table = userType === 'owner' ? 'owners' : userType === 'trainer' ? 'trainers' : 'customers';
  await pool.query(`UPDATE ${table} SET password_hash=? WHERE id=?`, [hash, user.id]);
  await pool.query('UPDATE password_resets SET consumed_at=NOW() WHERE id=?', [rec.id]);
  res.json({ message: 'Password reset successful. You can now login.' });
}));

router.get('/me', requireAuth, asyncHandler(async (req, res) => { res.json({ user: req.user }); }));

module.exports = router;
