const express = require('express');
const { requireAuth, requireStaff } = require('../middleware/auth');
const { asyncHandler } = require('../utils/helpers');
const ai = require('../services/aiService');

const router = express.Router();

// Lightweight in-memory rate limit for the public help agent.
const helpBuckets = new Map();
const HELP_LIMIT = Number(process.env.AI_HELP_LIMIT || 30);
const HELP_WINDOW_MS = 60 * 60 * 1000;

function helpRateLimit(req, res, next) {
  const ip = req.headers['x-forwarded-for']?.split(',')[0]?.trim() || req.socket.remoteAddress || 'unknown';
  const now = Date.now();
  const bucket = helpBuckets.get(ip) || { count: 0, resetAt: now + HELP_WINDOW_MS };

  if (now > bucket.resetAt) {
    bucket.count = 0;
    bucket.resetAt = now + HELP_WINDOW_MS;
  }

  bucket.count += 1;
  helpBuckets.set(ip, bucket);

  if (bucket.count > HELP_LIMIT) {
    const minutes = Math.ceil((bucket.resetAt - now) / 60000);
    return res.status(429).json({ error: `Too many AI messages. Please try again in ${minutes} minutes.` });
  }
  next();
}

// Public 365 FITNESS help-agent chat. Uses OpenAI or Gemini when configured.
router.post('/help', helpRateLimit, asyncHandler(async (req, res) => {
  const result = await ai.chat({ messages: req.body?.messages });
  res.json({
    ...result,
    aiConfigured: ai.isAIConfigured(),
    provider: result.provider || ai.aiProviderConfig().provider
  });
}));

router.post('/workout-plan', requireAuth, requireStaff, asyncHandler(async (req, res) => {
  const { goal, experienceLevel, daysPerWeek, equipment, injuries } = req.body || {};
  const plan = await ai.workoutPlan({ goal, experienceLevel, daysPerWeek, equipment, injuries });
  res.json({ plan });
}));

router.post('/diet-plan', requireAuth, requireStaff, asyncHandler(async (req, res) => {
  const { goal, dietaryPreference, calorieTarget, allergies } = req.body || {};
  const plan = await ai.dietPlan({ goal, dietaryPreference, calorieTarget, allergies });
  res.json({ plan });
}));

router.post('/bmi-check', requireAuth, requireStaff, asyncHandler(async (req, res) => {
  const { heightCm, weightKg, progressEntries } = req.body || {};
  const result = await ai.bmiCheck({ heightCm, weightKg, progressEntries });
  res.json({ result });
}));

module.exports = router;
