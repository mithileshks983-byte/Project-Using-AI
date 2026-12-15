/**
 * 365 FITNESS — AI coach service
 *
 * Every tool works fully offline using the rule-based engines below.
 * If AI_API_KEY is configured, workout and diet plans are enhanced through an
 * OpenAI-compatible chat completions endpoint, with automatic fallback to the
 * local engine whenever the call fails or returns an unusable response.
 */

const { todayInTz, isValidDateString, diffDays, round2 } = require('../utils/helpers');

class AiInputError extends Error {
  constructor(message) {
    super(message);
    this.name = 'AiInputError';
    this.status = 400;
  }
}

function text(value, max = 200) {
  return String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function round1(value) {
  return Math.round((Number(value) + Number.EPSILON) * 10) / 10;
}

function uniqueStrings(list, max = 12, maxLength = 300) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const output = [];
  for (const item of list) {
    const value = text(item, maxLength);
    if (value && !seen.has(value.toLowerCase())) {
      seen.add(value.toLowerCase());
      output.push(value);
    }
    if (output.length >= max) break;
  }
  return output;
}

// ─────────────────────────────────────────────────────────────
//  Optional LLM (OpenAI-compatible) integration
// ─────────────────────────────────────────────────────────────

function llmEnabled() {
  return Boolean(text(process.env.AI_API_KEY, 300));
}

function llmConfig() {
  const baseUrl = (process.env.AI_API_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, '');
  return {
    baseUrl,
    model: process.env.AI_MODEL || 'gpt-4o-mini',
    timeoutMs: clamp(Number(process.env.AI_TIMEOUT_MS || 20000), 3000, 60000)
  };
}

async function postChatCompletion(messages, { temperature = 0.5, responseFormat = true } = {}) {
  const { baseUrl, model, timeoutMs } = llmConfig();
  const body = {
    model,
    temperature,
    messages,
    ...(responseFormat ? { response_format: { type: 'json_object' } } : {})
  };

  const response = await fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${process.env.AI_API_KEY}`
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs)
  });

  if (!response.ok) {
    let detail = '';
    try {
      detail = (await response.text()).slice(0, 300);
    } catch {
      /* ignore */
    }
    const error = new Error(`LLM request failed (HTTP ${response.status})${detail ? `: ${detail}` : ''}`);
    error.status = response.status;
    throw error;
  }

  const data = await response.json();
  const content = data?.choices?.[0]?.message?.content;
  if (!content) throw new Error('LLM returned an empty response.');
  return content;
}

function parseJsonFromLlm(raw) {
  let value = String(raw || '').trim();
  value = value.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  const start = value.indexOf('{');
  const end = value.lastIndexOf('}');
  if (start !== -1 && end > start) value = value.slice(start, end + 1);
  return JSON.parse(value);
}

async function askLlmJson(systemPrompt, userPrompt) {
  const messages = [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userPrompt }
  ];
  try {
    const content = await postChatCompletion(messages, { responseFormat: true });
    return parseJsonFromLlm(content);
  } catch (err) {
    // Some OpenAI-compatible providers do not support response_format.
    if (err.status === 400 || err.status === 422) {
      const content = await postChatCompletion(messages, { responseFormat: false });
      return parseJsonFromLlm(content);
    }
    throw err;
  }
}

// ─────────────────────────────────────────────────────────────
//  A. AI WORKOUT PLANNER (local rule-based engine)
// ─────────────────────────────────────────────────────────────

const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

const EQUIPMENT = {
  bodyweight: { level: 0, label: 'Bodyweight only' },
  home: { level: 1, label: 'Home gym (bands, pull-up bar)' },
  dumbbells: { level: 2, label: 'Dumbbells & bench' },
  full_gym: { level: 3, label: 'Full commercial gym' }
};

const GOALS = {
  weight_loss: {
    label: 'Fat Loss',
    title: 'Fat Loss',
    sets: 3,
    reps: '12-15',
    rest: '45-60 sec',
    progression:
      'Keep rest under 60 seconds. When every set feels controlled, add one round to the finisher or 2 reps per set before adding weight.',
    tip: 'Aim for 7,000-9,000 daily steps alongside this plan. Muscle is your metabolic engine — keep the strength work.'
  },
  muscle_gain: {
    label: 'Muscle Gain',
    title: 'Muscle Gain',
    sets: 3,
    reps: '8-12',
    rest: '75-90 sec',
    progression:
      'When you hit the top of the rep range on all sets with clean form, add 2.5 kg (or one tempo rep) next session.',
    tip: 'Eat in a small calorie surplus with 1.6-2.2 g protein per kg of bodyweight and sleep 7-9 hours.'
  },
  strength: {
    label: 'Strength',
    title: 'Strength',
    sets: 4,
    reps: '4-6',
    rest: '120-150 sec',
    progression:
      'Add 2.5-5 kg to the main lifts only when every set reaches the top rep target with solid technique. Keep accessories slower and stricter.',
    tip: 'Strength loves patience: rest fully between heavy sets and film your top set to check bar path and bracing.'
  },
  endurance: {
    label: 'Endurance',
    title: 'Endurance',
    sets: 3,
    reps: '15-20',
    rest: '30-45 sec',
    progression:
      'Reduce rest by 5 seconds each week or add 2 reps per set. Keep the final two reps challenging but repeatable across sets.',
    tip: 'Pair this plan with 2 easy zone-2 cardio sessions (you can hold a conversation) to build your aerobic base.'
  },
  general_fitness: {
    label: 'General Fitness',
    title: 'General Fitness',
    sets: 3,
    reps: '10-12',
    rest: '60-75 sec',
    progression:
      'Progress one thing at a time: add 1-2 reps, slow the lowering phase to 3 seconds, or add a small amount of weight.',
    tip: 'Consistency wins. Three to four focused sessions each week beats one heroic weekend workout.'
  }
};

function ex(name, minLevel, difficulty, tags, cue, hint) {
  return { name, minLevel, difficulty, tags, cue, ...(hint ? { hint } : {}) };
}

const EXERCISES = {
  horizontal_push: [
    ex('Wall Push-Up', 0, 1, [], 'Keep ribs down and stop at a pain-free range.'),
    ex('Incline Push-Up', 0, 1, ['wrist'], 'Hands on a sturdy bench or step; elbows about 45 degrees from the body.'),
    ex('Push-Up', 0, 2, ['shoulder', 'wrist'], 'Elbows about 45 degrees, body in one straight line, full lockout.'),
    ex('Band Chest Press', 1, 2, ['shoulder'], 'Anchor the band behind you and press without shrugging.'),
    ex('Dumbbell Floor Press', 2, 2, ['shoulder', 'wrist'], 'Lower until the upper arms touch the floor; press evenly.'),
    ex('Dumbbell Bench Press', 2, 2, ['shoulder'], 'Shoulder blades pinned; wrists stacked over elbows.'),
    ex('Barbell Bench Press', 3, 3, ['shoulder', 'wrist'], 'Use a spotter or safety pins; brace before every rep.'),
    ex('Machine Chest Press', 3, 1, ['shoulder'], 'Set the handles at mid-chest and keep your back on the pad.')
  ],
  vertical_push: [
    ex('Wall Slides (shoulder-friendly press)', 0, 1, [], 'Move slowly through a pain-free range; stop before any pinch.'),
    ex('Band Overhead Press', 1, 2, ['shoulder'], 'Squeeze glutes and press overhead without arching your lower back.'),
    ex('Pike Push-Up', 0, 3, ['shoulder', 'wrist'], 'Hips high, crown of the head toward the floor between the hands.'),
    ex('Dumbbell Shoulder Press', 2, 2, ['shoulder'], 'Press slightly forward of your ears; ribs stay down.'),
    ex('Landmine Press', 3, 2, [], 'One arm at a time; press up and forward at a 45-degree angle.'),
    ex('Machine Shoulder Press', 3, 1, ['shoulder'], 'Smooth tempo, no bouncing at the bottom.'),
    ex('Barbell Overhead Press', 3, 3, ['shoulder', 'back'], 'Brace hard, squeeze glutes, bar path close to the face.')
  ],
  horizontal_pull: [
    ex('Prone Y-T-W Raise', 0, 1, [], 'Lie face down; lift the arms into a Y, T, then W with thumbs up.'),
    ex('Resistance Band Row', 1, 1, [], 'Pull elbows past your ribs and squeeze the shoulder blades together.'),
    ex('Inverted Row', 1, 2, [], 'Keep a straight line from head to heels; chest to the bar.'),
    ex('Chest-Supported Dumbbell Row', 2, 2, [], 'Lie chest-down on a bench; row toward your hips without shrugging.'),
    ex('Dumbbell One-Arm Row', 2, 2, ['back'], 'Flat back, pull the dumbbell toward your hip pocket.'),
    ex('Seated Cable Row', 3, 1, [], 'Tall chest, pull to the lower ribs, control the return.'),
    ex('Barbell Bent-Over Row', 3, 3, ['back'], 'Hinge to about 45 degrees, brace, and row to the lower ribs.')
  ],
  vertical_pull: [
    ex('Prone Lat Pull (floor)', 0, 1, [], 'Lie face down and pull elbows toward your hips, lifting the chest slightly.'),
    ex('Straight-Arm Band Pulldown', 1, 1, [], 'Soft elbows; pull the band down to your thighs using your lats.'),
    ex('Band Lat Pulldown', 1, 2, ['shoulder'], 'Kneel under the anchor and pull elbows down toward your ribs.'),
    ex('Pull-Up', 1, 3, ['shoulder', 'elbow'], 'Full hang to chin over bar; use a band for assistance if needed.'),
    ex('Lat Pulldown', 3, 1, ['shoulder'], 'Chest tall, pull the bar to your collarbone, no swinging.'),
    ex('Assisted Pull-Up', 3, 2, ['shoulder', 'elbow'], 'Use the assist machine or a strong band; control the lowering phase.')
  ],
  squat: [
    ex('Chair Squat (pain-free depth)', 0, 1, [], 'Sit back to a chair and stand without using momentum.'),
    ex('Bodyweight Squat', 0, 2, ['knee', 'hip'], 'Feet shoulder-width, knees track over toes, chest up.'),
    ex('High-Box Squat (pain-free range)', 1, 1, [], 'Squat to a high box only as deep as feels comfortable.'),
    ex('Goblet Squat', 2, 2, ['knee', 'hip'], 'Hold the dumbbell at your chest; elbows inside the knees at the bottom.'),
    ex('Dumbbell Box Squat', 2, 2, ['knee', 'hip'], 'Touch the box lightly, then drive through the whole foot.'),
    ex('Leg Press', 3, 1, ['knee', 'back'], 'Do not let the lower back round off the pad; press through mid-foot.'),
    ex('Barbell Back Squat', 3, 3, ['knee', 'back', 'hip'], 'Brace, sit between your hips, and keep the bar over mid-foot.')
  ],
  hinge: [
    ex('Glute Bridge', 0, 1, [], 'Squeeze glutes at the top; ribs stay down.'),
    ex('Single-Leg Glute Bridge', 0, 2, [], 'Keep hips level; drive through the heel of the working foot.'),
    ex('Hip Hinge Drill', 0, 1, [], 'Push hips back toward a wall, soft knees, feel the hamstrings load.'),
    ex('Dumbbell Romanian Deadlift', 2, 2, ['back'], 'Hinge until you feel a hamstring stretch; keep the weights close.'),
    ex('Cable Pull-Through', 3, 1, [], 'Hinge back, then snap hips forward and squeeze the glutes.'),
    ex('Barbell Deadlift', 3, 3, ['back', 'knee', 'hip'], 'Bar over mid-foot, brace hard, push the floor away.')
  ],
  lunge: [
    ex('Assisted Sit-to-Stand', 0, 1, [], 'Use the chair arms as needed; stand tall and sit back slowly.'),
    ex('Step-Up to Low Step', 0, 1, ['knee'], 'Drive through the top foot; do not push off the back leg.'),
    ex('Reverse Lunge', 0, 2, ['knee', 'hip', 'ankle'], 'Step back gently and keep 70% of the weight on the front leg.'),
    ex('Dumbbell Reverse Lunge', 2, 2, ['knee', 'ankle'], 'Hold dumbbells at your sides; step back softly and stay tall.'),
    ex('Walking Lunge', 2, 2, ['knee', 'ankle'], 'Short steps, long spine; push through the front heel.'),
    ex('Bulgarian Split Squat', 2, 3, ['knee', 'hip'], 'Rear foot on a bench; lean slightly forward and drive through the front foot.')
  ],
  glute: [
    ex('Clamshell', 0, 1, [], 'Keep hips stacked; open the top knee without rolling back.'),
    ex('Glute Bridge', 0, 1, [], 'Drive through the heels and squeeze at the top for one second.'),
    ex('Standing Band Abduction', 1, 1, [], 'Hold a wall for balance; move the leg out with control.'),
    ex('Dumbbell Hip Thrust', 2, 2, [], 'Chin tucked, ribs down, squeeze glutes at the top.'),
    ex('Cable Kickback', 3, 1, [], 'Slight forward lean; kick back and squeeze without arching the back.')
  ],
  core: [
    ex('Dead Bug', 0, 1, [], 'Press the lower back into the floor; move slowly and breathe out.', '8-10 each side'),
    ex('Bird Dog', 0, 1, [], 'Reach long, not high; keep hips square to the floor.', '8-10 each side'),
    ex('Forearm Plank', 0, 2, ['shoulder'], 'Elbows under shoulders, squeeze glutes, ribs down.', '30-45 sec'),
    ex('Side Plank', 0, 2, ['shoulder'], 'Stack shoulders and hips; lift through the bottom ribs.', '20-30 sec each side'),
    ex('Hollow Hold', 0, 2, ['back'], 'Lower back glued to the floor; raise the arms if it is too hard.', '20-35 sec'),
    ex('Pallof Press', 1, 1, [], 'Resist the twist; press straight out and return slowly.', '10-12 each side'),
    ex('Standing Band Chop', 1, 1, [], 'Rotate from the ribs, not the lower back; control the return.', '10-12 each side'),
    ex('Ab Wheel Rollout', 2, 3, ['back', 'shoulder'], 'Brace hard and only roll as far as you can keep a flat back.', '8-10'),
    ex('Cable Crunch', 3, 1, [], 'Curl the ribs toward the hips; hips stay still.', '12-15')
  ],
  lateral_raise: [
    ex('Wall Slides (shoulder-friendly)', 0, 1, [], 'Keep the back and arms against the wall; slide up in a pain-free range.', '10-12'),
    ex('Band Lateral Raise', 1, 1, ['shoulder'], 'Slight bend in the elbows, lead with the elbows, no shrugging.'),
    ex('Dumbbell Lateral Raise', 2, 2, ['shoulder'], 'Raise to shoulder height, pinkies slightly up, lower with control.'),
    ex('Cable Lateral Raise', 3, 1, ['shoulder'], 'Keep the cable behind your body; smooth, strict reps.')
  ],
  biceps: [
    ex('Towel Isometric Curl', 0, 1, [], 'Hold a towel under a table or with a partner and curl isometrically at 90 degrees.', '20-30 sec'),
    ex('Resistance Band Curl', 1, 1, [], 'Elbows pinned to your sides; squeeze at the top and lower slowly.'),
    ex('Dumbbell Curl', 2, 2, ['elbow'], 'No swinging; rotate palms up as you curl and lower for 3 seconds.'),
    ex('Dumbbell Hammer Curl', 2, 2, ['elbow'], 'Neutral grip; elbows stay close to your ribs.'),
    ex('Cable Curl', 3, 1, ['elbow'], 'Constant tension; full extension without letting the elbows drift forward.')
  ],
  triceps: [
    ex('Towel Isometric Pushdown', 0, 1, [], 'Press a rolled towel down into a table edge and hold a strong contraction.', '20-30 sec'),
    ex('Band Triceps Pushdown', 1, 1, [], 'Light resistance, pain-free range; elbows stay glued to your sides.'),
    ex('Bench Dip', 1, 2, ['shoulder', 'wrist', 'elbow'], 'Hands on the bench edge, elbows back, lower only to a comfortable depth.'),
    ex('Dumbbell Overhead Extension', 2, 2, ['shoulder', 'elbow'], 'Keep elbows narrow; lower behind the head and extend fully.'),
    ex('Cable Rope Pushdown', 3, 1, ['elbow'], 'Split the rope at the bottom; upper arms stay still.')
  ],
  calf: [
    ex('Standing Calf Raise', 0, 1, ['ankle'], 'Rise onto the balls of your feet and pause at the top for one second.'),
    ex('Single-Leg Calf Raise', 0, 2, ['ankle'], 'Hold a wall for balance; full range, slow lowering.'),
    ex('Dumbbell Calf Raise', 2, 2, ['ankle'], 'Hold dumbbells at your sides; keep the knees soft, not bent.'),
    ex('Leg Press Calf Raise', 3, 1, ['ankle', 'knee'], 'Press through the balls of the feet; do not lock the knees.')
  ],
  conditioning: [
    ex('Brisk Walk Intervals', 0, 1, [], 'Walk fast enough to feel warm but still able to speak a sentence.'),
    ex('Step Jacks', 0, 1, [], 'Step one foot out at a time and raise the arms overhead; low impact.'),
    ex('Shadow Boxing', 0, 1, ['shoulder', 'wrist'], 'Light, quick punches; rotate through the torso and stay light on your feet.'),
    ex('Jumping Jacks', 0, 2, ['knee', 'ankle'], 'Soft landings; step out instead of jumping if joints complain.'),
    ex('Mountain Climbers', 0, 2, ['wrist', 'knee', 'shoulder'], 'Hips low, knees drive forward; keep a steady rhythm.'),
    ex('Dumbbell Swing', 2, 2, ['back', 'shoulder'], 'Hinge and snap the hips; the arms are just hooks.'),
    ex('Rowing Machine Intervals', 3, 1, [], 'Drive with the legs, then lean back, then pull the handle to the ribs.'),
    ex('Stationary Bike Intervals', 3, 1, [], 'Spin at a cadence you can sustain; add resistance rather than bouncing.')
  ]
};

const WEEK_PATTERNS = {
  2: [
    {
      day: 0,
      focus: 'Full Body A · Strength Foundations',
      patterns: ['squat', 'horizontal_push', 'horizontal_pull', 'hinge', 'core', 'conditioning']
    },
    {
      day: 3,
      focus: 'Full Body B · Pull, Push & Glutes',
      patterns: ['lunge', 'vertical_push', 'vertical_pull', 'glute', 'core', 'conditioning']
    }
  ],
  3: [
    {
      day: 0,
      focus: 'Full Body A · Squat, Push & Pull',
      patterns: ['squat', 'horizontal_push', 'horizontal_pull', 'core', 'conditioning']
    },
    {
      day: 2,
      focus: 'Full Body B · Hinge, Shoulders & Back',
      patterns: ['hinge', 'vertical_push', 'vertical_pull', 'glute', 'core']
    },
    {
      day: 4,
      focus: 'Full Body C · Legs, Arms & Core',
      patterns: ['lunge', 'horizontal_push', 'horizontal_pull', 'lateral_raise', 'biceps', 'triceps', 'core']
    }
  ],
  4: [
    {
      day: 0,
      focus: 'Upper Body A · Chest, Back & Arms',
      patterns: ['horizontal_push', 'horizontal_pull', 'vertical_push', 'vertical_pull', 'biceps', 'triceps']
    },
    {
      day: 1,
      focus: 'Lower Body A · Quads, Hamstrings & Core',
      patterns: ['squat', 'hinge', 'lunge', 'calf', 'core']
    },
    {
      day: 3,
      focus: 'Upper Body B · Shoulders, Back & Arms',
      patterns: ['horizontal_push', 'horizontal_pull', 'lateral_raise', 'vertical_pull', 'biceps', 'triceps', 'core']
    },
    {
      day: 4,
      focus: 'Lower Body B · Glutes, Hinges & Legs',
      patterns: ['squat', 'hinge', 'glute', 'lunge', 'core']
    }
  ],
  5: [
    {
      day: 0,
      focus: 'Push · Chest, Shoulders & Triceps',
      patterns: ['horizontal_push', 'vertical_push', 'lateral_raise', 'triceps', 'core']
    },
    {
      day: 1,
      focus: 'Pull · Back, Biceps & Core',
      patterns: ['horizontal_pull', 'vertical_pull', 'hinge', 'biceps', 'core']
    },
    {
      day: 2,
      focus: 'Legs · Quads, Glutes & Calves',
      patterns: ['squat', 'lunge', 'glute', 'calf', 'core']
    },
    {
      day: 4,
      focus: 'Upper Body · Strength & Shape',
      patterns: ['horizontal_push', 'horizontal_pull', 'vertical_push', 'lateral_raise', 'biceps', 'triceps']
    },
    {
      day: 5,
      focus: 'Lower Body + Conditioning',
      patterns: ['squat', 'hinge', 'lunge', 'glute', 'core', 'conditioning']
    }
  ],
  6: [
    {
      day: 0,
      focus: 'Push A · Chest, Shoulders & Triceps',
      patterns: ['horizontal_push', 'vertical_push', 'lateral_raise', 'triceps', 'core']
    },
    {
      day: 1,
      focus: 'Pull A · Back, Biceps & Core',
      patterns: ['horizontal_pull', 'vertical_pull', 'biceps', 'core']
    },
    {
      day: 2,
      focus: 'Legs A · Quads, Hinges & Calves',
      patterns: ['squat', 'hinge', 'lunge', 'calf']
    },
    {
      day: 3,
      focus: 'Push B · Shoulder & Chest Volume',
      patterns: ['vertical_push', 'horizontal_push', 'lateral_raise', 'triceps', 'core']
    },
    {
      day: 4,
      focus: 'Pull B · Back Thickness & Arms',
      patterns: ['vertical_pull', 'horizontal_pull', 'hinge', 'biceps']
    },
    {
      day: 5,
      focus: 'Legs B · Glutes, Hamstrings & Conditioning',
      patterns: ['lunge', 'glute', 'squat', 'calf', 'core', 'conditioning']
    }
  ]
};

const INJURY_RULES = [
  {
    key: 'knee',
    terms: ['knee', 'acl', 'mcl', 'meniscus', 'patella', 'patellar'],
    tags: ['knee'],
    label: 'Knee',
    note: 'Knee-friendly choices applied: deep knee flexion and jumping movements were removed or swapped.'
  },
  {
    key: 'shoulder',
    terms: ['shoulder', 'rotator', 'labrum', 'dislocat'],
    tags: ['shoulder'],
    label: 'Shoulder',
    note: 'Shoulder-friendly choices applied: overhead and heavy pressing variations were swapped for pain-free options.'
  },
  {
    key: 'back',
    terms: ['back', 'spine', 'lumbar', 'disc', 'sciatica', 'spondyl'],
    tags: ['back'],
    label: 'Lower back',
    note: 'Back-friendly choices applied: unsupported heavy hinging and loaded spinal flexion were removed.'
  },
  {
    key: 'wrist',
    terms: ['wrist', 'carpal'],
    tags: ['wrist'],
    label: 'Wrist',
    note: 'Wrist-friendly choices applied: loaded end-range wrist extension exercises were removed.'
  },
  {
    key: 'ankle',
    terms: ['ankle', 'achilles', 'plantar', 'foot', 'feet'],
    tags: ['ankle'],
    label: 'Ankle / foot',
    note: 'Ankle-friendly choices applied: impact work and calf loading were removed or reduced.'
  },
  {
    key: 'hip',
    terms: ['hip', 'groin'],
    tags: ['hip'],
    label: 'Hip / groin',
    note: 'Hip-friendly choices applied: deep hip flexion and wide lunging patterns were modified.'
  },
  {
    key: 'elbow',
    terms: ['elbow', 'tennis elbow', 'golfer'],
    tags: ['elbow'],
    label: 'Elbow',
    note: 'Elbow-friendly choices applied: heavy gripping and loaded elbow flexion/extension were replaced with isometrics and bands.'
  }
];

function normalizeWorkoutInput(input = {}) {
  const goalRaw = text(input.goal, 40).toLowerCase().replace(/[\s-]+/g, '_');
  const goalMap = {
    weight_loss: 'weight_loss',
    fat_loss: 'weight_loss',
    lose_fat: 'weight_loss',
    fatloss: 'weight_loss',
    muscle_gain: 'muscle_gain',
    muscle: 'muscle_gain',
    build_muscle: 'muscle_gain',
    hypertrophy: 'muscle_gain',
    strength: 'strength',
    endurance: 'endurance',
    stamina: 'endurance',
    general_fitness: 'general_fitness',
    general: 'general_fitness',
    fitness: 'general_fitness'
  };
  const goal = goalMap[goalRaw];
  if (!goal) {
    throw new AiInputError('Choose a valid goal: weight loss, muscle gain, strength, endurance or general fitness.');
  }

  const expRaw = text(input.experience, 30).toLowerCase();
  const expMap = {
    beginner: 'beginner',
    novice: 'beginner',
    starter: 'beginner',
    intermediate: 'intermediate',
    moderate: 'intermediate',
    advanced: 'advanced',
    experienced: 'advanced',
    expert: 'advanced'
  };
  const experience = expMap[expRaw];
  if (!experience) {
    throw new AiInputError('Choose your experience level: beginner, intermediate or advanced.');
  }

  const days = Number(input.days_per_week ?? input.days);
  if (!Number.isInteger(days) || days < 2 || days > 6) {
    throw new AiInputError('Training days per week must be a whole number between 2 and 6.');
  }

  const equipRaw = text(input.equipment, 40).toLowerCase().replace(/[\s-]+/g, '_');
  const equipMap = {
    bodyweight: 'bodyweight',
    body_weight: 'bodyweight',
    none: 'bodyweight',
    no_equipment: 'bodyweight',
    home: 'home',
    home_gym: 'home',
    home_workout: 'home',
    bands: 'home',
    dumbbells: 'dumbbells',
    dumbbell: 'dumbbells',
    dumbbells_bench: 'dumbbells',
    full_gym: 'full_gym',
    gym: 'full_gym',
    commercial_gym: 'full_gym'
  };
  const equipment = equipMap[equipRaw];
  if (!equipment) {
    throw new AiInputError('Choose equipment: bodyweight, home, dumbbells or full gym.');
  }

  const injuries = text(input.injuries, 300);
  return { goal, experience, days, equipment, injuries };
}

function detectInjuries(injuriesText) {
  const value = injuriesText.toLowerCase();
  const none = !value || /^(none|no|nil|n\/a|nothing|no injuries?)$/i.test(value.trim());
  const matched = [];
  if (!none) {
    for (const rule of INJURY_RULES) {
      if (rule.terms.some((term) => value.includes(term))) matched.push(rule);
    }
  }
  const tags = new Set(matched.flatMap((rule) => rule.tags));
  return { none, matched, tags };
}

function prescriptionFor(goalKey, experience, pattern, exercise) {
  const config = GOALS[goalKey];
  const accessory = ['biceps', 'triceps', 'lateral_raise', 'calf', 'core'].includes(pattern);
  let sets = config.sets;
  if (experience === 'advanced' && !accessory && goalKey !== 'endurance') sets += 1;
  if (experience === 'beginner' && goalKey === 'strength' && !accessory) sets -= 1;
  if (experience === 'beginner' && goalKey === 'endurance') sets -= 1;
  sets = clamp(sets, 2, 5);

  let reps = config.reps;
  let rest = config.rest;
  if (goalKey === 'strength' && accessory) {
    reps = '8-12';
    rest = '60-90 sec';
  }
  if (exercise.hint) reps = exercise.hint;

  return { sets: String(sets), reps, rest, notes: exercise.cue };
}

function pickExercise(pattern, { equipmentLevel, experience, injuryTags, usage }) {
  const pool = EXERCISES[pattern] || [];
  const allowed = pool.filter(
    (exercise) =>
      exercise.minLevel <= equipmentLevel && !exercise.tags.some((tag) => injuryTags.has(tag))
  );
  if (!allowed.length) return null;

  const targetDifficulty = experience === 'beginner' ? 1 : experience === 'intermediate' ? 2 : 3;
  const sorted = allowed.slice().sort((a, b) => {
    const distance = Math.abs(a.difficulty - targetDifficulty) - Math.abs(b.difficulty - targetDifficulty);
    if (distance !== 0) return distance;
    if (a.minLevel !== b.minLevel) return b.minLevel - a.minLevel;
    return a.name.localeCompare(b.name);
  });

  const variant = usage.get(pattern) || 0;
  usage.set(pattern, variant + 1);
  const top = sorted.slice(0, Math.min(3, sorted.length));
  return top[variant % top.length];
}

function finisherFor(goalKey, injuryTags) {
  const lowImpact = ['knee', 'ankle', 'back', 'wrist', 'hip', 'shoulder'].some((tag) => injuryTags.has(tag));
  if (goalKey === 'weight_loss') {
    return lowImpact
      ? '10-minute low-impact finisher: 45 sec brisk walk or easy bike, 15 sec easy — repeat 10 rounds.'
      : '8-minute finisher: 30 sec step jacks, 30 sec mountain climbers, 30 sec shadow boxing — 4 rounds, 60 sec rest.';
  }
  if (goalKey === 'endurance') {
    return lowImpact
      ? '12-minute aerobic finisher: 4 rounds of 2 min brisk walk or easy cycle + 1 min easy pace.'
      : '12-minute aerobic finisher: 4 rounds of 2 min easy jog, cycle or row + 1 min brisk walk.';
  }
  return 'Optional flush-out: 5 minutes easy walk or cycle at a conversational pace.';
}

function buildRestDay(dayName) {
  return {
    day: dayName,
    label: 'Recovery',
    focus: 'Active Recovery & Mobility',
    type: 'rest',
    duration: 20,
    warmup: [],
    exercises: [
      {
        name: 'Easy walk or cycle',
        sets: '1',
        reps: '20-30 min',
        rest: '—',
        notes: 'Conversational pace only — recovery is the workout today.'
      },
      {
        name: 'Mobility flow',
        sets: '1',
        reps: '8-10 min',
        rest: '—',
        notes: 'Hips, thoracic spine, ankles and shoulders in a pain-free range.'
      }
    ],
    finisher: '',
    cooldown: ['Hydrate, eat protein with your next meal and aim for 7-9 hours of sleep tonight.']
  };
}

function buildLocalWorkoutPlan(input) {
  const normalized = normalizeWorkoutInput(input);
  const goal = GOALS[normalized.goal];
  const eq = EQUIPMENT[normalized.equipment];
  const injury = detectInjuries(normalized.injuries);
  const usage = new Map();

  const weekTemplate = WEEK_PATTERNS[normalized.days];
  const trainingByDay = new Map(weekTemplate.map((template) => [template.day, template]));
  const days = [];
  let trainingIndex = 0;

  for (let index = 0; index < 7; index += 1) {
    const dayName = DAY_NAMES[index];
    const template = trainingByDay.get(index);
    if (!template) {
      days.push(buildRestDay(dayName));
      continue;
    }

    trainingIndex += 1;
    const exercises = [];
    for (const pattern of template.patterns) {
      const picked = pickExercise(pattern, {
        equipmentLevel: eq.level,
        experience: normalized.experience,
        injuryTags: injury.tags,
        usage
      });
      if (!picked) continue;
      const prescribed = prescriptionFor(normalized.goal, normalized.experience, pattern, picked);
      exercises.push({ name: picked.name, ...prescribed });
    }

    const baseMinutes = 26 + exercises.length * 4;
    const goalMinutes =
      normalized.goal === 'strength' ? 8 : normalized.goal === 'muscle_gain' ? 6 : normalized.goal === 'endurance' ? 2 : 4;
    const expMinutes = normalized.experience === 'advanced' ? 5 : normalized.experience === 'beginner' ? -4 : 0;
    const duration = clamp(baseMinutes + goalMinutes + expMinutes, 25, 75);

    days.push({
      day: dayName,
      label: `Day ${trainingIndex}`,
      focus: template.focus,
      type: 'training',
      duration,
      warmup: [
        '5 minutes easy cardio — brisk walk, bike or rower (pain-free range only)',
        'Arm circles × 10 each direction + shoulder rolls × 10',
        'Hip hinges × 10 + leg swings × 8 each side'
      ],
      exercises,
      finisher: finisherFor(normalized.goal, injury.tags),
      cooldown: [
        '3-4 minutes easy walk to bring your heart rate down',
        'Hold a 30-second stretch for each muscle you trained',
        '5 slow nasal breaths to switch into recovery mode'
      ]
    });
  }

  const trainingDays = days.filter((day) => day.type === 'training');
  const sessionMinutes = trainingDays.length
    ? Math.round(trainingDays.reduce((sum, day) => sum + day.duration, 0) / trainingDays.length)
    : 40;

  const safetyNotes = [
    'This plan is general fitness guidance, not medical advice.',
    'Warm up before every session and stop any movement that causes sharp pain, dizziness or shortness of breath.',
    ...injury.matched.map((rule) => rule.note)
  ];
  if (!injury.none && normalized.injuries) {
    safetyNotes.push(
      `You mentioned: "${normalized.injuries}". Train only in pain-free ranges and get clearance from a doctor or physiotherapist before loading the affected area.`
    );
  }
  if (injury.tags.has('knee') || injury.tags.has('ankle')) {
    safetyNotes.push('Calf raises and high-impact conditioning may be skipped where they do not appear in your plan.');
  }

  return {
    source: 'local',
    generated_at: new Date().toISOString(),
    title: `Your ${normalized.days}-Day ${goal.title} Plan`,
    summary: `${normalized.days} focused training days for a ${normalized.experience} athlete, built around ${eq.label.toLowerCase()}. Sessions run about ${sessionMinutes} minutes including warm-up and cool-down.`,
    goal: goal.label,
    goal_key: normalized.goal,
    experience: normalized.experience,
    days_per_week: normalized.days,
    equipment: eq.label,
    injuries_considered: injury.matched.map((rule) => rule.label),
    session_minutes: sessionMinutes,
    weekly_focus: trainingDays.map((day) => `${day.day}: ${day.focus}`),
    days,
    progression: goal.progression,
    coach_tip: goal.tip,
    safety_notes: safetyNotes
  };
}

function normalizeLlmWorkout(parsed, local) {
  if (!parsed || !Array.isArray(parsed.days) || parsed.days.length !== 7) return null;
  const hasValidDay = (day) => day && Array.isArray(day.exercises) && day.exercises.length > 0;
  const normalizedDays = [];

  for (let i = 0; i < 7; i += 1) {
    const raw = parsed.days[i];
    const fallback = local.days[i];
    if (!raw || typeof raw !== 'object' || (raw.type !== 'rest' && !hasValidDay(raw))) return null;

    const isRest = raw.type === 'rest';
    const exercises = Array.isArray(raw.exercises)
      ? raw.exercises
          .slice(0, 9)
          .map((exercise) => ({
            name: text(exercise?.name, 100),
            sets: text(exercise?.sets, 20) || '3',
            reps: text(exercise?.reps, 30) || '10-12',
            rest: text(exercise?.rest, 30) || '60 sec',
            notes: text(exercise?.notes, 200)
          }))
          .filter((exercise) => exercise.name)
      : [];

    if (!isRest && exercises.length === 0) return null;

    normalizedDays.push({
      day: DAY_NAMES[i],
      label: text(raw.label, 30) || fallback.label,
      focus: text(raw.focus, 120) || fallback.focus,
      type: isRest ? 'rest' : 'training',
      duration: clamp(Number(raw.duration) || fallback.duration, 10, 120),
      warmup: uniqueStrings(raw.warmup, 6, 160),
      exercises: exercises.length ? exercises : fallback.exercises,
      finisher: text(raw.finisher, 300),
      cooldown: uniqueStrings(raw.cooldown, 6, 160)
    });
  }

  const trainingCount = normalizedDays.filter((day) => day.type === 'training').length;
  if (trainingCount !== local.days_per_week) return null;

  return {
    ...local,
    source: 'ai',
    generated_at: new Date().toISOString(),
    title: text(parsed.title, 120) || local.title,
    summary: text(parsed.summary, 500) || local.summary,
    session_minutes: clamp(Number(parsed.session_minutes) || local.session_minutes, 15, 120),
    weekly_focus: uniqueStrings(parsed.weekly_focus, 7, 160).length
      ? uniqueStrings(parsed.weekly_focus, 7, 160)
      : local.weekly_focus,
    days: normalizedDays,
    progression: text(parsed.progression, 500) || local.progression,
    coach_tip: text(parsed.coach_tip, 400) || local.coach_tip,
    safety_notes: uniqueStrings([...local.safety_notes, ...(Array.isArray(parsed.safety_notes) ? parsed.safety_notes : [])], 10, 320)
  };
}

async function generateWorkoutPlan(input) {
  const local = buildLocalWorkoutPlan(input);
  if (!llmEnabled()) return local;

  const systemPrompt =
    'You are the head strength coach at 365 FITNESS. You write safe, practical, evidence-informed workout plans. ' +
    'Return ONLY a valid JSON object (no markdown, no commentary). Respect every injury restriction strictly: never prescribe an exercise that loads an injured area, and keep safety notes.';

  const userPrompt = `Create a 7-day workout plan (Monday to Sunday) for:
- Goal: ${local.goal}
- Experience: ${local.experience}
- Training days per week: ${local.days_per_week} (exactly ${local.days_per_week} entries must have type "training"; the rest are "rest")
- Equipment: ${local.equipment}
- Injuries / limitations: ${text(input?.injuries, 300) || 'none'}
- Session length: about ${local.session_minutes} minutes

Return JSON with exactly this shape:
{
  "title": string,
  "summary": string,
  "session_minutes": number,
  "weekly_focus": string[],
  "progression": string,
  "coach_tip": string,
  "safety_notes": string[],
  "days": [
    {
      "day": "Monday",
      "label": "Day 1",
      "focus": "Push · Chest, Shoulders & Triceps",
      "type": "training" | "rest",
      "duration": number,
      "warmup": string[],
      "exercises": [{ "name": string, "sets": string, "reps": string, "rest": string, "notes": string }],
      "finisher": string,
      "cooldown": string[]
    }
  ]
}
Rules: 7 day objects in order Monday..Sunday; 4-8 exercises per training day; rest days can have 1-3 gentle mobility items; sets/reps/rest are short strings; include warm-up and cool-down every training day.`;

  try {
    const parsed = await askLlmJson(systemPrompt, userPrompt);
    const enhanced = normalizeLlmWorkout(parsed, local);
    return enhanced || local;
  } catch (err) {
    console.warn('[ai] Workout LLM fallback to local engine:', err.message);
    return local;
  }
}

// ─────────────────────────────────────────────────────────────
//  B. AI DIET PLANNER (local rule-based engine)
// ─────────────────────────────────────────────────────────────

const DIET_GOALS = {
  weight_loss: {
    label: 'Fat Loss',
    shares: { breakfast: 0.25, lunch: 0.35, snacks: 0.1, dinner: 0.3 },
    tip: 'Protein and fibre at every meal keep you full in a calorie deficit. Finish dinner 2-3 hours before bed and keep sugary drinks out of the plan.'
  },
  muscle_gain: {
    label: 'Muscle Gain',
    shares: { breakfast: 0.25, lunch: 0.3, snacks: 0.15, dinner: 0.3 },
    tip: 'Spread protein evenly across all four meals and place a carb-rich meal around your workout to fuel performance and recovery.'
  },
  maintenance: {
    label: 'Maintenance',
    shares: { breakfast: 0.25, lunch: 0.35, snacks: 0.1, dinner: 0.3 },
    tip: 'Consistency beats perfection. Keep portions steady, aim for 80% whole foods and enjoy the foods you love without guilt.'
  }
};

const DIET_PREFERENCES = {
  veg: { label: 'Vegetarian', description: 'vegetarian' },
  non_veg: { label: 'Non-vegetarian', description: 'non-vegetarian' },
  vegan: { label: 'Vegan', description: 'plant-based vegan' },
  keto: { label: 'Keto', description: 'low-carb keto' }
};

const SLOT_META = [
  { key: 'breakfast', label: 'Breakfast', time: '7:00 – 8:30 AM' },
  { key: 'lunch', label: 'Lunch', time: '12:30 – 1:30 PM' },
  { key: 'snacks', label: 'Snacks', time: '4:30 – 5:30 PM' },
  { key: 'dinner', label: 'Dinner', time: '7:30 – 8:30 PM' }
];

function m(id, slot, cuisine, diets, name, items, calories, protein, carbs, fat, fiber, allergens, tip) {
  return { id, slot, cuisine, diets, name, items, calories, protein_g: protein, carbs_g: carbs, fat_g: fat, fiber_g: fiber, allergens, tip };
}

// Macros are per standard serving; portions are scaled to the user's calorie target.
const MEALS = [
  // ── Breakfast · Indian ──
  m('bf-in-1', 'breakfast', 'Indian', ['veg'], 'Masala Oats with Vegetables & Milk',
    ['Rolled oats 50 g cooked with carrot, peas and tomato', 'Toned milk 200 ml', 'Roasted peanuts 10 g (optional)'],
    420, 19, 62, 11, 8, ['gluten', 'dairy'], 'Cook oats in milk for extra protein; add peanuts only if you have no nut allergy.'),
  m('bf-in-2', 'breakfast', 'Indian', ['veg'], 'Paneer Bhurji with 2 Multigrain Rotis',
    ['Crumbled paneer 100 g sautéed with onion, tomato and turmeric', '2 multigrain rotis', 'Mint chutney'],
    480, 26, 48, 20, 7, ['dairy', 'gluten'], 'Use minimal oil and load the bhurji with bell peppers and spinach.'),
  m('bf-in-3', 'breakfast', 'Indian', ['veg'], 'Moong Dal Cheela (2) with Curd & Mint Chutney',
    ['2 moong dal cheelas (80 g batter)', 'Low-fat curd 150 g', 'Mint-coriander chutney'],
    400, 22, 50, 11, 8, ['dairy'], 'Soak the moong dal overnight for easier digestion and a smoother batter.'),
  m('bf-in-4', 'breakfast', 'Indian', ['veg', 'vegan'], 'Vegetable Poha with Peas & Sprouts',
    ['Poha (flattened rice) 60 g with peas, sprouts and turmeric', 'Roasted peanuts 10 g', 'Lemon and coriander'],
    380, 12, 62, 8, 7, ['peanut'], 'Rinse the poha gently so it stays fluffy; skip peanuts if you have a peanut allergy.'),
  m('bf-in-5', 'breakfast', 'Indian', ['veg', 'vegan'], 'Tofu Scramble with Sweet Potato Hash',
    ['Firm tofu 150 g scrambled with turmeric and black pepper', 'Sweet potato 150 g pan-roasted', 'Sautéed spinach'],
    410, 22, 48, 15, 8, ['soy'], 'Turmeric and black pepper make the tofu scramble taste like classic bhurji.'),
  m('bf-in-6', 'breakfast', 'Indian', ['non_veg'], 'Egg Bhurji (2 Eggs) with 2 Rotis',
    ['2 whole eggs scrambled with onion, tomato and coriander', '2 whole-wheat rotis', 'Green chutney'],
    450, 24, 46, 18, 6, ['egg', 'gluten'], 'Use a non-stick pan so one teaspoon of oil is enough.'),
  m('bf-in-7', 'breakfast', 'Indian', ['non_veg'], 'Masala Egg White Omelette with Whole-Wheat Toast',
    ['4 egg whites + 1 whole egg omelette with peppers and onion', '2 slices whole-wheat toast', 'Sliced cucumber'],
    360, 28, 38, 11, 6, ['egg', 'gluten'], 'A high-protein breakfast that keeps calories light on fat-loss days.'),
  m('bf-in-8', 'breakfast', 'Indian', ['keto'], 'Masala Scrambled Eggs (3) with Avocado & Spinach',
    ['3 eggs scrambled with turmeric, chilli and coriander', 'Half an avocado (75 g)', 'Sautéed spinach in olive oil'],
    430, 24, 12, 32, 9, ['egg'], 'Cook gently over low heat so the eggs stay creamy without added cream.'),
  m('bf-in-9', 'breakfast', 'Indian', ['keto'], 'Paneer Bhurji with Cauliflower Paratha',
    ['Paneer 120 g bhurji with green chilli and coriander', '1 cauliflower-flour paratha (keto)', 'Curd 50 g'],
    450, 26, 14, 33, 7, ['dairy'], 'Cauliflower parathas keep the carbs low while still feeling like a proper breakfast.'),
  m('bf-in-10', 'breakfast', 'Indian', ['keto'], 'Sautéed Tofu with Avocado & Greens',
    ['Firm tofu 150 g pan-seared in olive oil', 'Half an avocado (75 g)', 'Sautéed spinach and mushrooms'],
    410, 24, 12, 30, 8, ['soy'], 'A plant-based keto breakfast — season with turmeric, chilli and lemon.'),

  // ── Breakfast · International ──
  m('bf-int-1', 'breakfast', 'International', ['veg'], 'Greek Yogurt Bowl with Berries, Oats & Chia',
    ['Greek yogurt 200 g', 'Mixed berries 100 g', 'Oats 30 g + chia seeds 10 g'],
    410, 24, 55, 10, 8, ['dairy', 'gluten'], 'Use unsweetened yogurt and let the berries provide the sweetness.'),
  m('bf-int-2', 'breakfast', 'International', ['veg'], 'Avocado Toast with Cottage Cheese',
    ['2 slices sourdough or whole-grain toast', 'Half an avocado (75 g)', 'Cottage cheese 100 g with chilli flakes'],
    430, 20, 44, 20, 9, ['gluten', 'dairy'], 'Mash the avocado with lemon and top with cottage cheese for a 20 g protein start.'),
  m('bf-int-3', 'breakfast', 'International', ['veg', 'vegan'], 'Peanut Butter Banana Overnight Oats',
    ['Oats 50 g soaked in almond milk', 'Peanut butter 20 g', '1 banana + chia seeds 10 g'],
    440, 16, 62, 16, 9, ['peanut', 'gluten'], 'Prep it the night before in a jar for a zero-effort morning.'),
  m('bf-int-4', 'breakfast', 'International', ['veg', 'vegan'], 'Tofu Berry Smoothie Bowl with Granola',
    ['Silken tofu 150 g blended with mixed berries', 'Granola 30 g', 'Pumpkin seeds 10 g'],
    420, 22, 58, 12, 8, ['soy', 'gluten'], 'Freeze the berries and banana for a thick spoonable smoothie bowl.'),
  m('bf-int-5', 'breakfast', 'International', ['veg', 'vegan'], 'Quinoa & Fruit Power Bowl with Pumpkin Seeds',
    ['Cooked quinoa 150 g', 'Banana, papaya and pomegranate 150 g', 'Coconut yogurt 100 g + pumpkin seeds 15 g'],
    400, 14, 60, 12, 9, [], 'A naturally allergen-friendly bowl — check your granola or yogurt labels if needed.'),
  m('bf-int-6', 'breakfast', 'International', ['non_veg'], 'Scrambled Eggs with Sourdough & Sautéed Greens',
    ['2 eggs + 2 egg whites scrambled', '1 slice sourdough toast', 'Sautéed spinach and tomatoes'],
    430, 24, 40, 19, 6, ['egg', 'gluten'], 'Whisk the egg whites into whole eggs for volume and extra protein.'),
  m('bf-int-7', 'breakfast', 'International', ['non_veg'], 'Smoked Salmon & Cream Cheese Bagel',
    ['Whole-grain bagel (half)', 'Smoked salmon 80 g', 'Light cream cheese 30 g + cucumber'],
    470, 26, 50, 18, 4, ['fish', 'dairy', 'gluten', 'sesame'], 'A restaurant-style breakfast — keep the cream cheese light and add rocket leaves.'),
  m('bf-int-8', 'breakfast', 'International', ['keto'], 'Spinach & Feta Omelette with Avocado',
    ['3-egg omelette with spinach and feta 40 g', 'Half an avocado (75 g)', 'Olive oil 1 tsp'],
    420, 25, 9, 32, 7, ['egg', 'dairy'], 'Feta is salty, so go easy on added salt.'),
  m('bf-int-9', 'breakfast', 'International', ['keto'], 'Chia Pudding with Coconut Milk & Berries',
    ['Chia seeds 30 g soaked in coconut milk 200 ml', 'Mixed berries 80 g', 'Pumpkin seeds 15 g'],
    400, 11, 16, 31, 12, [], 'Soak for at least 4 hours; stir once after 10 minutes to avoid clumps.'),

  // ── Lunch · Indian ──
  m('lu-in-1', 'lunch', 'Indian', ['veg', 'vegan'], 'Rajma Curry with Brown Rice & Salad',
    ['Rajma (kidney beans) curry 1 bowl', 'Brown rice 1 cup (150 g cooked)', 'Cucumber-tomato salad'],
    520, 22, 82, 10, 16, [], 'Rajma is fibre-rich and keeps you full for hours; go light on the oil.'),
  m('lu-in-2', 'lunch', 'Indian', ['veg'], 'Paneer Tikka Bowl with Quinoa & Mint Yogurt',
    ['Paneer tikka 120 g', 'Quinoa 150 g cooked', 'Mint yogurt 80 g + salad'],
    540, 32, 50, 22, 10, ['dairy'], 'Grill or air-fry the paneer instead of pan-frying to keep the fat in check.'),
  m('lu-in-3', 'lunch', 'Indian', ['veg'], 'Dal Tadka with 2 Rotis & Mixed Sabzi',
    ['Toor dal 1 bowl with a ghee tadka', '2 whole-wheat rotis', 'Seasonal mixed vegetables'],
    500, 20, 68, 16, 14, ['dairy', 'gluten'], 'Ask for half the usual ghee in the tadka and add extra dal for protein.'),
  m('lu-in-4', 'lunch', 'Indian', ['veg', 'vegan'], 'Chole with Jeera Rice & Cucumber Salad',
    ['Chole (chickpea curry) 1 bowl', 'Jeera rice 1 cup (150 g cooked)', 'Cucumber salad with lemon'],
    530, 20, 84, 12, 15, [], 'Chickpeas deliver plant protein and fibre; pair with salad for extra volume.'),
  m('lu-in-5', 'lunch', 'Indian', ['veg', 'vegan'], 'Tofu Stir-Fry with Brown Rice',
    ['Tofu 150 g stir-fried with broccoli, peppers and beans', 'Brown rice 150 g cooked', 'Soy-chilli dressing'],
    510, 26, 66, 16, 10, ['soy'], 'Press the tofu for 10 minutes so it sears instead of steaming.'),
  m('lu-in-6', 'lunch', 'Indian', ['non_veg'], 'Grilled Chicken with Brown Rice, Dal & Salad',
    ['Grilled chicken breast 150 g', 'Brown rice 120 g cooked', 'Dal 1 small bowl + kachumber salad'],
    580, 44, 66, 12, 11, [], 'A classic high-protein plate — season the chicken with tandoori spices and yoghurt-free marinade.'),
  m('lu-in-7', 'lunch', 'Indian', ['non_veg'], 'Fish Curry with Rice & Greens',
    ['Fish curry (rohu or salmon) 150 g in a light coconut-tomato gravy', 'Rice 150 g cooked', 'Sautéed greens'],
    560, 38, 60, 18, 8, ['fish'], 'Use less oil and extra tomatoes and ginger for a lighter curry base.'),
  m('lu-in-8', 'lunch', 'Indian', ['non_veg'], 'Egg Curry (2 Eggs) with Rice & Salad',
    ['2 boiled eggs in onion-tomato curry', 'Rice 150 g cooked', 'Kachumber salad'],
    540, 26, 64, 20, 8, ['egg'], 'Prick the eggs and simmer for 5 minutes so the curry flavours soak in.'),
  m('lu-in-9', 'lunch', 'Indian', ['keto'], 'Light Paneer Butter Masala with Cauliflower Rice',
    ['Paneer 120 g in a light tomato-cream gravy', 'Cauliflower rice 200 g', 'Cucumber salad'],
    520, 28, 16, 38, 8, ['dairy'], 'Blend soaked cashews instead of cream for a lighter keto gravy.'),
  m('lu-in-10', 'lunch', 'Indian', ['keto'], 'Tandoori Tofu with Sautéed Greens',
    ['Tandoori-spiced tofu 180 g', 'Sautéed spinach and beans in olive oil', 'Mint chutney (no sugar)'],
    470, 28, 14, 33, 8, ['soy'], 'Air-fry or grill the tofu for charred edges without deep-frying.'),
  m('lu-in-11', 'lunch', 'Indian', ['keto'], 'Tofu & Spinach Curry with Cauliflower Rice',
    ['Tofu 150 g and spinach in a coconut-milk curry', 'Cauliflower rice 200 g', 'Cucumber salad'],
    440, 26, 14, 32, 8, ['soy'], 'Coconut milk makes the curry creamy while keeping carbs low.'),

  // ── Lunch · International ──
  m('lu-int-1', 'lunch', 'International', ['veg', 'vegan'], 'Mediterranean Chickpea & Quinoa Bowl with Hummus',
    ['Chickpeas 120 g + quinoa 120 g cooked', 'Hummus 60 g', 'Roasted vegetables + olives'],
    520, 20, 72, 18, 15, ['sesame'], 'Tahini in hummus is a sesame product — swap for a yoghurt-free herb dressing if allergic.'),
  m('lu-int-2', 'lunch', 'International', ['non_veg'], 'Grilled Chicken & Quinoa Power Bowl',
    ['Grilled chicken breast 150 g', 'Quinoa 150 g cooked', 'Roasted vegetables + lemon-herb dressing'],
    560, 46, 56, 17, 10, [], 'A balanced high-protein bowl — double the vegetables for more volume.'),
  m('lu-int-3', 'lunch', 'International', ['non_veg'], 'Tuna & Whole-Wheat Pasta Salad',
    ['Whole-wheat pasta 70 g dry weight', 'Tuna in water 120 g', 'Cherry tomatoes, rocket and olive oil'],
    540, 38, 66, 14, 8, ['fish', 'gluten'], 'Drain the tuna well and dress with lemon and olive oil instead of mayo.'),
  m('lu-int-4', 'lunch', 'International', ['non_veg'], 'Turkey & Avocado Wrap with Side Salad',
    ['Whole-wheat wrap', 'Roasted turkey breast 120 g', 'Avocado 60 g + lettuce, tomato and mustard'],
    550, 36, 58, 20, 10, ['gluten', 'mustard'], 'Use leftover roast chicken if turkey is not available.'),
  m('lu-int-5', 'lunch', 'International', ['veg', 'vegan'], 'Tofu & Edamame Rice Bowl',
    ['Tofu 120 g + edamame 80 g', 'Brown rice 150 g cooked', 'Shredded cabbage, carrot and sesame-free ginger dressing'],
    530, 28, 72, 14, 12, ['soy'], 'Edamame and tofu together deliver a complete plant protein punch.'),
  m('lu-int-6', 'lunch', 'International', ['veg', 'vegan'], 'Lentil & Roasted Veg Buddha Bowl with Tahini',
    ['Cooked lentils 150 g', 'Roasted sweet potato, broccoli and peppers', 'Tahini-lemon dressing 1 tbsp'],
    500, 22, 70, 16, 15, ['sesame'], 'Tahini is rich in healthy fats — one tablespoon is plenty.'),
  m('lu-int-7', 'lunch', 'International', ['keto'], 'Grilled Halloumi & Zucchini Salad',
    ['Grilled halloumi 100 g', 'Zucchini and peppers 200 g', 'Olive oil, lemon and herbs'],
    500, 26, 14, 36, 7, ['dairy'], 'Halloumi is salty; skip added salt and load up on leafy greens.'),
  m('lu-int-8', 'lunch', 'International', ['keto'], 'Egg & Avocado Cobb Salad',
    ['2 boiled eggs', 'Half an avocado (75 g)', 'Mixed greens, cucumber and olive-oil vinaigrette'],
    510, 24, 14, 40, 10, ['egg'], 'Add grilled chicken or tofu if you want even more protein.'),
  m('lu-int-9', 'lunch', 'International', ['keto'], 'Tofu Caprese Bowl with Pesto & Greens',
    ['Pan-seared tofu 150 g', 'Fresh mozzarella 50 g + cherry tomatoes', 'Basil pesto 1 tbsp + rocket'],
    490, 24, 15, 36, 7, ['soy', 'dairy', 'tree_nuts'], 'Classic pesto contains pine nuts — use a nut-free pesto if needed.'),
  m('lu-int-10', 'lunch', 'International', ['keto'], 'Zucchini Noodle Salad with Avocado & Pumpkin Seeds',
    ['Zucchini noodles 200 g', 'Half an avocado (75 g)', 'Pumpkin seeds 20 g + olive-oil lemon dressing'],
    460, 14, 16, 38, 9, [], 'A fresh, no-cook keto lunch — add tofu or eggs if you want more protein.'),

  // ── Snacks · Indian ──
  m('sn-in-1', 'snacks', 'Indian', ['veg', 'vegan'], 'Roasted Chana & Apple',
    ['Roasted chana 40 g', '1 medium apple', 'Chaat masala + lemon'],
    190, 10, 32, 3, 8, [], 'Crunchy, portable and packed with fibre — perfect for a mid-afternoon slump.'),
  m('sn-in-2', 'snacks', 'Indian', ['veg', 'vegan'], 'Sprouts Chaat with Onion & Tomato',
    ['Mixed sprouts 120 g steamed', 'Onion, tomato, coriander and lemon', 'Chaat masala'],
    180, 10, 30, 2, 8, [], 'Steam the sprouts lightly to make them easier to digest.'),
  m('sn-in-3', 'snacks', 'Indian', ['veg', 'keto'], 'Paneer Tikka Bites',
    ['Paneer tikka 100 g', 'Mint chutney', 'Onion rings and lemon'],
    210, 18, 6, 12, 0, ['dairy'], 'Air-fry the paneer cubes for a smoky finish without oil.'),
  m('sn-in-4', 'snacks', 'Indian', ['veg'], 'Masala Chaas with Roasted Makhana',
    ['Spiced buttermilk 200 ml', 'Roasted makhana (fox nuts) 25 g', 'Pinch of roasted cumin'],
    170, 8, 24, 5, 4, ['dairy'], 'Roast makhana in a teaspoon of ghee or dry-roast it for fewer calories.'),
  m('sn-in-5', 'snacks', 'Indian', ['non_veg'], 'Boiled Eggs (2) with Chaat Masala',
    ['2 boiled eggs', 'Chaat masala, black pepper and lemon', 'Cucumber slices'],
    160, 13, 2, 11, 0, ['egg'], 'Boil a batch at the start of the week so this snack is always ready.'),
  m('sn-in-6', 'snacks', 'Indian', ['non_veg'], 'Chicken Tikka Bites',
    ['Chicken tikka 100 g', 'Mint chutney', 'Salad on the side'],
    180, 26, 3, 7, 0, [], 'A high-protein snack that travels well in a tiffin box.'),
  m('sn-in-7', 'snacks', 'Indian', ['keto'], 'Roasted Masala Almonds',
    ['Almonds 30 g roasted with turmeric and chilli', 'A few mint leaves'],
    180, 6, 7, 15, 4, ['tree_nuts'], 'Keep the portion to a small handful — nuts are calorie-dense.'),
  m('sn-in-8', 'snacks', 'Indian', ['keto'], 'Roasted Pumpkin Seeds with Chaat Masala',
    ['Pumpkin seeds 30 g', 'Chaat masala and lemon', 'Cucumber sticks'],
    170, 9, 6, 13, 3, [], 'Pumpkin seeds are rich in magnesium and make a crunchy keto snack.'),

  // ── Snacks · International ──
  m('sn-int-1', 'snacks', 'International', ['veg'], 'Greek Yogurt with Berries & Walnuts',
    ['Greek yogurt 150 g', 'Mixed berries 80 g', 'Walnuts 15 g'],
    200, 16, 18, 8, 3, ['dairy', 'tree_nuts'], 'Choose plain yogurt and add cinnamon for sweetness without sugar.'),
  m('sn-int-2', 'snacks', 'International', ['veg', 'vegan'], 'Apple Slices with Peanut Butter',
    ['1 medium apple', 'Peanut butter 20 g', 'Cinnamon'],
    210, 7, 26, 10, 5, ['peanut'], 'A satisfying mix of fibre, healthy fat and protein.'),
  m('sn-int-3', 'snacks', 'International', ['veg', 'vegan'], 'Hummus with Carrot & Cucumber Sticks',
    ['Hummus 60 g', 'Carrot and cucumber sticks', 'Paprika'],
    170, 6, 20, 8, 6, ['sesame'], 'Hummus is made with tahini (sesame), so choose a seed-free dip if allergic.'),
  m('sn-int-4', 'snacks', 'International', ['veg', 'vegan'], 'Roasted Pumpkin Seeds & Orange',
    ['Pumpkin seeds 25 g', '1 orange', 'Pinch of cinnamon'],
    180, 8, 20, 9, 4, [], 'Vitamin C from the orange helps you absorb plant-based iron.'),
  m('sn-int-5', 'snacks', 'International', ['non_veg'], 'Turkey & Cucumber Roll-Ups',
    ['Sliced turkey breast 100 g', 'Cucumber and hummus-free herb spread', 'Black pepper'],
    150, 22, 4, 5, 1, [], 'A light, protein-first snack for busy afternoons.'),
  m('sn-int-6', 'snacks', 'International', ['non_veg'], 'Boiled Eggs with Cracked Pepper',
    ['2 boiled eggs', 'Cracked black pepper and paprika', 'Cherry tomatoes'],
    160, 13, 2, 11, 0, ['egg'], 'Simple, filling and easy to prep in advance.'),
  m('sn-int-7', 'snacks', 'International', ['keto'], 'Cheese Cubes & Olives',
    ['Cheddar or Swiss cheese 30 g', 'Green olives 30 g', 'Cucumber slices'],
    190, 12, 4, 15, 1, ['dairy'], 'Watch the salt if you are tracking sodium — rinse the olives.'),
  m('sn-int-8', 'snacks', 'International', ['keto'], 'Celery Sticks with Almond Butter',
    ['Celery sticks', 'Almond butter 25 g', 'Pinch of sea salt'],
    200, 7, 8, 17, 4, ['tree_nuts'], 'Almond butter is calorie-dense; level the tablespoon for an accurate portion.'),
  m('sn-int-9', 'snacks', 'International', ['keto'], 'Cucumber & Guacamole Cups',
    ['Cucumber rounds 150 g', 'Guacamole 80 g (avocado, lime, onion, tomato)', 'Coriander'],
    170, 3, 10, 14, 5, [], 'A fresh, creamy keto snack with no dairy or nuts.'),

  // ── Dinner · Indian ──
  m('di-in-1', 'dinner', 'Indian', ['veg'], 'Palak Paneer with 2 Rotis',
    ['Palak paneer 1 bowl (paneer 100 g)', '2 whole-wheat rotis', 'Salad'],
    470, 24, 46, 22, 10, ['dairy', 'gluten'], 'Blanch the spinach and blend with minimal cream for a lighter gravy.'),
  m('di-in-2', 'dinner', 'Indian', ['veg'], 'Dal Khichdi with Steamed Veggies & Curd',
    ['Moong dal and rice khichdi 1.5 bowls', 'Steamed vegetables', 'Curd 100 g'],
    430, 20, 64, 10, 10, ['dairy'], 'Comfort food that is easy on the stomach — add a spoon of ghee if your calories allow.'),
  m('di-in-3', 'dinner', 'Indian', ['veg', 'vegan'], 'Moong Dal & Vegetable Curry with Rice',
    ['Moong dal and vegetable curry 1 bowl', 'Rice 120 g cooked', 'Cucumber salad'],
    440, 22, 66, 9, 12, [], 'A light plant-based dinner that is rich in fibre and easy to digest.'),
  m('di-in-4', 'dinner', 'Indian', ['veg', 'vegan'], 'Tofu Tikka with Sautéed Greens & Quinoa',
    ['Tofu tikka 150 g', 'Sautéed greens and peppers', 'Quinoa 120 g cooked'],
    450, 28, 46, 18, 10, ['soy'], 'Marinate the tofu in spices and lemon for at least 15 minutes.'),
  m('di-in-5', 'dinner', 'Indian', ['non_veg'], 'Tandoori Fish with 1 Roti & Salad',
    ['Tandoori fish 150 g (curd marinade)', '1 whole-wheat roti', 'Kachumber salad + mint chutney'],
    500, 42, 40, 20, 6, ['fish', 'dairy', 'gluten'], 'Use hung curd for the marinade so it clings to the fish.'),
  m('di-in-6', 'dinner', 'Indian', ['non_veg'], 'Chicken & Vegetable Stew with Rice',
    ['Chicken and vegetable stew 1 bowl (chicken 150 g)', 'Rice 120 g cooked', 'Pepper and coriander'],
    500, 38, 58, 12, 8, [], 'A one-pot dinner — add carrots, beans and drumstick for flavour and fibre.'),
  m('di-in-7', 'dinner', 'Indian', ['non_veg'], 'Egg Bhurji with 2 Rotis & Salad',
    ['2-egg bhurji with onion and tomato', '2 whole-wheat rotis', 'Green salad'],
    460, 24, 48, 18, 7, ['egg', 'gluten'], 'Quick, filling and packed with protein — perfect after an evening workout.'),
  m('di-in-8', 'dinner', 'Indian', ['keto'], 'Paneer Tikka with Sautéed Greens',
    ['Paneer tikka 120 g', 'Sautéed spinach and broccoli in olive oil', 'Mint chutney'],
    430, 30, 14, 28, 6, ['dairy'], 'A lighter keto dinner — skip the cream and let the tandoori spices shine.'),
  m('di-in-9', 'dinner', 'Indian', ['keto'], 'Egg Curry (2 Eggs) with Cauliflower Rice',
    ['2 boiled eggs in a light onion-tomato coconut curry', 'Cauliflower rice 200 g', 'Coriander'],
    420, 22, 12, 32, 6, ['egg'], 'Use coconut milk instead of cream to keep this curry keto-friendly.'),

  // ── Dinner · International ──
  m('di-int-1', 'dinner', 'International', ['non_veg'], 'Baked Salmon with Sweet Potato & Broccoli',
    ['Baked salmon fillet 150 g', 'Roasted sweet potato 150 g', 'Steamed broccoli with lemon'],
    520, 38, 44, 22, 8, ['fish'], 'Salmon brings omega-3 fats — roast the vegetables on the same tray for easy cleanup.'),
  m('di-int-2', 'dinner', 'International', ['non_veg'], 'Chicken Stir-Fry with Quinoa & Veggies',
    ['Chicken breast 150 g stir-fried with mixed vegetables', 'Quinoa 120 g cooked', 'Low-sodium soy sauce'],
    500, 42, 52, 14, 9, ['soy'], 'Use low-sodium soy sauce and add ginger, garlic and chilli for flavour.'),
  m('di-int-3', 'dinner', 'International', ['veg', 'vegan'], 'Whole-Wheat Pasta with Lentil Bolognese & Salad',
    ['Whole-wheat pasta 70 g dry weight', 'Lentil and tomato Bolognese 1 bowl', 'Rocket salad'],
    480, 22, 78, 9, 12, ['gluten'], 'Lentils make a protein-rich Bolognese that freezes well for meal prep.'),
  m('di-int-4', 'dinner', 'International', ['veg', 'vegan'], 'Chickpea & Spinach Curry with Quinoa',
    ['Chickpea and spinach curry 1 bowl', 'Quinoa 120 g cooked', 'Lemon wedge'],
    460, 22, 64, 14, 13, [], 'A fibre-packed dinner bowl that comes together in 20 minutes.'),
  m('di-int-5', 'dinner', 'International', ['veg', 'vegan'], 'Black Bean & Sweet Potato Bowl with Guacamole',
    ['Black beans 120 g', 'Roasted sweet potato 150 g', 'Guacamole 60 g + shredded lettuce'],
    470, 18, 74, 14, 15, [], 'A colourful bowl with slow carbs and plenty of fibre.'),
  m('di-int-6', 'dinner', 'International', ['veg'], 'Mediterranean Veggie & Feta Bake with Salad',
    ['Baked vegetables with feta 50 g and olives', 'Side salad with olive oil and lemon', '1 slice whole-grain pita'],
    420, 20, 40, 21, 9, ['dairy', 'gluten'], 'Feta adds plenty of flavour, so a little goes a long way.'),
  m('di-int-7', 'dinner', 'International', ['keto'], 'Zucchini Noodles with Pesto & Grilled Tofu',
    ['Zucchini noodles 200 g', 'Grilled tofu 150 g', 'Basil pesto 1 tbsp'],
    450, 24, 15, 33, 7, ['tree_nuts', 'soy'], 'Pesto often contains pine nuts or cashews — make a seed-free version if needed.'),
  m('di-int-8', 'dinner', 'International', ['keto'], 'Creamy Mushroom & Spinach Skillet with Avocado',
    ['Mushrooms and spinach in a light cream sauce', 'Half an avocado (75 g)', 'Garlic and herbs'],
    430, 18, 16, 34, 8, ['dairy'], 'Use half cream and half cream cheese for a thicker sauce with fewer carbs.'),
  m('di-int-9', 'dinner', 'International', ['keto'], 'Roasted Cauliflower Steaks with Guacamole',
    ['Roasted cauliflower steaks 200 g', 'Guacamole 80 g', 'Pumpkin seeds 15 g'],
    430, 12, 20, 35, 11, [], 'Roast the cauliflower until golden at the edges for a satisfying meat-free dinner.')
];

const ALLERGEN_RULES = [
  { tag: 'dairy', label: 'dairy', words: ['dairy', 'milk', 'lactose', 'paneer', 'cheese', 'curd', 'yogurt', 'yoghurt', 'ghee', 'butter', 'cream', 'feta', 'halloumi', 'mozzarella', 'buttermilk'] },
  { tag: 'gluten', label: 'gluten / wheat', words: ['gluten', 'wheat', 'roti', 'chapati', 'bread', 'toast', 'oats', 'pasta', 'bagel', 'sourdough', 'multigrain', 'granola', 'pita'] },
  { tag: 'egg', label: 'egg', words: ['egg', 'eggs', 'omelette', 'omelet', 'bhurji'] },
  { tag: 'peanut', label: 'peanut', words: ['peanut', 'peanuts', 'groundnut'] },
  { tag: 'tree_nuts', label: 'tree nuts', words: ['nut', 'nuts', 'almond', 'almonds', 'walnut', 'walnuts', 'cashew', 'cashews', 'pistachio', 'pesto', 'pine nut', 'pine nuts'] },
  { tag: 'soy', label: 'soy', words: ['soy', 'soya', 'tofu', 'edamame'] },
  { tag: 'fish', label: 'fish', words: ['fish', 'salmon', 'tuna', 'seafood'] },
  { tag: 'shellfish', label: 'shellfish', words: ['shellfish', 'prawn', 'prawns', 'shrimp', 'crab', 'lobster'] },
  { tag: 'sesame', label: 'sesame', words: ['sesame', 'til', 'tahini', 'hummus'] },
  { tag: 'mustard', label: 'mustard', words: ['mustard'] }
];

const ALLERGEN_WORDS_BY_TAG = Object.fromEntries(
  ALLERGEN_RULES.map((rule) => [rule.tag, rule.words])
);

function parseAllergies(allergyText) {
  const raw = text(allergyText, 400);
  const tags = new Set();
  const terms = new Set();
  if (!raw) return { raw, tags, terms };

  const phrases = raw
    .toLowerCase()
    .split(/[,;\n/]+|\band\b|\bplus\b|&/g)
    .map((phrase) => phrase.trim())
    .filter(Boolean);

  for (const phrase of phrases) {
    for (const rule of ALLERGEN_RULES) {
      if (rule.words.some((word) => phrase.includes(word))) tags.add(rule.tag);
    }
    const cleaned = phrase
      .replace(/\b(i am|i'm|allergic|allergy|allergies|intolerant|intolerance|to|no|avoid|without|cannot|can't|have|has|a|an|the|and|of)\b/g, ' ')
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (cleaned && cleaned.length >= 3) {
      cleaned.split(' ').forEach((token) => {
        if (token.length >= 3) terms.add(token);
      });
    }
  }
  return { raw, tags, terms };
}

function mealViolatesAllergies(meal, allergy) {
  if (meal.allergens.some((tag) => allergy.tags.has(tag))) return true;
  if (!allergy.terms.size) return false;
  const haystack = `${meal.name} ${meal.items.join(' ')}`.toLowerCase();
  for (const term of allergy.terms) {
    if (term.length < 3) continue;
    if (new RegExp(`\\b${term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(haystack)) return true;
  }
  return false;
}

function normalizeDietInput(input = {}) {
  const goalRaw = text(input.goal, 40).toLowerCase().replace(/[\s-]+/g, '_');
  const goalMap = {
    weight_loss: 'weight_loss',
    fat_loss: 'weight_loss',
    lose_fat: 'weight_loss',
    fatloss: 'weight_loss',
    muscle_gain: 'muscle_gain',
    muscle: 'muscle_gain',
    build_muscle: 'muscle_gain',
    maintenance: 'maintenance',
    maintain: 'maintenance',
    general_fitness: 'maintenance',
    general: 'maintenance'
  };
  const goal = goalMap[goalRaw];
  if (!goal) {
    throw new AiInputError('Choose a goal: fat loss, muscle gain or maintenance.');
  }

  const prefRaw = text(input.dietary_preference ?? input.preference ?? input.diet, 40)
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
  const prefMap = {
    veg: 'veg',
    vegetarian: 'veg',
    non_veg: 'non_veg',
    nonveg: 'non_veg',
    non_vegetarian: 'non_veg',
    'non_veg': 'non_veg',
    vegan: 'vegan',
    plant_based: 'vegan',
    keto: 'keto',
    ketogenic: 'keto',
    low_carb: 'keto'
  };
  const preference = prefMap[prefRaw];
  if (!preference) {
    throw new AiInputError('Choose a dietary preference: veg, non-veg, vegan or keto.');
  }

  const calorieRaw = input.calorie_target ?? input.calories;
  const calorieTarget = calorieRaw === undefined || calorieRaw === null || calorieRaw === ''
    ? 2000
    : Number(calorieRaw);
  if (!Number.isFinite(calorieTarget) || calorieTarget < 1000 || calorieTarget > 4500) {
    throw new AiInputError('Calorie target must be between 1,000 and 4,500 kcal.');
  }

  const allergies = text(input.allergies, 400);
  return { goal, preference, calorieTarget: Math.round(calorieTarget), allergies };
}

function dietMealEligible(meal, preference) {
  if (preference === 'veg') return meal.diets.includes('veg') || meal.diets.includes('vegan');
  if (preference === 'vegan') return meal.diets.includes('vegan');
  if (preference === 'keto') return meal.diets.includes('keto');
  // non-veg: any regular (non-keto-specific) meal, including vegetarian sides/options
  return (
    (meal.diets.includes('veg') || meal.diets.includes('vegan') || meal.diets.includes('non_veg')) &&
    !meal.diets.includes('keto')
  );
}

function scoreMeal(meal, goal, preference) {
  const protein = meal.protein_g;
  const fiber = meal.fiber_g;
  if (goal === 'muscle_gain') return protein * 2.2 + fiber * 0.5;
  if (goal === 'weight_loss') return protein * 1.6 + fiber * 1.5;
  if (preference === 'keto') return protein * 1.8 + meal.fat_g * 0.3 - meal.carbs_g * 0.2;
  return protein * 1.5 + fiber;
}

function sortCandidates(list, goal, preference, preferNonVeg) {
  return list.slice().sort((a, b) => {
    if (preferNonVeg) {
      const nv = Number(b.diets.includes('non_veg')) - Number(a.diets.includes('non_veg'));
      if (nv !== 0) return nv;
    }
    const diff = scoreMeal(b, goal, preference) - scoreMeal(a, goal, preference);
    if (diff !== 0) return diff;
    return a.id.localeCompare(b.id);
  });
}

function scaleMeal(base, factor) {
  const portion = round2(factor);
  const label =
    portion > 1.05
      ? `${portion.toFixed(2).replace(/0+$/, '').replace(/\.$/, '')}× standard portion`
      : portion < 0.95
        ? `${portion.toFixed(2).replace(/0+$/, '').replace(/\.$/, '')}× standard portion`
        : 'Standard portion';
  return {
    id: base.id,
    cuisine: base.cuisine,
    name: base.name,
    items: base.items.slice(),
    calories: Math.round(base.calories * factor),
    protein_g: Math.round(base.protein_g * factor),
    carbs_g: Math.round(base.carbs_g * factor),
    fat_g: Math.round(base.fat_g * factor),
    fiber_g: Math.round(base.fiber_g * factor),
    allergens: base.allergens.slice(),
    tip: base.tip,
    portion_factor: portion,
    portion_label: label
  };
}

function buildLocalDietPlan(input) {
  const normalized = normalizeDietInput(input);
  const goal = DIET_GOALS[normalized.goal];
  const pref = DIET_PREFERENCES[normalized.preference];
  const allergy = parseAllergies(normalized.allergies);
  const excludedTags = [...allergy.tags];
  const limitedSlots = [];

  const meals = [];
  SLOT_META.forEach((slot, slotIndex) => {
    const candidates = MEALS.filter(
      (meal) =>
        meal.slot === slot.key &&
        dietMealEligible(meal, normalized.preference) &&
        !mealViolatesAllergies(meal, allergy)
    );

    if (!candidates.length) {
      throw new AiInputError(
        `We could not build a safe ${pref.label} plan with those allergy restrictions. Try removing one allergy or consult a dietitian.`
      );
    }

    const indian = sortCandidates(
      candidates.filter((meal) => meal.cuisine === 'Indian'),
      normalized.goal,
      normalized.preference,
      normalized.preference === 'non_veg'
    );
    const intl = sortCandidates(
      candidates.filter((meal) => meal.cuisine === 'International'),
      normalized.goal,
      normalized.preference,
      normalized.preference === 'non_veg'
    );

    const isNonVegMeal = (meal) => Boolean(meal && meal.diets.includes('non_veg'));
    let indianPick = indian[0] || null;
    let intlPick = intl[0] || null;

    if (
      normalized.preference === 'non_veg' &&
      !isNonVegMeal(indianPick) &&
      !isNonVegMeal(intlPick)
    ) {
      const nvIndian = indian.find(isNonVegMeal);
      const nvIntl = intl.find(isNonVegMeal);
      if (nvIndian) indianPick = nvIndian;
      else if (nvIntl) intlPick = nvIntl;
    }

    let pair;
    if (indianPick && intlPick) {
      pair = slotIndex % 2 === 0 ? [indianPick, intlPick] : [intlPick, indianPick];
    } else if (indianPick) {
      pair = [indianPick, indian[1] || null];
      limitedSlots.push(slot.label);
    } else if (intlPick) {
      pair = [intlPick, intl[1] || null];
      limitedSlots.push(slot.label);
    } else {
      pair = [candidates[0], candidates[1] || null];
      limitedSlots.push(slot.label);
    }

    const share = goal.shares[slot.key];
    const allocated = normalized.calorieTarget * share;
    const factorFor = (meal) => clamp(allocated / meal.calories, 0.5, 3);

    const primary = scaleMeal(pair[0], factorFor(pair[0]));
    const alternative = pair[1] ? scaleMeal(pair[1], factorFor(pair[1])) : null;

    meals.push({
      slot: slot.key,
      slot_label: slot.label,
      time: slot.time,
      primary,
      alternative
    });
  });

  const totals = meals.reduce(
    (sum, meal) => ({
      calories: sum.calories + meal.primary.calories,
      protein_g: sum.protein_g + meal.primary.protein_g,
      carbs_g: sum.carbs_g + meal.primary.carbs_g,
      fat_g: sum.fat_g + meal.primary.fat_g,
      fiber_g: sum.fiber_g + meal.primary.fiber_g
    }),
    { calories: 0, protein_g: 0, carbs_g: 0, fat_g: 0, fiber_g: 0 }
  );

  const allergyLabels = excludedTags.map((tag) => {
    const rule = ALLERGEN_RULES.find((item) => item.tag === tag);
    return rule ? rule.label : tag;
  });
  const allergyNotes = [];
  if (normalized.allergies) {
    allergyNotes.push(
      allergyLabels.length
        ? `Meals containing ${allergyLabels.join(', ')} were filtered out.`
        : 'Meals matching your allergy notes were filtered out.'
    );
    allergyNotes.push('Always check packaged-food labels — recipes and brands can vary.');
  }
  if (limitedSlots.length) {
    allergyNotes.push(
      `Limited options after allergy filters for: ${limitedSlots.join(', ')}. Both options may come from the same cuisine in those slots.`
    );
  }

  const tips = [
    goal.tip,
    'Swap the recommended option with the alternative whenever you like — both are portioned for the same meal slot.',
    'Sip 2.5-3 litres of water through the day, and add electrolytes on heavy-sweat training days.',
    'This is general fitness nutrition guidance, not medical advice. Consult a doctor or registered dietitian for clinical conditions or severe allergies.'
  ];

  return {
    source: 'local',
    generated_at: new Date().toISOString(),
    title: `Your ${pref.label} ${goal.label} Day Plan`,
    summary: `${pref.label} meals with an Indian and an international option in every slot, portioned to about ${normalized.calorieTarget} kcal.`,
    goal: goal.label,
    goal_key: normalized.goal,
    dietary_preference: normalized.preference,
    dietary_label: pref.label,
    target_calories: normalized.calorieTarget,
    totals: { ...totals, difference: normalized.calorieTarget - totals.calories },
    macro_targets: macroTargetsFor(normalized.goal, normalized.preference, normalized.calorieTarget),
    meals,
    allergies_filtered: allergyLabels,
    allergy_notes: allergyNotes,
    tips
  };
}

function macroTargetsFor(goalKey, preference, calories) {
  let proteinPct = 0.25;
  let fatPct = 0.3;
  if (goalKey === 'muscle_gain') {
    proteinPct = 0.3;
    fatPct = 0.25;
  } else if (goalKey === 'weight_loss') {
    proteinPct = 0.3;
    fatPct = 0.28;
  } else if (preference === 'keto') {
    proteinPct = 0.25;
    fatPct = 0.68;
  }
  const carbsPct = Math.max(0.05, 1 - proteinPct - fatPct);
  return {
    protein_g: Math.round((calories * proteinPct) / 4),
    carbs_g: Math.round((calories * carbsPct) / 4),
    fat_g: Math.round((calories * fatPct) / 9)
  };
}

function mealContainsForbidden(meal, forbiddenWords) {
  if (!meal || typeof meal !== 'object') return true;
  const haystack = [meal.name, ...(Array.isArray(meal.items) ? meal.items : []), meal.tip]
    .map((value) => String(value || ''))
    .join(' ')
    .toLowerCase();
  return forbiddenWords.some((word) => {
    if (!word) return false;
    return new RegExp(`\\b${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(haystack);
  });
}

function normalizeLlmMeal(rawMeal) {
  if (!rawMeal || typeof rawMeal !== 'object') return null;
  const name = text(rawMeal.name, 120);
  const items = uniqueStrings(rawMeal.items, 8, 160);
  const calories = Number(rawMeal.calories);
  const protein = Number(rawMeal.protein_g ?? rawMeal.protein);
  const carbs = Number(rawMeal.carbs_g ?? rawMeal.carbs);
  const fat = Number(rawMeal.fat_g ?? rawMeal.fat);
  if (!name || !items.length) return null;
  if (![calories, protein, carbs, fat].every((value) => Number.isFinite(value) && value >= 0)) return null;
  if (calories < 80 || calories > 2500) return null;
  const cuisine = text(rawMeal.cuisine, 30) || 'Chef’s option';
  return {
    cuisine,
    name,
    items,
    calories: Math.round(calories),
    protein_g: Math.round(protein),
    carbs_g: Math.round(carbs),
    fat_g: Math.round(fat),
    fiber_g: Math.max(0, Math.round(Number(rawMeal.fiber_g ?? rawMeal.fiber) || 0)),
    allergens: [],
    tip: text(rawMeal.tip, 240),
    portion_factor: 1,
    portion_label: 'Chef’s portion'
  };
}

function normalizeLlmDiet(parsed, local, allergy) {
  if (!parsed || !Array.isArray(parsed.meals) || parsed.meals.length !== 4) return null;

  const forbidden = new Set();
  for (const tag of allergy.tags) {
    (ALLERGEN_WORDS_BY_TAG[tag] || []).forEach((word) => forbidden.add(word.toLowerCase()));
  }
  for (const term of allergy.terms) forbidden.add(term.toLowerCase());
  const forbiddenWords = [...forbidden].filter((word) => word.length >= 3);

  const meals = [];
  for (let i = 0; i < 4; i += 1) {
    const raw = parsed.meals[i];
    const localSlot = local.meals[i];
    const primary = normalizeLlmMeal(raw?.primary);
    const alternative = raw?.alternative ? normalizeLlmMeal(raw.alternative) : null;
    if (!primary) return null;
    if (mealContainsForbidden(primary, forbiddenWords)) return null;
    if (alternative && mealContainsForbidden(alternative, forbiddenWords)) return null;
    meals.push({
      slot: localSlot.slot,
      slot_label: localSlot.slot_label,
      time: localSlot.time,
      primary,
      alternative
    });
  }

  const totals = meals.reduce(
    (sum, meal) => ({
      calories: sum.calories + meal.primary.calories,
      protein_g: sum.protein_g + meal.primary.protein_g,
      carbs_g: sum.carbs_g + meal.primary.carbs_g,
      fat_g: sum.fat_g + meal.primary.fat_g,
      fiber_g: sum.fiber_g + meal.primary.fiber_g
    }),
    { calories: 0, protein_g: 0, carbs_g: 0, fat_g: 0, fiber_g: 0 }
  );

  // Keep the AI plan close to the requested calorie target.
  if (Math.abs(totals.calories - local.target_calories) > local.target_calories * 0.2) return null;

  return {
    ...local,
    source: 'ai',
    generated_at: new Date().toISOString(),
    title: text(parsed.title, 120) || local.title,
    summary: text(parsed.summary, 500) || local.summary,
    totals: { ...totals, difference: local.target_calories - totals.calories },
    meals,
    tips: uniqueStrings([...(Array.isArray(parsed.tips) ? parsed.tips : []), ...local.tips], 8, 320),
    allergy_notes: [...local.allergy_notes, 'AI-generated meals were checked against your listed allergies.']
  };
}

async function generateDietPlan(input) {
  const local = buildLocalDietPlan(input);
  if (!llmEnabled()) return local;

  const allergy = parseAllergies(text(input?.allergies, 400));
  const systemPrompt =
    'You are the sports nutritionist at 365 FITNESS. You create practical, culturally flexible Indian and international meal plans. ' +
    'Return ONLY a valid JSON object (no markdown, no commentary). Never include any food that contains the user\'s listed allergens. Use realistic calorie and macro numbers that roughly match (protein*4 + carbs*4 + fat*9 within 12% of calories).';

  const userPrompt = `Create a one-day meal plan with exactly 4 meals: Breakfast, Lunch, Snacks, Dinner.
- Goal: ${local.goal}
- Dietary preference: ${local.dietary_label} (${local.dietary_preference})
- Calorie target: ${local.target_calories} kcal (get within 10%)
- Allergies / avoid: ${text(input?.allergies, 400) || 'none'}
- Every meal must include a primary option and an alternative, with a mix of Indian and international options across the day.

Return JSON with this shape:
{
  "title": string,
  "summary": string,
  "tips": string[],
  "meals": [
    {
      "slot": "Breakfast" | "Lunch" | "Snacks" | "Dinner",
      "primary": { "cuisine": "Indian" | "International", "name": string, "items": string[], "calories": number, "protein_g": number, "carbs_g": number, "fat_g": number, "fiber_g": number, "tip": string },
      "alternative": { same fields as primary }
    }
  ]
}
The 4 meals must be in order: Breakfast, Lunch, Snacks, Dinner. Primary calories across the 4 meals should total about ${local.target_calories} kcal.`;

  try {
    const parsed = await askLlmJson(systemPrompt, userPrompt);
    const enhanced = normalizeLlmDiet(parsed, local, allergy);
    return enhanced || local;
  } catch (err) {
    console.warn('[ai] Diet LLM fallback to local engine:', err.message);
    return local;
  }
}

// ─────────────────────────────────────────────────────────────
//  C. AI BMI & PROGRESS CHECKER
// ─────────────────────────────────────────────────────────────

const BMI_CATEGORIES = {
  underweight: { label: 'Underweight', color: '#00d4ff' },
  normal: { label: 'Normal weight', color: '#c6f21d' },
  overweight: { label: 'Overweight', color: '#ffb547' },
  obese: { label: 'Obese', color: '#ff5f6d' }
};

function bmiCategoryFor(bmi) {
  if (bmi < 18.5) return 'underweight';
  if (bmi < 25) return 'normal';
  if (bmi < 30) return 'overweight';
  return 'obese';
}

function adviceForBmi(category, bmi) {
  const common = [
    'BMI is a screening tool, not a diagnosis — it cannot tell muscle from fat. Track your waist and how you feel alongside it.',
    'For people of South Asian descent, health risk can rise from a BMI around 23, so waist circumference is a useful extra check.'
  ];

  if (category === 'underweight') {
    return [
      'You are below the healthy BMI range. Focus on steady, nutrient-dense calorie surplus rather than empty calories.',
      'Aim for 1.2-1.6 g of protein per kg of bodyweight and add strength training 2-3 times per week to build healthy mass.',
      'Include energy-dense foods such as nuts, seeds, dairy or plant milks, bananas, dal, eggs and whole grains across 5-6 small meals.',
      'If the weight loss was unintentional or you feel tired often, speak to a doctor or registered dietitian.',
      ...common
    ];
  }
  if (category === 'normal') {
    return [
      'Your BMI is in the healthy range. The goal now is to maintain it while building strength and stamina.',
      'Aim for at least 150 minutes of moderate activity per week plus 2 full-body strength sessions.',
      'Keep protein around 1.2-1.6 g per kg of bodyweight and fill half your plate with vegetables and fruit.',
      'Watch waist circumference and sleep quality — both matter as much as the number on the scale.',
      ...common
    ];
  }
  if (category === 'overweight') {
    return [
      'Your BMI is above the healthy range. A gradual loss of 0.25-0.75 kg per week is realistic and sustainable.',
      'Create a moderate calorie deficit (about 300-500 kcal below maintenance) rather than crash dieting.',
      'Prioritise protein (1.6-2.0 g per kg of goal bodyweight), fibre-rich vegetables, dal, whole grains and 2.5-3 litres of water.',
      'Combine 3 strength sessions with 2 low-impact cardio sessions and aim for 7,000-9,000 daily steps.',
      'Cut liquid calories first — sugary drinks, packaged juices and excess alcohol are easy wins.',
      ...common
    ];
  }
  return [
    'Your BMI is in the obese range. Start with low-impact activity and build consistency before intensity.',
    'Book a check-up for blood pressure, blood sugar and cholesterol so your plan is informed by your full health picture.',
    'Aim for a 300-500 kcal daily deficit with high-protein meals, plenty of vegetables and minimal ultra-processed food.',
    'Begin with brisk walking, cycling or swimming 3-5 times a week, and add 2-3 gentle strength sessions.',
    'Even a 5-10% reduction in body weight can meaningfully improve blood pressure, blood sugar and joint health.',
    ...common
  ];
}

function parseHistory(history) {
  if (!Array.isArray(history)) return [];
  const byDate = new Map();
  for (const entry of history.slice(-60)) {
    if (!entry || typeof entry !== 'object') continue;
    const date = text(entry.date, 10);
    const weight = Number(entry.weight_kg ?? entry.weight);
    if (!isValidDateString(date) || !Number.isFinite(weight) || weight < 20 || weight > 350) continue;
    byDate.set(date, { date, weight_kg: round1(weight) });
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

function buildTrend(entries, category) {
  if (!entries.length) {
    return {
      entries: 0,
      direction: 'none',
      change_kg: 0,
      weekly_change_kg: 0,
      suggestion: 'Log your weight once a week to unlock trend insights. Same day, same time, after waking up is ideal.'
    };
  }

  const first = entries[0];
  const latest = entries[entries.length - 1];
  if (entries.length === 1) {
    return {
      entries: 1,
      first,
      latest,
      direction: 'none',
      change_kg: 0,
      weekly_change_kg: 0,
      suggestion: 'Great first check-in. Add another weight next week to see your direction and pace.'
    };
  }

  const change = round1(latest.weight_kg - first.weight_kg);
  const days = Math.max(1, diffDays(first.date, latest.date));
  const weeks = Math.max(days / 7, 1 / 7);
  const weekly = round2(change / weeks);
  const direction = change <= -0.2 ? 'losing' : change >= 0.2 ? 'gaining' : 'stable';
  let suggestion;

  if (category === 'underweight') {
    if (direction === 'gaining' && weekly >= 0.2 && weekly <= 0.7) {
      suggestion = 'Your upward trend is right on track — a gain of 0.2-0.7 kg per week is ideal for building healthy mass.';
    } else if (direction === 'gaining' && weekly > 0.7) {
      suggestion = 'You are gaining faster than the recommended 0.2-0.7 kg per week. Trim the surplus slightly and keep training consistent.';
    } else {
      suggestion = 'The trend is not moving upward yet. Add one energy-dense snack and one protein-rich meal to your day and keep logging weekly.';
    }
  } else if (category === 'overweight' || category === 'obese') {
    const losingRate = Math.abs(weekly);
    if (direction === 'losing' && losingRate >= 0.25 && losingRate <= 1.0) {
      suggestion = 'Your trend is on track — 0.25-1.0 kg per week is a sustainable pace. Keep the strength work and protein high.';
    } else if (direction === 'losing' && losingRate > 1.2) {
      suggestion = 'That is faster than the recommended 0.25-1.0 kg per week. Eat a little more protein and fibre so you lose fat, not muscle.';
    } else if (direction === 'gaining') {
      suggestion = 'The scale is trending up. Review portions, liquid calories and weekend meals, and add 1,500-2,000 daily steps this week.';
    } else {
      suggestion = 'Your weight is holding steady. Tighten your calorie deficit by about 150-200 kcal per day or add two short walks this week.';
    }
  } else if (direction === 'stable') {
    suggestion = 'Your weight is stable, which is perfect for maintenance. Keep strength training and let performance be your progress marker.';
  } else if (direction === 'losing') {
    suggestion = 'You are losing weight while already in the healthy range. Make sure you are eating enough and fueling your training — add a protein-rich snack if energy is low.';
  } else {
    suggestion = 'You are gaining in the healthy range. That can be lean muscle if you are strength training — track your waist and strength gains alongside the scale.';
  }

  return {
    entries: entries.length,
    first,
    latest,
    change_kg: change,
    weekly_change_kg: weekly,
    direction,
    suggestion
  };
}

function buildBmiResult(input = {}) {
  const height = Number(input.height_cm ?? input.height);
  const weight = Number(input.weight_kg ?? input.weight);
  if (!Number.isFinite(height) || height < 80 || height > 250) {
    throw new AiInputError('Height must be between 80 and 250 cm.');
  }
  if (!Number.isFinite(weight) || weight < 20 || weight > 350) {
    throw new AiInputError('Weight must be between 20 and 350 kg.');
  }

  const heightM = height / 100;
  const bmi = round1(weight / (heightM * heightM));
  const categoryKey = bmiCategoryFor(bmi);
  const category = BMI_CATEGORIES[categoryKey];
  const minHealthy = round1(18.5 * heightM * heightM);
  const maxHealthy = round1(24.9 * heightM * heightM);

  let direction = 'maintain';
  let change = 0;
  if (weight > maxHealthy) {
    direction = 'lose';
    change = round1(weight - maxHealthy);
  } else if (weight < minHealthy) {
    direction = 'gain';
    change = round1(minHealthy - weight);
  }

  const history = parseHistory(input.history);
  const trend = buildTrend(history, categoryKey);

  return {
    source: 'local',
    generated_at: new Date().toISOString(),
    bmi,
    category: category.label,
    category_key: categoryKey,
    category_color: category.color,
    height_cm: round1(height),
    weight_kg: round1(weight),
    healthy_weight_range: { min_kg: minHealthy, max_kg: maxHealthy },
    weight_to_healthy_range_kg: change,
    direction,
    indian_bmi_note:
      bmi >= 23 && bmi < 25
        ? 'Your BMI is in the standard healthy range, but it is at or above the 23 cut-off used for South Asian populations — keep an eye on waist circumference and body fat.'
        : null,
    advice: adviceForBmi(categoryKey, bmi),
    trend
  };
}

module.exports = {
  AiInputError,
  llmEnabled,
  generateWorkoutPlan,
  generateDietPlan,
  checkBmi: buildBmiResult,
  // exported for tests and reuse
  _internals: {
    normalizeWorkoutInput,
    buildLocalWorkoutPlan,
    normalizeDietInput,
    buildLocalDietPlan,
    parseAllergies,
    buildBmiResult,
    buildTrend
  }
};
