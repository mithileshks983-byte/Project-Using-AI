const express = require('express');
const { authenticate, requireStaff, asyncHandler } = require('../middleware/auth');
const { aiLimiter } = require('../middleware/rateLimit');
const aiService = require('../services/aiService');

const router = express.Router();

// AI tools are available to both staff roles (Owner + Trainer) from their dashboards.
router.use(authenticate, requireStaff, aiLimiter);

// POST /api/ai/workout-plan
router.post(
  '/workout-plan',
  asyncHandler(async (req, res) => {
    const plan = await aiService.generateWorkoutPlan(req.body || {});
    return res.json(plan);
  })
);

// POST /api/ai/diet-plan
router.post(
  '/diet-plan',
  asyncHandler(async (req, res) => {
    const plan = await aiService.generateDietPlan(req.body || {});
    return res.json(plan);
  })
);

// POST /api/ai/bmi-check
router.post(
  '/bmi-check',
  asyncHandler(async (req, res) => {
    const result = aiService.checkBmi(req.body || {});
    return res.json(result);
  })
);

module.exports = router;
