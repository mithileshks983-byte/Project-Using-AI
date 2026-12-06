const express = require('express');
const bcrypt = require('bcryptjs');
const pool = require('../config/db');
const { signToken, requireAuth } = require('../middleware/auth');
const { asyncHandler, generateOtp, logActivity } = require('../utils/helpers');
const { sendNotification } = require('../services/notificationService');

const router = express.Router();
const RESETTABLE_ROLES = ['owner', 'trainer'];

// Owner login: email + password.
router.post('/owner/login', asyncHandler(async (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) {
    return res.status(400).json({ error: 'Email and password are required' });
  }

  const [rows] = await pool.query(
    'SELECT id, name, email, password_hash FROM owners WHERE email = ? LIMIT 1',
    [String(email).toLowerCase().trim()]
  );
  const owner = rows[0];

  if (!owner || !(await bcrypt.compare(String(password), owner.password_hash))) {
    return res.status(401).json({ error: 'Invalid credentials' });
  }

  const user = { id: owner.id, role: 'owner', name: owner.name, email: owner.email };
  await pool.query('UPDATE owners SET last_login_at = NOW() WHERE id = ?', [owner.id]);
  await logActivity({ actorType: 'owner', actorId: owner.id, action: 'login', entityType: 'owner', entityId: owner.id });
  res.json({ token: signToken(user), user });
}));

// Trainer login: Employee ID + password. Direct login, no OTP.
router.post('/trainer/login', asyncHandler(async (req, res) => {
  const { employeeId, password } = req.body || {};
  if (!employeeId || !password) {
    return res.status(400).json({ error: 'Employee ID and password are required' });
  }

  const [rows] = await pool.query(
    'SELECT id, employee_id, name, email, password_hash, status FROM trainers WHERE employee_id = ? LIMIT 1',
    [String(employeeId).trim()]
  );
  const trainer = rows[0];

  if (!trainer || !(await bcrypt.compare(String(password), trainer.password_hash))) {
    return res.status(401).json({ error: 'Invalid credentials' });
  }
  if (trainer.status !== 'approved') {
    return res.status(403).json({ error: `Trainer account is ${trainer.status}. Owner approval required.` });
  }

  await pool.query('UPDATE trainers SET is_verified = 1, last_login_at = NOW() WHERE id = ?', [trainer.id]);
  await logActivity({ actorType: 'trainer', actorId: trainer.id, action: 'login', entityType: 'trainer', entityId: trainer.id });

  const user = {
    id: trainer.id,
    role: 'trainer',
    name: trainer.name,
    email: trainer.email,
    employeeId: trainer.employee_id
  };
  res.json({ token: signToken(user), user });
}));

// Optional trainer self-registration. New accounts remain pending until Owner approval.
router.post('/trainer/register', asyncHandler(async (req, res) => {
  const { employeeId, name, email, phone, password } = req.body || {};
  if (!employeeId || !name || !email || !password) {
    return res.status(400).json({ error: 'employeeId, name, email, and password are required' });
  }
  if (String(password).length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters' });
  }

  const hash = await bcrypt.hash(String(password), 10);
  try {
    await pool.query(
      `INSERT INTO trainers
         (employee_id, name, email, phone, password_hash, status, is_verified)
       VALUES (?, ?, ?, ?, ?, 'pending', 0)`,
      [
        String(employeeId).trim(),
        String(name).trim(),
        String(email).toLowerCase().trim(),
        phone ? String(phone).trim() : null,
        hash
      ]
    );
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ error: 'Employee ID or email already exists' });
    }
    throw err;
  }

  res.status(201).json({ message: 'Registration submitted. Wait for owner approval before logging in.' });
}));

// Forgot password: Owner or Trainer only.
router.post('/forgot-password', asyncHandler(async (req, res) => {
  const { userType, identifier } = req.body || {};
  if (!RESETTABLE_ROLES.includes(userType)) {
    return res.status(400).json({ error: 'userType must be owner or trainer' });
  }
  if (!identifier) return res.status(400).json({ error: 'Identifier is required' });

  const idf = String(identifier).trim();
  let user;
  if (userType === 'owner') {
    [[user]] = await pool.query(
      'SELECT id, email, name FROM owners WHERE LOWER(email) = LOWER(?) LIMIT 1',
      [idf]
    );
  } else {
    [[user]] = await pool.query(
      `SELECT id, email, phone, name FROM trainers
       WHERE employee_id = ? OR LOWER(email) = LOWER(?) LIMIT 1`,
      [idf, idf]
    );
  }

  const genericMsg = {
    message: 'If the account exists, a reset code has been sent to the registered mobile/email.'
  };
  if (!user) return res.json(genericMsg);

  const code = generateOtp();
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000);
  await pool.query(
    'INSERT INTO password_resets (user_type, user_id, code, expires_at) VALUES (?, ?, ?, ?)',
    [userType, user.id, code, expiresAt]
  );
  await sendNotification({
    toEmail: user.email,
    toPhone: user.phone,
    subject: '365 FITNESS Password Reset Code',
    text: `Your 365 FITNESS password reset code is ${code}. It expires in 10 minutes.`
  });
  console.log(`[auth] Password reset code for ${userType}#${user.id}: ${code}`);

  res.json(genericMsg);
}));

// Reset password: Owner or Trainer only.
router.post('/reset-password', asyncHandler(async (req, res) => {
  const { userType, identifier, code, newPassword } = req.body || {};
  if (!RESETTABLE_ROLES.includes(userType)) {
    return res.status(400).json({ error: 'userType must be owner or trainer' });
  }
  if (!identifier || !code || !newPassword) {
    return res.status(400).json({ error: 'identifier, code, and newPassword are required' });
  }
  if (String(newPassword).length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters' });
  }

  const idf = String(identifier).trim();
  let user;
  if (userType === 'owner') {
    [[user]] = await pool.query(
      'SELECT id FROM owners WHERE LOWER(email) = LOWER(?) LIMIT 1',
      [idf]
    );
  } else {
    [[user]] = await pool.query(
      `SELECT id FROM trainers
       WHERE employee_id = ? OR LOWER(email) = LOWER(?) LIMIT 1`,
      [idf, idf]
    );
  }
  if (!user) return res.status(400).json({ error: 'Invalid reset request' });

  const [rows] = await pool.query(
    `SELECT id FROM password_resets
     WHERE user_type = ? AND user_id = ? AND code = ?
       AND consumed_at IS NULL AND expires_at > NOW()
     ORDER BY id DESC LIMIT 1`,
    [userType, user.id, String(code).trim()]
  );
  const reset = rows[0];
  if (!reset) return res.status(400).json({ error: 'Invalid or expired reset code' });

  const hash = await bcrypt.hash(String(newPassword), 10);
  const table = userType === 'owner' ? 'owners' : 'trainers';
  await pool.query(`UPDATE ${table} SET password_hash = ? WHERE id = ?`, [hash, user.id]);
  await pool.query('UPDATE password_resets SET consumed_at = NOW() WHERE id = ?', [reset.id]);

  res.json({ message: 'Password reset successful. You can now login.' });
}));

router.get('/me', requireAuth, asyncHandler(async (req, res) => {
  res.json({ user: req.user });
}));

module.exports = router;
