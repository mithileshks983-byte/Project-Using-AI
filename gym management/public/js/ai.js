/* ============================================================
   365 FITNESS — AI tools frontend
   Workout planner · Diet planner · BMI & progress checker
   Exposes: window.AI
   ============================================================ */
(function () {
  'use strict';

  const { escapeHtml } = window.API;
  const App = window.App;

  const state = {
    workoutPlan: null,
    dietPlan: null,
    bmiResult: null,
    progress: [],
    lastHeight: null,
    initialised: false,
    initialMarkup: {}
  };

  function icon(name) {
    return App.icon(name);
  }

  function el(id) {
    return document.getElementById(id);
  }

  function val(id) {
    const node = el(id);
    return node ? String(node.value || '').trim() : '';
  }

  /* ── Per-user local storage ─────────────────────────────── */
  function storageKey(name) {
    const uid = (App.state.user && App.state.user.id) || 'guest';
    return `fitness365_${name}_v1_${uid}`;
  }

  function loadStored(name, fallback) {
    try {
      const raw = localStorage.getItem(storageKey(name));
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function saveStored(name, value) {
    try {
      localStorage.setItem(storageKey(name), JSON.stringify(value));
    } catch {
      /* storage may be unavailable */
    }
  }

  function loadUserData() {
    const raw = loadStored('progress', []);
    const list = Array.isArray(raw)
      ? raw.filter((e) => e && /^\d{4}-\d{2}-\d{2}$/.test(String(e.date)) && Number.isFinite(Number(e.weight_kg)))
      : [];
    const seen = new Map();
    list.forEach((e) => seen.set(e.date, { date: e.date, weight_kg: Math.round(Number(e.weight_kg) * 10) / 10 }));
    state.progress = Array.from(seen.values()).sort((a, b) => a.date.localeCompare(b.date));
    const storedHeight = Number(loadStored('height', 0));
    state.lastHeight = Number.isFinite(storedHeight) && storedHeight >= 80 && storedHeight <= 250 ? storedHeight : null;
  }

  function saveProgress() {
    state.progress.sort((a, b) => a.date.localeCompare(b.date));
    saveStored('progress', state.progress);
  }

  /* ── Shared result markup ───────────────────────────────── */
  function loadingMarkup(text) {
    return `<div class="result-loading"><span class="spinner"></span><span>${escapeHtml(text)}</span></div>`;
  }

  function emptyMarkup(iconName, tone, title, text) {
    return `
      <div class="result-empty">
        <span class="result-empty-icon ${tone}">${icon(iconName)}</span>
        <h3>${escapeHtml(title)}</h3>
        <p>${text}</p>
      </div>
    `;
  }

  function sourceBadge(source) {
    const isAi = source === 'ai';
    return `<span class="source-badge ${isAi ? 'ai' : 'local'}">${icon(isAi ? 'sparkles' : 'shield')} ${isAi ? 'AI Enhanced' : 'Smart Engine · Offline'}</span>`;
  }

  function showFormError(id, message) {
    const node = el(id);
    if (!node) return;
    node.textContent = message || '';
    node.hidden = !message;
  }

  /* ── AI tabs ────────────────────────────────────────────── */
  function switchTool(tool) {
    document.querySelectorAll('.ai-tab').forEach((tab) => {
      const active = tab.getAttribute('data-ai-tool') === tool;
      tab.classList.toggle('is-active', active);
      tab.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    document.querySelectorAll('.ai-pane').forEach((pane) => {
      pane.hidden = pane.getAttribute('data-ai-pane') !== tool;
    });
  }

  /* ── A. WORKOUT PLANNER ─────────────────────────────────── */
  function buildWorkoutText(plan) {
    const lines = [];
    lines.push('365 FITNESS — AI WORKOUT PLAN');
    lines.push('='.repeat(44));
    lines.push(`Generated: ${new Date(plan.generated_at || Date.now()).toLocaleString('en-IN')}`);
    lines.push(plan.title || '');
    lines.push(plan.summary || '');
    lines.push('');
    lines.push(`Goal: ${plan.goal}`);
    lines.push(`Experience: ${plan.experience}`);
    lines.push(`Training days: ${plan.days_per_week} per week`);
    lines.push(`Equipment: ${plan.equipment}`);
    lines.push(`Session length: ~${plan.session_minutes} minutes`);
    lines.push(`Injuries considered: ${(plan.injuries_considered || []).length ? plan.injuries_considered.join(', ') : 'None listed'}`);
    lines.push('');

    (plan.days || []).forEach((day) => {
      lines.push('-'.repeat(44));
      lines.push(`${(day.day || '').toUpperCase()} — ${day.focus} (${day.type === 'rest' ? 'Recovery' : `${day.duration} min`})`);
      if (day.warmup && day.warmup.length) {
        lines.push('  Warm-up:');
        day.warmup.forEach((w) => lines.push(`    • ${w}`));
      }
      if (day.exercises && day.exercises.length) {
        lines.push(day.type === 'rest' ? '  Recovery:' : '  Exercises:');
        day.exercises.forEach((ex, i) => {
          const rest = ex.rest && ex.rest !== '—' ? `, rest ${ex.rest}` : '';
          lines.push(`    ${i + 1}. ${ex.name} — ${ex.sets} × ${ex.reps}${rest}`);
          if (ex.notes) lines.push(`       ${ex.notes}`);
        });
      }
      if (day.finisher) lines.push(`  Finisher: ${day.finisher}`);
      if (day.cooldown && day.cooldown.length) {
        lines.push('  Cool-down:');
        day.cooldown.forEach((c) => lines.push(`    • ${c}`));
      }
      lines.push('');
    });

    lines.push('='.repeat(44));
    lines.push(`PROGRESSION: ${plan.progression || ''}`);
    lines.push('');
    lines.push(`COACH TIP: ${plan.coach_tip || ''}`);
    lines.push('');
    lines.push('SAFETY NOTES:');
    (plan.safety_notes || []).forEach((n) => lines.push(`  • ${n}`));
    lines.push('');
    lines.push('Generated by 365 FITNESS — general fitness guidance, not medical advice.');
    return lines.join('\n');
  }

  function dayCardMarkup(day) {
    const isRest = day.type === 'rest';
    const warmup = Array.isArray(day.warmup) ? day.warmup : [];
    const exercises = Array.isArray(day.exercises) ? day.exercises : [];
    const cooldown = Array.isArray(day.cooldown) ? day.cooldown : [];
    const exMarkup = exercises
      .map(
        (ex) => `
          <div class="ex-item">
            <div class="ex-main">
              <span class="ex-name">${escapeHtml(ex.name)}</span>
              ${ex.notes ? `<span class="ex-notes">${escapeHtml(ex.notes)}</span>` : ''}
            </div>
            <div class="ex-prescription">
              <b>${escapeHtml(ex.sets)} × ${escapeHtml(ex.reps)}</b>
              ${ex.rest && ex.rest !== '—' ? `<span>Rest ${escapeHtml(ex.rest)}</span>` : ''}
            </div>
          </div>
        `
      )
      .join('');

    return `
      <article class="day-card${isRest ? ' is-rest' : ''}">
        <div class="day-head">
          <span class="day-name">${escapeHtml(day.day)}</span>
          <div class="day-head-info">
            <span class="day-focus">${escapeHtml(day.focus)}</span>
            <span class="day-sub">${escapeHtml(day.label || '')}${day.duration ? ` · ~${escapeHtml(day.duration)} min` : ''}</span>
          </div>
          <span class="day-badge">${isRest ? 'RECOVERY' : 'TRAINING'}</span>
        </div>
        <div class="day-body">
          ${
            warmup.length
              ? `<div class="session-block"><span class="session-label">Warm-up</span><ul class="session-list">${warmup.map((w) => `<li>${escapeHtml(w)}</li>`).join('')}</ul></div>`
              : ''
          }
          ${
            exercises.length
              ? `<div class="session-block"><span class="session-label">${isRest ? 'Recovery plan' : 'Workout'}</span><div class="ex-list">${exMarkup}</div></div>`
              : ''
          }
          ${day.finisher ? `<p class="session-text finisher"><strong>Finisher:</strong> ${escapeHtml(day.finisher)}</p>` : ''}
          ${
            cooldown.length
              ? `<div class="session-block"><span class="session-label">Cool-down</span><ul class="session-list">${cooldown.map((c) => `<li>${escapeHtml(c)}</li>`).join('')}</ul></div>`
              : ''
          }
        </div>
      </article>
    `;
  }

  function renderWorkout(plan) {
    const container = el('workoutResult');
    if (!container) return;
    const injuries = Array.isArray(plan.injuries_considered) ? plan.injuries_considered : [];
    const meta = [
      `<span class="meta-chip">${icon('target')} Goal <b>${escapeHtml(plan.goal)}</b></span>`,
      `<span class="meta-chip cyan">${icon('activity')} Level <b>${escapeHtml(plan.experience)}</b></span>`,
      `<span class="meta-chip">${icon('calendar')} <b>${escapeHtml(plan.days_per_week)} days</b> / week</span>`,
      `<span class="meta-chip cyan">${icon('dumbbell')} ${escapeHtml(plan.equipment)}</span>`,
      `<span class="meta-chip">${icon('clock')} <b>~${escapeHtml(plan.session_minutes)} min</b> / session</span>`,
      injuries.length
        ? `<span class="meta-chip magenta">${icon('shield')} Care taken: <b>${escapeHtml(injuries.join(', '))}</b></span>`
        : ''
    ].join('');

    container.innerHTML = `
      <div class="result-head">
        <div class="result-head-main">
          <h3 class="result-title">${escapeHtml(plan.title || 'Your Workout Plan')}</h3>
          <p class="result-summary">${escapeHtml(plan.summary || '')}</p>
        </div>
        <div class="result-actions">
          ${sourceBadge(plan.source)}
          <button type="button" class="btn btn-outline btn-sm" data-ai-download="workout">${icon('download')} Download Plan</button>
        </div>
      </div>
      <div class="result-meta">${meta}</div>
      <div class="day-list">${(plan.days || []).map(dayCardMarkup).join('')}</div>
      <div class="result-footer">
        <div class="info-box">
          <h4>${icon('trend')} How to progress</h4>
          <p>${escapeHtml(plan.progression || '')}</p>
        </div>
        <div class="info-box">
          <h4>${icon('flame')} Coach tip</h4>
          <p>${escapeHtml(plan.coach_tip || '')}</p>
        </div>
        <div class="info-box warn" style="grid-column: 1 / -1;">
          <h4>${icon('shield')} Safety notes</h4>
          <ul class="session-list">
            ${(plan.safety_notes || []).map((note) => `<li>${escapeHtml(note)}</li>`).join('')}
          </ul>
        </div>
      </div>
    `;
  }

  async function handleWorkoutSubmit(event) {
    event.preventDefault();
    showFormError('workoutError', '');
    const btn = el('workoutSubmitBtn');
    const container = el('workoutResult');
    const payload = {
      goal: val('workoutGoal'),
      experience: val('workoutExperience'),
      days_per_week: Number(val('workoutDays')),
      equipment: val('workoutEquipment'),
      injuries: val('workoutInjuries')
    };
    if (container) container.innerHTML = loadingMarkup('Building your personalised 7-day plan…');
    App.setButtonLoading(btn, true);
    try {
      const plan = await window.API.workoutPlan(payload);
      state.workoutPlan = plan;
      renderWorkout(plan);
    } catch (err) {
      showFormError('workoutError', err.message || 'Could not build the plan.');
      if (container) container.innerHTML = emptyMarkup('dumbbell', 'lime', 'Could not build your plan', escapeHtml(err.message || 'Please check the form and try again.'));
    } finally {
      App.setButtonLoading(btn, false);
    }
  }

  /* ── B. DIET PLANNER ────────────────────────────────────── */
  function buildDietText(plan) {
    const lines = [];
    lines.push('365 FITNESS — AI DIET PLAN');
    lines.push('='.repeat(44));
    lines.push(`Generated: ${new Date(plan.generated_at || Date.now()).toLocaleString('en-IN')}`);
    lines.push(plan.title || '');
    lines.push(plan.summary || '');
    lines.push('');
    lines.push(`Goal: ${plan.goal}`);
    lines.push(`Dietary preference: ${plan.dietary_label} (${plan.dietary_preference})`);
    lines.push(`Calorie target: ${plan.target_calories} kcal`);
    lines.push(`Plan total: ${plan.totals.calories} kcal | Protein ${plan.totals.protein_g} g | Carbs ${plan.totals.carbs_g} g | Fat ${plan.totals.fat_g} g | Fibre ${plan.totals.fiber_g} g`);
    lines.push('');

    (plan.meals || []).forEach((meal) => {
      lines.push('-'.repeat(44));
      lines.push(`${(meal.slot_label || meal.slot || '').toUpperCase()} (${meal.time || ''})`);
      const opts = [
        { label: 'Option 1', meal: meal.primary },
        { label: 'Option 2', meal: meal.alternative }
      ].filter((o) => o.meal);
      opts.forEach(({ label, meal: m }) => {
        lines.push(`  [${label} · ${m.cuisine}${m.portion_label ? ` · ${m.portion_label}` : ''}] ${m.name}`);
        (m.items || []).forEach((item) => lines.push(`     - ${item}`));
        lines.push(`     Calories ${m.calories} kcal | Protein ${m.protein_g} g | Carbs ${m.carbs_g} g | Fat ${m.fat_g} g | Fibre ${m.fiber_g} g`);
        if (m.tip) lines.push(`     Tip: ${m.tip}`);
      });
      lines.push('');
    });

    lines.push('='.repeat(44));
    lines.push('TIPS:');
    (plan.tips || []).forEach((tip) => lines.push(`  • ${tip}`));
    if (plan.allergy_notes && plan.allergy_notes.length) {
      lines.push('');
      lines.push('ALLERGY NOTES:');
      plan.allergy_notes.forEach((note) => lines.push(`  • ${note}`));
    }
    lines.push('');
    lines.push('Generated by 365 FITNESS — general nutrition guidance, not medical advice.');
    return lines.join('\n');
  }

  function mealOptionMarkup(meal, isAlternative) {
    if (!meal) return '';
    const cuisineClass = /indian/i.test(meal.cuisine) ? 'indian' : 'intl';
    return `
      <div class="meal-option">
        <div class="macro-chips" style="margin-top: 0;">
          <span class="option-tag ${cuisineClass}">${escapeHtml(meal.cuisine)}</span>
          ${isAlternative ? '<span class="option-tag alt">Alternative</span>' : ''}
          ${meal.portion_label ? `<span class="option-portion">${escapeHtml(meal.portion_label)}</span>` : ''}
        </div>
        <span class="option-name">${escapeHtml(meal.name)}</span>
        <ul class="option-items">
          ${(meal.items || []).map((item) => `<li>${escapeHtml(item)}</li>`).join('')}
        </ul>
        <div class="macro-chips">
          <span class="chip-mini kcal">${escapeHtml(meal.calories)} kcal</span>
          <span class="chip-mini protein">Protein ${escapeHtml(meal.protein_g)} g</span>
          <span class="chip-mini carbs">Carbs ${escapeHtml(meal.carbs_g)} g</span>
          <span class="chip-mini fat">Fat ${escapeHtml(meal.fat_g)} g</span>
          ${meal.fiber_g !== undefined ? `<span class="chip-mini">Fibre ${escapeHtml(meal.fiber_g)} g</span>` : ''}
        </div>
        ${meal.tip ? `<p class="option-tip">${escapeHtml(meal.tip)}</p>` : ''}
      </div>
    `;
  }

  function renderDiet(plan) {
    const container = el('dietResult');
    if (!container) return;
    const totals = plan.totals || {};
    const targets = plan.macro_targets || {};
    const allergyNotes = Array.isArray(plan.allergy_notes) ? plan.allergy_notes : [];

    container.innerHTML = `
      <div class="result-head">
        <div class="result-head-main">
          <h3 class="result-title">${escapeHtml(plan.title || 'Your Diet Plan')}</h3>
          <p class="result-summary">${escapeHtml(plan.summary || '')}</p>
        </div>
        <div class="result-actions">
          ${sourceBadge(plan.source)}
          <button type="button" class="btn btn-outline btn-sm" data-ai-download="diet">${icon('download')} Download Plan</button>
        </div>
      </div>
      <div class="result-meta">
        <span class="meta-chip">${icon('target')} Goal <b>${escapeHtml(plan.goal)}</b></span>
        <span class="meta-chip cyan">${icon('leaf')} <b>${escapeHtml(plan.dietary_label)}</b></span>
        <span class="meta-chip">${icon('flame')} Target <b>${escapeHtml(plan.target_calories)} kcal</b></span>
      </div>
      <div class="macro-grid">
        <div class="macro-card lime"><b>${escapeHtml(totals.calories ?? '—')}</b><span>Calories</span><em>target ${escapeHtml(plan.target_calories)}</em></div>
        <div class="macro-card cyan"><b>${escapeHtml(totals.protein_g ?? '—')} g</b><span>Protein</span><em>target ${escapeHtml(targets.protein_g ?? '—')} g</em></div>
        <div class="macro-card amber"><b>${escapeHtml(totals.carbs_g ?? '—')} g</b><span>Carbs</span><em>target ${escapeHtml(targets.carbs_g ?? '—')} g</em></div>
        <div class="macro-card magenta"><b>${escapeHtml(totals.fat_g ?? '—')} g</b><span>Fat</span><em>target ${escapeHtml(targets.fat_g ?? '—')} g</em></div>
        <div class="macro-card"><b>${escapeHtml(totals.fiber_g ?? '—')} g</b><span>Fibre</span><em>per day</em></div>
      </div>
      ${
        allergyNotes.length
          ? `<div class="note-strip warn">${icon('shield')}<div><strong>Allergy check:</strong> ${allergyNotes.map((n) => escapeHtml(n)).join(' ')}</div></div>`
          : ''
      }
      <div class="meal-list">
        ${(plan.meals || [])
          .map(
            (meal) => `
              <article class="meal-card">
                <div class="meal-head">
                  <span class="meal-slot ${escapeHtml(meal.slot)}">${escapeHtml(meal.slot_label)}</span>
                  <span class="meal-time">${escapeHtml(meal.time || '')}</span>
                </div>
                <div class="meal-options">
                  ${mealOptionMarkup(meal.primary, false)}
                  ${mealOptionMarkup(meal.alternative, true)}
                </div>
              </article>
            `
          )
          .join('')}
      </div>
      <div class="info-box">
        <h4>${icon('sparkles')} Nutrition coach tips</h4>
        <ul class="tip-list" style="margin-top: 8px;">
          ${(plan.tips || []).map((tip) => `<li>${icon('check')}<span>${escapeHtml(tip)}</span></li>`).join('')}
        </ul>
      </div>
    `;
  }

  async function handleDietSubmit(event) {
    event.preventDefault();
    showFormError('dietError', '');
    const btn = el('dietSubmitBtn');
    const container = el('dietResult');
    const payload = {
      goal: val('dietGoal'),
      dietary_preference: val('dietPreference'),
      calorie_target: Number(val('dietCalories')),
      allergies: val('dietAllergies')
    };
    if (!Number.isFinite(payload.calorie_target) || payload.calorie_target < 1000 || payload.calorie_target > 4500) {
      showFormError('dietError', 'Calorie target must be between 1,000 and 4,500 kcal.');
      return;
    }
    if (container) container.innerHTML = loadingMarkup('Plating your Indian + international meal plan…');
    App.setButtonLoading(btn, true);
    try {
      const plan = await window.API.dietPlan(payload);
      state.dietPlan = plan;
      renderDiet(plan);
    } catch (err) {
      showFormError('dietError', err.message || 'Could not build the diet plan.');
      if (container) container.innerHTML = emptyMarkup('leaf', 'cyan', 'Could not build your meal plan', escapeHtml(err.message || 'Please adjust your inputs and try again.'));
    } finally {
      App.setButtonLoading(btn, false);
    }
  }

  /* ── Allergy chips ──────────────────────────────────────── */
  function allergyTokens() {
    return val('dietAllergies')
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);
  }

  function syncAllergyChips() {
    const tokensLower = allergyTokens().map((t) => t.toLowerCase());
    document.querySelectorAll('.js-allergy-chip').forEach((chip) => {
      const active = tokensLower.includes(String(chip.getAttribute('data-allergy') || '').toLowerCase());
      chip.classList.toggle('is-active', active);
      chip.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  }

  function toggleAllergyChip(chip) {
    const input = el('dietAllergies');
    if (!input) return;
    const value = chip.getAttribute('data-allergy') || '';
    let tokens = allergyTokens();
    const exists = tokens.some((t) => t.toLowerCase() === value.toLowerCase());
    if (exists) tokens = tokens.filter((t) => t.toLowerCase() !== value.toLowerCase());
    else tokens.push(value);
    input.value = tokens.join(', ');
    syncAllergyChips();
  }

  /* ── C. BMI & PROGRESS ──────────────────────────────────── */
  function bmiEmptyMarkup() {
    return emptyMarkup(
      'activity',
      'magenta',
      'Know your number',
      'Enter your height and weight to see your BMI, category, healthy weight range and practical next steps.'
    );
  }

  function progressEmptyMarkup() {
    return `
      <div class="result-empty compact">
        <span class="result-empty-icon lime">${icon('chart')}</span>
        <h3>Your trend line starts here</h3>
        <p>Log weight entries to see a trend chart and personalised suggestions.</p>
      </div>
    `;
  }

  function renderBmi(result) {
    const container = el('bmiResult');
    if (!container) return;
    const bmiValue = Number(result.bmi);
    const marker = Math.min(98, Math.max(2, ((bmiValue - 12) / (40 - 12)) * 100));
    const color = result.category_color || 'var(--lime)';
    const range = result.healthy_weight_range || {};
    const isLose = result.direction === 'lose';
    const isGain = result.direction === 'gain';
    const toRangeLabel = isLose
      ? `Lose ${escapeHtml(result.weight_to_healthy_range_kg)} kg`
      : isGain
        ? `Gain ${escapeHtml(result.weight_to_healthy_range_kg)} kg`
        : 'You are in range';
    const toRangeSub = isLose
      ? `to reach ${escapeHtml(range.max_kg)} kg`
      : isGain
        ? `to reach ${escapeHtml(range.min_kg)} kg`
        : 'Keep your healthy habits going';

    container.innerHTML = `
      <div class="result-head">
        <div class="result-head-main">
          <p class="eyebrow" style="margin-bottom: 4px;">Body check</p>
          <h3 class="result-title">BMI &amp; HEALTH SNAPSHOT</h3>
        </div>
        <div class="result-actions">
          <span class="source-badge local">${icon('activity')} Instant Check</span>
        </div>
      </div>

      <div class="bmi-hero">
        <div class="bmi-score-box">
          <span class="bmi-score-label">Your BMI</span>
          <div class="bmi-score" style="color: ${escapeHtml(color)};">${escapeHtml(result.bmi)}</div>
          <span class="bmi-cat" style="color: ${escapeHtml(color)};"><span class="badge-dot"></span>${escapeHtml(result.category)}</span>
        </div>
        <div class="bmi-hero-info">
          <div class="bmi-gauge">
            <div class="bmi-gauge-track">
              <span class="bmi-gauge-marker" style="left: ${marker.toFixed(1)}%;"></span>
            </div>
            <div class="bmi-gauge-labels">
              <span>Under 18.5</span><span>Healthy 18.5–24.9</span><span>Over 25–29.9</span><span>Obese 30+</span>
            </div>
          </div>
          <div class="info-tiles">
            <div class="info-tile">
              <span>Healthy weight range</span>
              <b>${escapeHtml(range.min_kg)}–${escapeHtml(range.max_kg)} kg</b>
              <small>for ${escapeHtml(result.height_cm)} cm height</small>
            </div>
            <div class="info-tile">
              <span>To healthy range</span>
              <b>${toRangeLabel}</b>
              <small>${toRangeSub}</small>
            </div>
            <div class="info-tile">
              <span>Your measurements</span>
              <b>${escapeHtml(result.height_cm)} cm · ${escapeHtml(result.weight_kg)} kg</b>
              <small>BMI = weight ÷ height²</small>
            </div>
          </div>
        </div>
      </div>

      ${result.indian_bmi_note ? `<div class="note-strip warn">${icon('info')}<span>${escapeHtml(result.indian_bmi_note)}</span></div>` : ''}

      <div class="info-box">
        <h4>${icon('target')} Practical next steps for you</h4>
        <ul class="advice-list" style="margin-top: 8px;">
          ${(result.advice || []).map((item) => `<li>${icon('check')}<span>${escapeHtml(item)}</span></li>`).join('')}
        </ul>
      </div>
    `;
  }

  function formatShortDay(dateStr) {
    const d = new Date(`${dateStr}T00:00:00Z`);
    if (Number.isNaN(d.getTime())) return dateStr;
    return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  }

  function buildChartSvg(entries) {
    const W = 620;
    const H = 230;
    const padL = 48;
    const padR = 26;
    const padT = 28;
    const padB = 36;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    const weights = entries.map((e) => Number(e.weight_kg));
    let min = Math.min(...weights);
    let max = Math.max(...weights);
    if (max - min < 1) {
      const mid = (max + min) / 2;
      min = mid - 1.5;
      max = mid + 1.5;
    } else {
      min -= 0.6;
      max += 0.6;
    }
    const range = max - min;
    const y = (w) => padT + ((max - w) / range) * plotH;
    const x = (i) => (entries.length === 1 ? padL + plotW / 2 : padL + (i / (entries.length - 1)) * plotW);

    const points = entries.map((e, i) => ({ x: x(i), y: y(Number(e.weight_kg)), ...e }));
    const linePath = points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
    const areaPath = `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${(H - padB).toFixed(1)} L ${points[0].x.toFixed(1)} ${(H - padB).toFixed(1)} Z`;

    const gridLines = [];
    const ticks = 4;
    for (let i = 0; i <= ticks; i += 1) {
      const value = min + (range * i) / ticks;
      const gy = y(value);
      gridLines.push(
        `<line class="chart-grid-line" x1="${padL}" y1="${gy.toFixed(1)}" x2="${W - padR}" y2="${gy.toFixed(1)}"></line>` +
          `<text class="chart-axis-text" x="${padL - 8}" y="${(gy + 4).toFixed(1)}" text-anchor="end">${value.toFixed(1)}</text>`
      );
    }

    const labelIndexes = new Set();
    if (entries.length <= 4) entries.forEach((_, i) => labelIndexes.add(i));
    else {
      labelIndexes.add(0);
      labelIndexes.add(Math.floor((entries.length - 1) / 2));
      labelIndexes.add(entries.length - 1);
    }
    const xLabels = Array.from(labelIndexes)
      .sort((a, b) => a - b)
      .map((i) => `<text class="chart-axis-text" x="${points[i].x.toFixed(1)}" y="${H - 12}" text-anchor="middle">${escapeHtml(formatShortDay(points[i].date))}</text>`)
      .join('');

    const dotLabels = points
      .map((p, i) => {
        const showLabel = entries.length <= 7 || i === points.length - 1 || i === 0;
        if (!showLabel) return '';
        return `<circle class="chart-dot" cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="4.5"></circle>` +
          `<text class="chart-dot-label" x="${p.x.toFixed(1)}" y="${(p.y - 11).toFixed(1)}" text-anchor="middle">${Number(p.weight_kg).toFixed(1)}</text>`;
      })
      .join('');

    return `
      <div class="chart-wrap">
        <svg class="chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Weight trend chart across ${entries.length} logged entries">
          <defs>
            <linearGradient id="trendStroke" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stop-color="#c6f21d"></stop>
              <stop offset="100%" stop-color="#00d4ff"></stop>
            </linearGradient>
            <linearGradient id="trendFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="rgba(198, 242, 29, 0.32)"></stop>
              <stop offset="100%" stop-color="rgba(198, 242, 29, 0)"></stop>
            </linearGradient>
          </defs>
          ${gridLines.join('')}
          <path class="chart-area" d="${areaPath}"></path>
          <path class="chart-line" d="${linePath}"></path>
          ${dotLabels}
          ${xLabels}
        </svg>
      </div>
    `;
  }

  function logListMarkup() {
    const entries = state.progress.slice().reverse();
    if (!entries.length) return '';
    return `
      <div class="log-list log-scroll">
        ${entries
          .map(
            (entry) => `
              <div class="log-entry">
                <span>${escapeHtml(App.formatDate(entry.date))}</span>
                <span style="display: inline-flex; align-items: center; gap: 6px;">
                  <b style="margin-left: 0;">${Number(entry.weight_kg).toFixed(1)} kg</b>
                  <button type="button" class="log-delete" data-log-remove="${escapeHtml(entry.date)}" aria-label="Remove entry from ${escapeHtml(App.formatDate(entry.date))}">${icon('trash')}</button>
                </span>
              </div>
            `
          )
          .join('')}
      </div>
    `;
  }

  function renderProgress(result) {
    const container = el('progressChart');
    if (!container) return;
    loadUserData();
    const trend = result && result.trend ? result.trend : null;
    const entries = state.progress;

    if (!entries.length) {
      container.innerHTML = progressEmptyMarkup();
      return;
    }

    const change = trend ? Number(trend.change_kg) || 0 : 0;
    const weekly = trend ? Number(trend.weekly_change_kg) || 0 : 0;
    const changeSign = change > 0 ? '+' : '';
    const weeklySign = weekly > 0 ? '+' : '';
    const directionLabel = { losing: 'Trending down', gaining: 'Trending up', stable: 'Stable', none: 'Not enough data' }[trend && trend.direction] || '—';

    container.innerHTML = `
      <div class="chart-head">
        <div>
          <h3 class="card-title">${icon('trend')} Weight trend</h3>
          <p class="card-sub">${entries.length} entr${entries.length === 1 ? 'y' : 'ies'} logged · ${escapeHtml(directionLabel)}</p>
        </div>
        ${trend && trend.entries > 1 ? `<span class="meta-chip cyan">${icon('activity')} Weekly pace <b>${weeklySign}${weekly.toFixed(2)} kg</b></span>` : ''}
      </div>
      ${buildChartSvg(entries)}
      <div class="trend-stats">
        <span class="trend-pill">Change <b>${changeSign}${change.toFixed(1)} kg</b></span>
        <span class="trend-pill">Latest <b>${Number(entries[entries.length - 1].weight_kg).toFixed(1)} kg</b></span>
        <span class="trend-pill">First <b>${Number(entries[0].weight_kg).toFixed(1)} kg</b></span>
      </div>
      ${trend && trend.suggestion ? `<div class="note-strip" style="margin-top: 10px;">${icon('sparkles')}<span>${escapeHtml(trend.suggestion)}</span></div>` : ''}
      <div style="margin-top: 12px;">
        <span class="session-label" style="display: block; margin-bottom: 6px;">Your log</span>
        ${logListMarkup()}
      </div>
    `;
  }

  function renderProgressNeedsHeight() {
    const container = el('progressChart');
    if (!container) return;
    container.innerHTML = `
      <div class="result-empty compact">
        <span class="result-empty-icon lime">${icon('activity')}</span>
        <h3>Add your height to unlock the trend</h3>
        <p>You have ${state.progress.length} saved weight entr${state.progress.length === 1 ? 'y' : 'ies'}. Run a BMI check above to calculate your trend insights.</p>
      </div>
      ${logListMarkup()}
    `;
  }

  async function refreshProgress() {
    const container = el('progressChart');
    if (!container) return;
    loadUserData();
    const entries = state.progress;
    if (!entries.length) {
      container.innerHTML = progressEmptyMarkup();
      return;
    }
    const height = state.lastHeight || Number(val('bmiHeight')) || null;
    if (!height) {
      renderProgressNeedsHeight();
      return;
    }
    const latest = entries[entries.length - 1];
    try {
      const result = await window.API.bmiCheck({ height_cm: height, weight_kg: latest.weight_kg, history: entries });
      renderProgress(result);
    } catch (err) {
      container.innerHTML = `
        <div class="result-empty compact">
          <span class="result-empty-icon magenta">${icon('alert')}</span>
          <h3>Could not load your trend</h3>
          <p>${escapeHtml(err.message || 'Please try again.')}</p>
        </div>
        ${logListMarkup()}
      `;
    }
  }

  async function handleBmiSubmit(event) {
    event.preventDefault();
    showFormError('bmiError', '');
    const btn = el('bmiSubmitBtn');
    const height = Number(val('bmiHeight'));
    const weight = Number(val('bmiWeight'));
    if (!Number.isFinite(height) || height < 80 || height > 250) {
      showFormError('bmiError', 'Height must be between 80 and 250 cm.');
      return;
    }
    if (!Number.isFinite(weight) || weight < 20 || weight > 350) {
      showFormError('bmiError', 'Weight must be between 20 and 350 kg.');
      return;
    }
    loadUserData();
    App.setButtonLoading(btn, true);
    try {
      const result = await window.API.bmiCheck({ height_cm: height, weight_kg: weight, history: state.progress });
      state.bmiResult = result;
      state.lastHeight = height;
      saveStored('height', height);
      renderBmi(result);
      await refreshProgress();
    } catch (err) {
      showFormError('bmiError', err.message || 'Could not calculate your BMI.');
    } finally {
      App.setButtonLoading(btn, false);
    }
  }

  async function handleProgressSubmit(event) {
    event.preventDefault();
    showFormError('progressError', '');
    const btn = el('progressSubmitBtn');
    const date = val('progressDate');
    const weight = Number(val('progressWeight'));
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      showFormError('progressError', 'Choose a valid date.');
      return;
    }
    if (!Number.isFinite(weight) || weight < 20 || weight > 350) {
      showFormError('progressError', 'Weight must be between 20 and 350 kg.');
      return;
    }
    const height = Number(val('bmiHeight')) || state.lastHeight;
    if (!height || height < 80 || height > 250) {
      showFormError('progressError', 'Enter your height in the BMI checker above first, then log your weight.');
      return;
    }
    loadUserData();
    const rounded = Math.round(weight * 10) / 10;
    const existing = state.progress.findIndex((e) => e.date === date);
    if (existing >= 0) state.progress[existing] = { date, weight_kg: rounded };
    else state.progress.push({ date, weight_kg: rounded });
    saveProgress();

    state.lastHeight = height;
    saveStored('height', height);

    App.setButtonLoading(btn, true);
    try {
      const result = await window.API.bmiCheck({ height_cm: height, weight_kg: rounded, history: state.progress });
      state.bmiResult = result;
      renderBmi(result);
      renderProgress(result);
      const weightInput = el('progressWeight');
      if (weightInput) weightInput.value = '';
      App.toast(existing >= 0 ? 'Weight entry updated.' : 'Weight logged. Keep going!', 'success', 3200);
    } catch (err) {
      showFormError('progressError', err.message || 'Could not save your weight.');
    } finally {
      App.setButtonLoading(btn, false);
    }
  }

  async function removeLogEntry(date) {
    loadUserData();
    state.progress = state.progress.filter((e) => e.date !== date);
    saveProgress();
    App.toast('Weight entry removed.', 'success', 2600);
    await refreshProgress();
  }

  /* ── User change / reset ────────────────────────────────── */
  function resetResults() {
    ['workoutResult', 'dietResult', 'bmiResult', 'progressChart'].forEach((id) => {
      const node = el(id);
      if (node && state.initialMarkup[id] !== undefined) node.innerHTML = state.initialMarkup[id];
    });
    ['workoutError', 'dietError', 'bmiError', 'progressError'].forEach((id) => showFormError(id, ''));
    state.workoutPlan = null;
    state.dietPlan = null;
    state.bmiResult = null;
  }

  function onUserChanged() {
    if (!state.initialised) return;
    resetResults();
    loadUserData();
    const heightInput = el('bmiHeight');
    if (heightInput && state.lastHeight) heightInput.value = state.lastHeight;
    const dateInput = el('progressDate');
    if (dateInput) dateInput.value = App.todayISO();
    refreshProgress();
  }

  /* ── Init ───────────────────────────────────────────────── */
  function init() {
    if (state.initialised) return;
    state.initialised = true;

    ['workoutResult', 'dietResult', 'bmiResult', 'progressChart'].forEach((id) => {
      const node = el(id);
      if (node) state.initialMarkup[id] = node.innerHTML;
    });

    document.querySelectorAll('.ai-tab').forEach((tab) => {
      tab.addEventListener('click', () => switchTool(tab.getAttribute('data-ai-tool')));
    });

    const daysInput = el('workoutDays');
    const daysOutput = el('workoutDaysOut');
    const updateDays = () => {
      if (!daysInput) return;
      const value = Number(daysInput.value) || 4;
      if (daysOutput) daysOutput.textContent = `${value} day${value === 1 ? '' : 's'}`;
      const pct = Math.min(100, Math.max(0, ((value - 2) / 4) * 100));
      daysInput.style.setProperty('--fill', `${pct}%`);
    };
    if (daysInput) {
      daysInput.addEventListener('input', updateDays);
      updateDays();
    }

    const workoutForm = el('workoutForm');
    if (workoutForm) workoutForm.addEventListener('submit', handleWorkoutSubmit);
    const dietForm = el('dietForm');
    if (dietForm) dietForm.addEventListener('submit', handleDietSubmit);
    const bmiForm = el('bmiForm');
    if (bmiForm) bmiForm.addEventListener('submit', handleBmiSubmit);
    const progressForm = el('progressForm');
    if (progressForm) progressForm.addEventListener('submit', handleProgressSubmit);

    const allergyInput = el('dietAllergies');
    if (allergyInput) allergyInput.addEventListener('input', syncAllergyChips);
    document.querySelectorAll('.js-allergy-chip').forEach((chip) => {
      chip.addEventListener('click', () => toggleAllergyChip(chip));
      chip.setAttribute('aria-pressed', 'false');
    });

    const dateInput = el('progressDate');
    if (dateInput && !dateInput.value) dateInput.value = App.todayISO();

    document.addEventListener('click', (event) => {
      const downloadBtn = event.target.closest('[data-ai-download]');
      if (downloadBtn) {
        const kind = downloadBtn.getAttribute('data-ai-download');
        if (kind === 'workout' && state.workoutPlan) {
          App.download('365-fitness-workout-plan.txt', buildWorkoutText(state.workoutPlan));
          App.toast('Workout plan downloaded.', 'success', 2600);
        } else if (kind === 'diet' && state.dietPlan) {
          App.download('365-fitness-diet-plan.txt', buildDietText(state.dietPlan));
          App.toast('Diet plan downloaded.', 'success', 2600);
        } else {
          App.toast('Generate a plan first, then download it.', 'info', 2800);
        }
        return;
      }
      const removeBtn = event.target.closest('[data-log-remove]');
      if (removeBtn) {
        removeLogEntry(removeBtn.getAttribute('data-log-remove'));
      }
    });
  }

  window.AI = {
    init,
    switchTool,
    onUserChanged,
    refreshProgress,
    resetResults
  };
})();
