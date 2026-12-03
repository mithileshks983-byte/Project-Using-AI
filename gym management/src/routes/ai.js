const express = require('express');
const { requireAuth, requireStaff } = require('../middleware/auth');
const { asyncHandler } = require('../utils/helpers');
const ai = require('../services/aiService');

const router = express.Router();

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
