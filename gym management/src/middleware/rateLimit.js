const { rateLimit } = require('express-rate-limit');

function disabled() {
  return process.env.NODE_ENV === 'test' || process.env.DISABLE_RATE_LIMIT === 'true';
}

/** Small wrapper so tests can disable limiters and all limits stay in one place. */
function makeLimiter({ windowMs, limit, message }) {
  if (disabled()) {
    return (req, res, next) => next();
  }
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { error: message || 'Too many requests. Please try again shortly.' }
  });
}

const loginLimiter = makeLimiter({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  message: 'Too many login attempts. Please wait 15 minutes and try again.'
});

const forgotPasswordLimiter = makeLimiter({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  message: 'Too many reset requests. Please wait a few minutes and try again.'
});

const resetPasswordLimiter = makeLimiter({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  message: 'Too many reset attempts. Please wait a few minutes and try again.'
});

const aiLimiter = makeLimiter({
  windowMs: 60 * 1000,
  limit: 60,
  message: 'AI coach is handling a lot of requests. Please try again in a minute.'
});

module.exports = {
  makeLimiter,
  loginLimiter,
  forgotPasswordLimiter,
  resetPasswordLimiter,
  aiLimiter
};
