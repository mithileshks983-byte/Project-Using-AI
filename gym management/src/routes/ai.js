const express = require('express');
const { requireAuth, requireStaff } = require('../middleware/auth');
const { asyncHandler } = require('../utils/helpers');
const ai = require('../services/aiService');

const router = express.Router();

// Lightweight in-memory rate limits for public AI usage.
const buckets = new Map();
const HELP_LIMIT = Number(process.env.AI_HELP_LIMIT || 30);
const TOOL_LIMIT = Number(process.env.AI_TOOL_LIMIT || 60);
const WINDOW_MS = 60 * 60 * 1000;

function rateLimit(kind, limit) {
  return (req, res, next) => {
    const ip = req.headers['x-forwarded-for']?.split(',')[0]?.trim() || req.socket.remoteAddress || 'unknown';
    const key = `${kind}:${ip}`;
    const now = Date.now();
    const bucket = buckets.get(key) || { count: 0, resetAt: now + WINDOW_MS };

    if (now > bucket.resetAt) {
      bucket.count = 0;
      bucket.resetAt = now + WINDOW_MS;
    }

    bucket.count += 1;
    buckets.set(key, bucket);

    if (bucket.count > limit) {
      const minutes = Math.ceil((bucket.resetAt - now) / 60000);
      return res.status(429).json({ error: `Too many AI requests. Please try again in ${minutes} minutes.` });
    }
    next();
  };
}

// Public 365 FITNESS help-agent chat. Uses OpenAI or Gemini when configured.
router.post('/help', rateLimit('help', HELP_LIMIT), asyncHandler(async (req, res) => {
  const result = await ai.chat({ messages: req.body?.messages });
  res.json({
    ...result,
    aiConfigured: ai.isAIConfigured(),
    provider: result.provider || ai.aiProviderConfig().provider
  });
}));

// The AI chat widget calls these tools directly, so they are available to
// visitors too. Rate limited per IP to prevent abuse.
router.post('/workout-plan', rateLimit('tool', TOOL_LIMIT), asyncHandler(async (req, res) => {
  const { goal, experienceLevel, daysPerWeek, equipment, injuries } = req.body || {};
  const plan = await ai.workoutPlan({ goal, experienceLevel, daysPerWeek, equipment, injuries });
  res.json({ plan });
}));

router.post('/diet-plan', rateLimit('tool', TOOL_LIMIT), asyncHandler(async (req, res) => {
  const { goal, dietaryPreference, calorieTarget, allergies } = req.body || {};
  const plan = await ai.dietPlan({ goal, dietaryPreference, calorieTarget, allergies });
  res.json({ plan });
}));

router.post('/bmi-check', rateLimit('tool', TOOL_LIMIT), asyncHandler(async (req, res) => {
  const { heightCm, weightKg, progressEntries } = req.body || {};
  const result = await ai.bmiCheck({ heightCm, weightKg, progressEntries });
  res.json({ result });
}));

// Staff-only secured aliases are kept for authenticated dashboards/integrations.
router.post('/secure/workout-plan', requireAuth, requireStaff, asyncHandler(async (req, res) => {
  const { goal, experienceLevel, daysPerWeek, equipment, injuries } = req.body || {};
  const plan = await ai.workoutPlan({ goal, experienceLevel, daysPerWeek, equipment, injuries });
  res.json({ plan });
}));

router.post('/secure/diet-plan', requireAuth, requireStaff, asyncHandler(async (req, res) => {
  const { goal, dietaryPreference, calorieTarget, allergies } = req.body || {};
  const plan = await ai.dietPlan({ goal, dietaryPreference, calorieTarget, allergies });
  res.json({ plan });
}));

router.post('/secure/bmi-check', requireAuth, requireStaff, asyncHandler(async (req, res) => {
  const { heightCm, weightKg, progressEntries } = req.body || {};
  const result = await ai.bmiCheck({ heightCm, weightKg, progressEntries });
  res.json({ result });
}));

module.exports = router;
