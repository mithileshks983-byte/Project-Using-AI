const crypto = require('crypto');
const express = require('express');
const bcrypt = require('bcryptjs');
const pool = require('../config/db');
const notificationService = require('../services/notificationService');
const {
  authenticate,
  signToken,
  asyncHandler
} = require('../middleware/auth');
const {
  loginLimiter,
  forgotPasswordLimiter,
  resetPasswordLimiter
} = require('../middleware/rateLimit');
const { publicUser, normalizeEmail } = require('../utils/helpers');

const router = express.Router();

const BCRYPT_ROUNDS = 10;
const RESET_CODE_MINUTES = 15;
const MIN_PASSWORD_LENGTH = 6;
const MAX_PASSWORD_LENGTH = 72;

function cleanString(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function isBcryptHash(value) {
  return typeof value === 'string' && /^\$2[aby]\$\d{2}\$/.test(value);
}

/** Find an Owner or Trainer for login / password reset. Customers are never included. */
async function findAccount(role, identifier) {
  const text = cleanString(identifier);
  if (!text) return null;

  if (role === 'owner') {
    const { rows } = await pool.query(
      'SELECT id, name, email, password_hash FROM owners WHERE LOWER(email) = LOWER($1) LIMIT 1',
      [text]
    );
    return rows[0] || null;
  }

  if (role === 'trainer') {
    const { rows } = await pool.query(
      `SELECT id, employee_id, name, email, phone, status, password_hash
       FROM trainers
       WHERE UPPER(employee_id) = UPPER($1) OR (email IS NOT NULL AND LOWER(email) = LOWER($1))
       LIMIT 1`,
      [text]
    );
    return rows[0] || null;
  }

  return null;
}

function roleLabel(role) {
  return role === 'owner' ? 'Owner' : 'Trainer';
}

// ── Owner login: email + password (works for every owner account) ──
router.post(
  '/owner/login',
  loginLimiter,
  asyncHandler(async (req, res) => {
    const email = normalizeEmail(req.body.email);
    const password = typeof req.body.password === 'string' ? req.body.password : '';

    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }

    const { rows } = await pool.query(
      'SELECT id, name, email, password_hash FROM owners WHERE LOWER(email) = LOWER($1) LIMIT 1',
      [email]
    );
    const owner = rows[0];

    const passwordOk =
      owner && isBcryptHash(owner.password_hash)
        ? await bcrypt.compare(password, owner.password_hash)
        : false;

    if (!owner || !passwordOk) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    await pool.query('UPDATE owners SET last_login_at = NOW() WHERE id = $1', [owner.id]);

    const user = publicUser({ id: owner.id, role: 'owner', name: owner.name, email: owner.email });
    return res.json({ token: signToken(user), user });
  })
);

// ── Trainer login: Employee ID + password, direct (NO OTP) ────
router.post(
  '/trainer/login',
  loginLimiter,
  asyncHandler(async (req, res) => {
    const employeeId = cleanString(req.body.employee_id).toUpperCase();
    const password = typeof req.body.password === 'string' ? req.body.password : '';

    if (!employeeId || !password) {
      return res.status(400).json({ error: 'Employee ID and password are required.' });
    }

    const { rows } = await pool.query(
      `SELECT id, employee_id, name, email, phone, status, is_verified, password_hash
       FROM trainers
       WHERE UPPER(employee_id) = UPPER($1)
       LIMIT 1`,
      [employeeId]
    );
    const trainer = rows[0];

    const passwordOk =
      trainer && isBcryptHash(trainer.password_hash)
        ? await bcrypt.compare(password, trainer.password_hash)
        : false;

    if (!trainer || !passwordOk) {
      return res.status(401).json({ error: 'Invalid Employee ID or password.' });
    }

    if (trainer.status !== 'approved') {
      return res.status(403).json({
        error:
          trainer.status === 'pending'
            ? 'Your trainer account is awaiting owner approval.'
            : 'Your trainer account has been rejected. Contact the owner.'
      });
    }

    await pool.query('UPDATE trainers SET last_login_at = NOW() WHERE id = $1', [trainer.id]);

    const user = publicUser({
      id: trainer.id,
      role: 'trainer',
      name: trainer.name,
      email: trainer.email,
      phone: trainer.phone,
      employee_id: trainer.employee_id,
      status: trainer.status
    });
    return res.json({ token: signToken(user), user });
  })
);

// ── Forgot password: issue a one-time 6-digit code ────────────
router.post(
  '/forgot-password',
  forgotPasswordLimiter,
  asyncHandler(async (req, res) => {
    const role = cleanString(req.body.role).toLowerCase();
    const identifier = cleanString(req.body.identifier || req.body.email || req.body.employee_id);

    const genericMessage =
      'If an account matches those details, a 6-digit reset code has been sent. It expires in 15 minutes.';

    if (!['owner', 'trainer'].includes(role) || !identifier) {
      return res.status(400).json({
        error: 'Choose Owner or Trainer and enter your email or Employee ID.'
      });
    }

    const account = await findAccount(role, identifier);
    if (!account) {
      // Do not reveal whether an account exists.
      return res.json({ message: genericMessage });
    }

    const code = crypto.randomInt(0, 1000000).toString().padStart(6, '0');
    const codeHash = await bcrypt.hash(code, BCRYPT_ROUNDS);
    const expiresAt = new Date(Date.now() + RESET_CODE_MINUTES * 60000).toISOString();

    await pool.query(
      `UPDATE password_resets
       SET used_at = NOW()
       WHERE user_type = $1 AND user_id = $2 AND used_at IS NULL`,
      [role, account.id]
    );
    await pool.query(
      `INSERT INTO password_resets (user_type, user_id, code_hash, expires_at)
       VALUES ($1, $2, $3, $4::timestamptz)`,
      [role, account.id, codeHash, expiresAt]
    );

    const delivery = await notificationService.sendPasswordReset({
      userType: role,
      user: account,
      code
    });

    const payload = { message: genericMessage, role, expires_in_minutes: RESET_CODE_MINUTES };

    // Local development convenience when no real delivery channel is configured
    // (or every configured channel failed). Never exposed in production.
    if (process.env.NODE_ENV !== 'production' && (!delivery.configured || delivery.sent === 0)) {
      payload.dev_code = code;
      payload.dev_note = delivery.configured
        ? 'Delivery failed in development. Use this code or check the server console.'
        : 'No SMTP/SMS provider is configured. Use this development code (also printed in the server console).';
    }

    return res.json(payload);
  })
);

// ── Reset password with the one-time code ─────────────────────
router.post(
  '/reset-password',
  resetPasswordLimiter,
  asyncHandler(async (req, res) => {
    const role = cleanString(req.body.role).toLowerCase();
    const identifier = cleanString(req.body.identifier || req.body.email || req.body.employee_id);
    const code = cleanString(req.body.code);
    const newPassword = typeof req.body.new_password === 'string' ? req.body.new_password : '';

    if (!['owner', 'trainer'].includes(role) || !identifier || !code) {
      return res.status(400).json({ error: 'Role, email/Employee ID and reset code are required.' });
    }
    if (!/^\d{6}$/.test(code)) {
      return res.status(400).json({ error: 'Enter the 6-digit reset code.' });
    }
    if (newPassword.length < MIN_PASSWORD_LENGTH) {
      return res.status(400).json({
        error: `New password must be at least ${MIN_PASSWORD_LENGTH} characters.`
      });
    }
    if (newPassword.length > MAX_PASSWORD_LENGTH) {
      return res.status(400).json({
        error: `New password must be at most ${MAX_PASSWORD_LENGTH} characters.`
      });
    }

    const account = await findAccount(role, identifier);
    if (!account) {
      return res.status(400).json({ error: 'Invalid or expired reset code.' });
    }

    const { rows: resets } = await pool.query(
      `SELECT id, code_hash, expires_at, (expires_at > NOW()) AS still_valid
       FROM password_resets
       WHERE user_type = $1 AND user_id = $2 AND used_at IS NULL
       ORDER BY id DESC
       LIMIT 1`,
      [role, account.id]
    );
    const reset = resets[0];

    if (!reset || reset.still_valid !== true) {
      return res.status(400).json({ error: 'Invalid or expired reset code. Request a new one.' });
    }

    const codeOk = await bcrypt.compare(code, reset.code_hash);
    if (!codeOk) {
      return res.status(400).json({ error: 'Invalid or expired reset code.' });
    }

    const passwordHash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
    const table = role === 'owner' ? 'owners' : 'trainers';

    await pool.query(`UPDATE ${table} SET password_hash = $1 WHERE id = $2`, [
      passwordHash,
      account.id
    ]);
    await pool.query(
      `UPDATE password_resets
       SET used_at = NOW()
       WHERE user_type = $1 AND user_id = $2 AND used_at IS NULL`,
      [role, account.id]
    );

    return res.json({
      message: `${roleLabel(role)} password updated successfully. You can now log in with your new password.`
    });
  })
);

// ── Current session ───────────────────────────────────────────
router.get(
  '/me',
  authenticate,
  asyncHandler(async (req, res) => {
    return res.json({ user: publicUser(req.user) });
  })
);

// NOTE: There is intentionally NO /customer/login or customer portal.
// Only Owners and Trainers can authenticate. Clients are managed by staff.

module.exports = router;
