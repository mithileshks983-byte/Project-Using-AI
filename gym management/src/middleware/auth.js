const jwt = require('jsonwebtoken');

const JWT_SECRET = process.env.JWT_SECRET || 'dev_secret_change_me';
const ALLOWED_ROLES = ['owner', 'trainer'];

function signToken(payload) {
  if (!ALLOWED_ROLES.includes(payload.role)) {
    throw new Error('Invalid role');
  }
  return jwt.sign(payload, JWT_SECRET, { expiresIn: '8h' });
}

function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'Authentication required' });

  try {
    const payload = jwt.verify(token, JWT_SECRET);
    // Reject old customer tokens and any role outside Owner/Trainer.
    if (!ALLOWED_ROLES.includes(payload.role)) {
      return res.status(403).json({ error: 'This portal is for Owner and Trainer accounts only' });
    }
    req.user = payload;
    next();
  } catch (err) {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Forbidden: insufficient permissions' });
    }
    next();
  };
}

// Owner and Trainer are the only staff roles allowed to manage client records.
const requireStaff = requireRole('owner', 'trainer');
const requireOwner = requireRole('owner');

module.exports = {
  ALLOWED_ROLES,
  signToken,
  requireAuth,
  requireRole,
  requireStaff,
  requireOwner
};
