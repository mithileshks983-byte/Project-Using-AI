const jwt = require('jsonwebtoken');
const pool = require('../config/db');
const { publicUser } = require('../utils/helpers');

const DEV_SECRET = '365-fitness-development-secret-change-me';
const ROLES = ['owner', 'trainer'];

function getSecret() {
  return process.env.JWT_SECRET || DEV_SECRET;
}

function signToken(user) {
  const expiresIn = process.env.JWT_EXPIRES_IN || '12h';
  return jwt.sign({ id: user.id, role: user.role }, getSecret(), { expiresIn });
}

function extractBearerToken(req) {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) return null;
  const token = header.slice(7).trim();
  return token || null;
}

/**
 * Verify a JWT and load the current Owner/Trainer from PostgreSQL.
 * Customer tokens are never issued and are rejected here.
 */
async function authenticate(req, res, next) {
  const token = extractBearerToken(req);
  if (!token) {
    return res.status(401).json({ error: 'Authentication required. Please log in.' });
  }

  let payload;
  try {
    payload = jwt.verify(token, getSecret());
  } catch {
    return res.status(401).json({ error: 'Your session has expired. Please log in again.' });
  }

  if (!payload || !ROLES.includes(payload.role) || !Number.isInteger(Number(payload.id))) {
    return res.status(401).json({ error: 'Invalid session token.' });
  }

  try {
    if (payload.role === 'owner') {
      const { rows } = await pool.query(
        'SELECT id, name, email FROM owners WHERE id = $1 LIMIT 1',
        [Number(payload.id)]
      );
      if (!rows.length) {
        return res.status(401).json({ error: 'Account no longer exists.' });
      }
      req.user = { ...rows[0], role: 'owner' };
      return next();
    }

    const { rows } = await pool.query(
      `SELECT id, employee_id, name, email, phone, status, is_verified
       FROM trainers WHERE id = $1 LIMIT 1`,
      [Number(payload.id)]
    );
    if (!rows.length) {
      return res.status(401).json({ error: 'Account no longer exists.' });
    }
    if (rows[0].status !== 'approved') {
      return res.status(403).json({
        error:
          rows[0].status === 'pending'
            ? 'Your trainer account is awaiting owner approval.'
            : 'Your trainer account has been rejected. Contact the owner.'
      });
    }
    req.user = { ...rows[0], role: 'trainer' };
    return next();
  } catch (err) {
    return next(err);
  }
}

/** Role guard. Use after `authenticate`. */
function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required. Please log in.' });
    }
    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({ error: 'You do not have permission to perform this action.' });
    }
    return next();
  };
}

const requireOwner = requireRole('owner');
const requireStaff = requireRole('owner', 'trainer');

/** Express 4 async wrapper. */
function asyncHandler(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}

module.exports = {
  DEV_SECRET,
  ROLES,
  getSecret,
  signToken,
  authenticate,
  requireRole,
  requireOwner,
  requireStaff,
  asyncHandler,
  publicUser
};
