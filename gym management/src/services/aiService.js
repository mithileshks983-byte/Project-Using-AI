const AI_API_KEY = process.env.AI_API_KEY;

function clamp(n, min, max) { return Math.max(min, Math.min(max, n)); }

function bmiCategory(bmi) {
  if (bmi < 18.5) return { category: 'Underweight', advice: 'Focus on a calorie surplus with strength training and protein-rich meals. Aim for gradual weight gain of 0.25-0.5 kg/week.' };
  if (bmi < 25) return { category: 'Normal', advice: 'Great range. Maintain with balanced nutrition, consistent training, and 7-8 hours of sleep.' };
  if (bmi < 30) return { category: 'Overweight', advice: 'Aim for a modest calorie deficit, prioritize protein, and combine resistance training with cardio 3-5 days/week.' };
  return { category: 'Obese', advice: 'Start with low-impact activity (walking, cycling), a sustainable calorie deficit, and consult a healthcare professional for a personalized plan.' };
}

function calculateBmi(heightCm, weightKg) {
  const h = Number(heightCm) / 100;
  const w = Number(weightKg);
  if (!h || !w || h <= 0 || w <= 0) throw new Error('Valid height and weight are required');
  const bmi = w / (h * h);
  const info = bmiCategory(bmi);
  return {
    heightCm: Number(heightCm),
    weightKg: Number(weightKg),
    bmi: Number(bmi.toFixed(1)),
    category: info.category,
    advice: info.advice,
    idealWeightRange: {
      min: Number((18.5 * h * h).toFixed(1)),
      max: Number((24.9 * h * h).toFixed(1))
    }
  };
}

function pick(arr, n) { return arr.slice(0, n); }

function generateWorkoutPlan(input) {
  const goal = String(input.goal || 'general fitness').toLowerCase();
  const level = String(input.experienceLevel || 'beginner').toLowerCase();
  const days = clamp(Number(input.daysPerWeek || 4), 2, 6);
  const equipment = String(input.equipment || 'gym').toLowerCase();
  const injuries = String(input.injuries || 'none').toLowerCase();

  const lowImpact = /knee|back|shoulder|injur|pain/.test(injuries) && injuries !== 'none';
  const sets = level === 'beginner' ? '3 x 10-12' : level === 'intermediate' ? '4 x 8-12' : '4-5 x 6-10';
  const rest = goal.includes('strength') ? '90-120 sec' : goal.includes('loss') ? '45-60 sec' : '60-90 sec';

  const templates = {
    gym: {
      push: ['Bench Press / Machine Press', 'Incline Dumbbell Press', 'Shoulder Press', 'Tricep Pushdown', 'Lateral Raises'],
      pull: ['Lat Pulldown / Assisted Pull-up', 'Seated Cable Row', 'Face Pulls', 'Dumbbell Curl', 'Hammer Curl'],
      legs: ['Goblet Squat / Leg Press', 'Romanian Deadlift', lowImpact ? 'Glute Bridge' : 'Walking Lunges', 'Leg Curl', 'Calf Raises'],
      full: ['Squat / Leg Press', 'Push-ups / Chest Press', 'Lat Pulldown / Row', 'Plank', 'Glute Bridge'],
      cardio: [lowImpact ? 'Stationary Bike 20 min' : 'Treadmill Intervals 15 min', 'Core Circuit', 'Stretching & Mobility']
    },
    home: {
      push: ['Push-ups', 'Pike Push-ups', 'Chair Dips', 'Wall Shoulder Taps', 'Tricep Dips'],
      pull: ['Resistance Band Rows', 'Superman Hold', 'Reverse Snow Angels', 'Towel Curls', 'Back Extensions'],
      legs: ['Bodyweight Squats', 'Glute Bridges', lowImpact ? 'Wall Sit' : 'Reverse Lunges', 'Calf Raises', 'Side Leg Raises'],
      full: ['Squats', 'Push-ups', 'Glute Bridge', 'Plank', 'Mountain Climbers (slow if needed)'],
      cardio: [lowImpact ? 'Brisk Walk 25 min' : 'Jump Rope / High Knees 12 min', 'Core Circuit', 'Stretching & Mobility']
    }
  };

  const env = /home|no equipment|bodyweight/.test(equipment) ? 'home' : 'gym';
  const t = templates[env];
  const split = days <= 3 ? ['Full Body', 'Cardio + Core', 'Full Body', 'Active Recovery'] :
                days === 4 ? ['Push', 'Pull', 'Legs', 'Cardio + Core'] :
                days === 5 ? ['Push', 'Pull', 'Legs', 'Upper Full Body', 'Cardio + Core'] :
                             ['Push', 'Pull', 'Legs', 'Push', 'Pull', 'Cardio + Core'];

  const dayPlans = split.slice(0, days).map((name, i) => {
    let exercises;
    if (name.includes('Push')) exercises = t.push;
    else if (name.includes('Pull')) exercises = t.pull;
    else if (name.includes('Legs')) exercises = t.legs;
    else if (name.includes('Cardio')) exercises = t.cardio;
    else if (name.includes('Recovery')) exercises = ['Light Walk 20-30 min', 'Mobility Flow', 'Foam Rolling / Stretching', 'Breathing & Recovery'];
    else exercises = t.full;
    return {
      day: `Day ${i + 1}`,
      focus: name,
      duration: '45-60 min',
      exercises: exercises.map(ex => ({ name: ex, sets: name.includes('Recovery') || ex.includes('min') ? '1' : sets, reps: ex.includes('Plank') ? '30-45 sec' : ex.includes('min') ? '-' : (goal.includes('strength') ? '6-10' : '10-15'), rest }))
    };
  });

  const notes = [
    `Goal: ${input.goal || 'General fitness'} | Level: ${input.experienceLevel || 'Beginner'} | Equipment: ${env === 'home' ? 'Home/Bodyweight' : 'Gym'}.`,
    lowImpact ? 'Injury-aware mode: low-impact alternatives selected. Avoid movements that cause sharp pain.' : 'Warm up 5-8 minutes before each session and cool down after.',
    'Progress by increasing reps, weight, or sets when the current workload feels comfortable.'
  ];

  return { planName: '365 FITNESS AI Workout Plan', summary: `${days}-day/week ${env} plan for ${input.goal || 'general fitness'}`, notes, days: dayPlans };
}

function generateDietPlan(input) {
  const goal = String(input.goal || 'maintenance').toLowerCase();
  const pref = String(input.dietaryPreference || 'veg').toLowerCase();
  const calories = clamp(Number(input.calorieTarget || (goal.includes('loss') ? 1800 : goal.includes('gain') ? 2600 : 2200)), 1200, 4000);
  const allergies = String(input.allergies || 'none').toLowerCase();
  const hasDairyAllergy = /dairy|milk|lactose/.test(allergies);
  const hasNutAllergy = /nut|peanut/.test(allergies);

  const protein = Math.round(calories * 0.3 / 4);
  const carbs = Math.round(calories * 0.45 / 4);
  const fats = Math.round(calories * 0.25 / 9);

  const mealBank = {
    veg: {
      breakfast: ['Oats with banana and seeds', 'Paneer/tofu bhurji with whole wheat toast', 'Idli with sambar and chutney'],
      lunch: ['Brown rice, dal, mixed sabzi, salad', 'Roti, rajma/chole, curd, cucumber salad', 'Quinoa bowl with chickpeas and veggies'],
      dinner: ['Grilled paneer/tofu, sautéed vegetables, roti', 'Vegetable khichdi with curd', 'Dal, palak sabzi, 2 rotis, salad'],
      snacks: ['Fruit + roasted chana', 'Greek yogurt/curd with berries', hasNutAllergy ? 'Sprouts chaat' : 'Handful of nuts and an apple']
    },
    'non-veg': {
      breakfast: ['Egg omelette with whole wheat toast', 'Oats with milk and banana', 'Boiled eggs, idli, and sambar'],
      lunch: ['Grilled chicken, brown rice, salad', 'Roti, chicken curry (light oil), vegetables', 'Fish, quinoa, and sautéed greens'],
      dinner: ['Chicken/tofu stir-fry with vegetables', 'Egg curry, 2 rotis, salad', 'Grilled fish, sweet potato, veggies'],
      snacks: ['Boiled eggs + fruit', 'Greek yogurt/curd', hasNutAllergy ? 'Roasted chana' : 'Nuts and fruit']
    },
    vegan: {
      breakfast: ['Oats with soy/almond milk and banana', 'Tofu scramble with whole wheat toast', 'Poha with peanuts omitted if allergic, add peas'],
      lunch: ['Brown rice, dal, mixed sabzi, salad', 'Chickpea quinoa bowl with veggies', 'Roti, tofu curry, salad'],
      dinner: ['Tofu stir-fry with brown rice', 'Lentil soup, roti, sautéed vegetables', 'Chana masala, quinoa, salad'],
      snacks: ['Fruit + roasted chana', 'Hummus with cucumber/carrot', hasNutAllergy ? 'Sprouts salad' : 'Seeds and fruit']
    },
    keto: {
      breakfast: ['Egg omelette with spinach and cheese', 'Paneer bhurji cooked in ghee', 'Avocado and boiled eggs'],
      lunch: ['Grilled chicken/fish with sautéed greens', 'Paneer tikka with salad (no roti/rice)', 'Egg salad with olive oil dressing'],
      dinner: ['Chicken/paneer stir-fry with low-carb veggies', 'Fish curry (coconut base) with cauliflower rice', 'Tofu/paneer with zucchini and mushrooms'],
      snacks: ['Cheese cubes / paneer', hasNutAllergy ? 'Olives and cucumber' : 'Almonds/walnuts (small portion)', 'Greek yogurt (unsweetened)']
    }
  };

  const key = mealBank[pref] ? pref : 'veg';
  const m = mealBank[key];
  const sanitize = (s) => {
    let out = s;
    if (hasDairyAllergy) out = out.replace(/paneer|curd|yogurt|milk|cheese|ghee/gi, 'dairy-free alternative');
    if (hasNutAllergy) out = out.replace(/nuts|almonds|walnuts|peanut/gi, 'seeds/roasted chana');
    return out;
  };

  const split = {
    breakfast: Math.round(calories * 0.25),
    lunch: Math.round(calories * 0.35),
    dinner: Math.round(calories * 0.3),
    snacks: Math.round(calories * 0.1)
  };

  return {
    planName: '365 FITNESS AI Diet Plan',
    summary: `${calories} kcal/day ${key} plan for ${input.goal || 'maintenance'}`,
    macros: { calories, protein: `${protein}g`, carbs: `${carbs}g`, fats: `${fats}g` },
    notes: [
      `Dietary preference: ${key}. Allergies considered: ${input.allergies || 'none'}.`,
      'Adjust portions to hit your calorie target. Drink 2.5-3L water daily.',
      goal.includes('loss') ? 'Prioritize protein and fiber to stay full in a calorie deficit.' : goal.includes('gain') ? 'Add a calorie-dense snack if weight gain is slow.' : 'Keep meals consistent and focus on whole foods.'
    ],
    meals: {
      breakfast: { items: m.breakfast.map(sanitize), calories: split.breakfast, macros: { protein: `${Math.round(protein*0.25)}g`, carbs: `${Math.round(carbs*0.3)}g`, fats: `${Math.round(fats*0.25)}g` } },
      lunch: { items: m.lunch.map(sanitize), calories: split.lunch, macros: { protein: `${Math.round(protein*0.35)}g`, carbs: `${Math.round(carbs*0.35)}g`, fats: `${Math.round(fats*0.35)}g` } },
      dinner: { items: m.dinner.map(sanitize), calories: split.dinner, macros: { protein: `${Math.round(protein*0.3)}g`, carbs: `${Math.round(carbs*0.25)}g`, fats: `${Math.round(fats*0.3)}g` } },
      snacks: { items: m.snacks.map(sanitize), calories: split.snacks, macros: { protein: `${Math.round(protein*0.1)}g`, carbs: `${Math.round(carbs*0.1)}g`, fats: `${Math.round(fats*0.1)}g` } }
    }
  };
}

function analyzeProgress(entries) {
  const clean = (Array.isArray(entries) ? entries : [])
    .map(e => ({ date: String(e.date || '').slice(0,10), weight: Number(e.weight) }))
    .filter(e => e.date && e.weight > 0)
    .sort((a,b) => a.date.localeCompare(b.date));
  if (clean.length < 2) return { trend: 'insufficient_data', message: 'Log at least 2 weight entries to see trend analysis.', entries: clean };
  const first = clean[0].weight;
  const last = clean[clean.length - 1].weight;
  const diff = Number((last - first).toFixed(1));
  const trend = diff < -0.2 ? 'down' : diff > 0.2 ? 'up' : 'stable';
  let suggestion = 'Maintain your current routine and track consistently.';
  if (trend === 'down') suggestion = 'Weight is trending down. Ensure protein intake stays high to preserve muscle.';
  if (trend === 'up') suggestion = 'Weight is trending up. If fat loss is the goal, review calorie intake and add 1-2 cardio sessions.';
  if (trend === 'stable') suggestion = 'Weight is stable. Adjust calories or training intensity based on your goal.';
  return { trend, changeKg: diff, first, last, suggestion, entries: clean };
}

async function maybeCallLLM(system, user) {
  if (!AI_API_KEY) return null;
  try {
    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${AI_API_KEY}` },
      body: JSON.stringify({
        model: 'gpt-4o-mini',
        temperature: 0.4,
        messages: [{ role: 'system', content: system }, { role: 'user', content: user }]
      })
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data.choices?.[0]?.message?.content || null;
  } catch {
    return null;
  }
}

async function workoutPlan(input) {
  const ruleBased = generateWorkoutPlan(input);
  const llm = await maybeCallLLM(
    'You are a certified fitness coach. Return concise JSON with keys: summary, notes (array), days (array of {day,focus,duration,exercises:[{name,sets,reps,rest}]}).',
    `Create a workout plan: ${JSON.stringify(input)}`
  );
  if (llm) {
    try { return { ...ruleBased, ...JSON.parse(llm), source: 'llm+rules' }; } catch { return { ...ruleBased, llmText: llm, source: 'llm+rules' }; }
  }
  return { ...ruleBased, source: 'rule-based' };
}

async function dietPlan(input) {
  const ruleBased = generateDietPlan(input);
  const llm = await maybeCallLLM(
    'You are a nutrition coach. Return concise JSON with keys: summary, macros, notes (array), meals ({breakfast,lunch,dinner,snacks} each with items, calories, macros).',
    `Create a diet plan: ${JSON.stringify(input)}`
  );
  if (llm) {
    try { return { ...ruleBased, ...JSON.parse(llm), source: 'llm+rules' }; } catch { return { ...ruleBased, llmText: llm, source: 'llm+rules' }; }
  }
  return { ...ruleBased, source: 'rule-based' };
}

async function bmiCheck(input) {
  const bmi = calculateBmi(input.heightCm, input.weightKg);
  const progress = analyzeProgress(input.progressEntries || []);
  return { ...bmi, progress, source: AI_API_KEY ? 'rule-based+bmi' : 'rule-based' };
}

module.exports = { workoutPlan, dietPlan, bmiCheck, calculateBmi, analyzeProgress };
