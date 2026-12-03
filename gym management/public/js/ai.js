(function () {
  function esc(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c])); }

  function download(filename, content, type = 'text/plain') {
    const blob = new Blob([content], { type });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  function card(title, body, raw) {
    const id = 'dl_' + Math.random().toString(36).slice(2, 9);
    setTimeout(() => {
      const btn = document.getElementById(id);
      if (btn) btn.addEventListener('click', () => download(title.toLowerCase().replace(/[^a-z0-9]+/g,'-') + '.txt', typeof raw === 'string' ? raw : JSON.stringify(raw, null, 2)));
    }, 0);
    return `<div class="ai-result glass"><div class="ai-result-head"><h4>${esc(title)}</h4><button class="btn btn-ghost btn-sm" id="${id}">Download</button></div><div class="ai-result-body">${body}</div></div>`;
  }

  function renderWorkout(plan) {
    const days = (plan.days || []).map(d => `
      <div class="ai-day">
        <div class="ai-day-head"><strong>${esc(d.day)}</strong> <span>${esc(d.focus)}</span> <span class="muted">${esc(d.duration || '')}</span></div>
        <div class="ai-exercises">${(d.exercises||[]).map(ex => `<div class="ai-ex"><span>${esc(ex.name)}</span><span>${esc(ex.sets)} × ${esc(ex.reps)}</span><span class="muted">Rest ${esc(ex.rest)}</span></div>`).join('')}</div>
      </div>`).join('');
    const notes = (plan.notes||[]).map(n => `<li>${esc(n)}</li>`).join('');
    return card(plan.planName || 'AI Workout Plan', `<p class="muted">${esc(plan.summary || '')}</p>${days}<ul class="ai-notes">${notes}</ul>`, plan);
  }

  function renderDiet(plan) {
    const macros = plan.macros || {};
    const mealBlock = (name, m) => `
      <div class="ai-day"><div class="ai-day-head"><strong>${esc(name)}</strong><span>${esc(m.calories)} kcal</span></div>
      <div class="muted">Protein ${esc(m.macros?.protein||'')} · Carbs ${esc(m.macros?.carbs||'')} · Fats ${esc(m.macros?.fats||'')}</div>
      <ul class="ai-notes">${(m.items||[]).map(i=>`<li>${esc(i)}</li>`).join('')}</ul></div>`;
    const meals = plan.meals || {};
    const body = `
      <p class="muted">${esc(plan.summary || '')}</p>
      <div class="ai-macros"><div><strong>${esc(macros.calories)}</strong><span>Calories</span></div><div><strong>${esc(macros.protein)}</strong><span>Protein</span></div><div><strong>${esc(macros.carbs)}</strong><span>Carbs</span></div><div><strong>${esc(macros.fats)}</strong><span>Fats</span></div></div>
      ${mealBlock('Breakfast', meals.breakfast||{})}
      ${mealBlock('Lunch', meals.lunch||{})}
      ${mealBlock('Dinner', meals.dinner||{})}
      ${mealBlock('Snacks', meals.snacks||{})}
      <ul class="ai-notes">${(plan.notes||[]).map(n=>`<li>${esc(n)}</li>`).join('')}</ul>`;
    return card(plan.planName || 'AI Diet Plan', body, plan);
  }

  function renderBmi(result) {
    const p = result.progress || {};
    const entries = (p.entries||[]).slice(-8);
    const maxW = Math.max(...entries.map(e=>e.weight), 1);
    const minW = Math.min(...entries.map(e=>e.weight), 0);
    const range = Math.max(maxW - minW, 1);
    const chart = entries.length ? `<div class="ai-chart">${entries.map(e => `<div class="ai-bar-wrap"><div class="ai-bar" style="height:${30 + ((e.weight-minW)/range)*70}%"></div><span>${esc(e.weight)}</span></div>`).join('')}</div>` : '<p class="muted">No progress entries yet.</p>';
    const body = `
      <div class="ai-macros"><div><strong>${esc(result.bmi)}</strong><span>BMI</span></div><div><strong>${esc(result.category)}</strong><span>Category</span></div><div><strong>${esc(result.idealWeightRange?.min)}-${esc(result.idealWeightRange?.max)} kg</strong><span>Ideal Range</span></div></div>
      <p>${esc(result.advice)}</p>
      <div class="ai-day"><div class="ai-day-head"><strong>Progress Trend</strong><span>${esc(p.trend || 'insufficient_data')}</span></div>
        <p class="muted">${esc(p.suggestion || p.message || '')}</p>${chart}</div>`;
    return card('AI BMI & Progress Report', body, result);
  }

  function mount(containerId) {
    const el = document.getElementById(containerId);
    if (!el) return;
    el.innerHTML = `
      <div class="ai-grid">
        <div class="ai-tool">
          <h4>AI Workout Planner</h4>
          <form id="${containerId}-workout" class="ai-form">
            <label>Goal<select name="goal" class="input"><option>Fat Loss</option><option>Muscle Gain</option><option>Strength</option><option>General Fitness</option></select></label>
            <label>Experience<select name="experienceLevel" class="input"><option>Beginner</option><option>Intermediate</option><option>Advanced</option></select></label>
            <label>Days/Week<input name="daysPerWeek" type="number" min="2" max="6" value="4" class="input"></label>
            <label>Equipment<select name="equipment" class="input"><option>Gym</option><option>Home / Bodyweight</option><option>Dumbbells</option></select></label>
            <label>Injuries/Limitations<input name="injuries" class="input" placeholder="none / knee pain etc."></label>
            <button class="btn btn-primary btn-sm" type="submit">Generate Plan</button>
          </form>
          <div id="${containerId}-workout-out" class="ai-out"></div>
        </div>

        <div class="ai-tool">
          <h4>AI Diet Planner</h4>
          <form id="${containerId}-diet" class="ai-form">
            <label>Goal<select name="goal" class="input"><option>Fat Loss</option><option>Muscle Gain</option><option>Maintenance</option></select></label>
            <label>Diet Preference<select name="dietaryPreference" class="input"><option value="veg">Veg</option><option value="non-veg">Non-Veg</option><option value="vegan">Vegan</option><option value="keto">Keto</option></select></label>
            <label>Calorie Target<input name="calorieTarget" type="number" min="1200" max="4000" value="2200" class="input"></label>
            <label>Allergies<input name="allergies" class="input" placeholder="none / dairy, nuts"></label>
            <button class="btn btn-primary btn-sm" type="submit">Generate Diet</button>
          </form>
          <div id="${containerId}-diet-out" class="ai-out"></div>
        </div>

        <div class="ai-tool">
          <h4>AI BMI & Progress Checker</h4>
          <form id="${containerId}-bmi" class="ai-form">
            <label>Height (cm)<input name="heightCm" type="number" min="50" max="250" required class="input" placeholder="170"></label>
            <label>Weight (kg)<input name="weightKg" type="number" min="20" max="300" step="0.1" required class="input" placeholder="70"></label>
            <button class="btn btn-primary btn-sm" type="submit">Check BMI</button>
          </form>
          <form id="${containerId}-progress" class="ai-form" style="margin-top:.75rem;">
            <label>Log Progress Date<input name="date" type="date" class="input" value="${new Date().toISOString().slice(0,10)}"></label>
            <label>Log Weight (kg)<input name="weight" type="number" min="20" max="300" step="0.1" class="input" placeholder="69.5"></label>
            <button class="btn btn-ghost btn-sm" type="submit">Add Progress Entry</button>
          </form>
          <div id="${containerId}-bmi-out" class="ai-out"></div>
        </div>
      </div>`;

    const bind = (formId, fn) => { const f = document.getElementById(formId); if (f) f.addEventListener('submit', fn); };

    bind(`${containerId}-workout`, async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const out = document.getElementById(`${containerId}-workout-out`);
      out.innerHTML = '<p class="muted">Generating workout plan...</p>';
      try {
        const data = await API.post('/api/ai/workout-plan', Object.fromEntries(fd.entries()));
        out.innerHTML = renderWorkout(data.plan);
      } catch (err) { out.innerHTML = `<p class="msg error">${esc(err.message)}</p>`; }
    });

    bind(`${containerId}-diet`, async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const out = document.getElementById(`${containerId}-diet-out`);
      out.innerHTML = '<p class="muted">Generating diet plan...</p>';
      try {
        const data = await API.post('/api/ai/diet-plan', Object.fromEntries(fd.entries()));
        out.innerHTML = renderDiet(data.plan);
      } catch (err) { out.innerHTML = `<p class="msg error">${esc(err.message)}</p>`; }
    });

    const progressKey = () => `365fitness_progress_${(API.getUser()||{}).id || 'guest'}`;
    const getProgress = () => { try { return JSON.parse(localStorage.getItem(progressKey()) || '[]'); } catch { return []; } };
    const setProgress = (arr) => localStorage.setItem(progressKey(), JSON.stringify(arr));

    bind(`${containerId}-progress`, (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const date = fd.get('date');
      const weight = Number(fd.get('weight'));
      if (!date || !weight) return;
      const arr = getProgress().filter(x => x.date !== date);
      arr.push({ date, weight });
      arr.sort((a,b) => a.date.localeCompare(b.date));
      setProgress(arr);
      window.UI.toast('Progress entry saved');
      e.target.reset();
      e.target.elements.date.value = new Date().toISOString().slice(0,10);
    });

    bind(`${containerId}-bmi`, async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const out = document.getElementById(`${containerId}-bmi-out`);
      out.innerHTML = '<p class="muted">Calculating BMI...</p>';
      try {
        const data = await API.post('/api/ai/bmi-check', {
          heightCm: Number(fd.get('heightCm')),
          weightKg: Number(fd.get('weightKg')),
          progressEntries: getProgress()
        });
        out.innerHTML = renderBmi(data.result);
      } catch (err) { out.innerHTML = `<p class="msg error">${esc(err.message)}</p>`; }
    });
  }

  window.AITools = { mount };
})();
