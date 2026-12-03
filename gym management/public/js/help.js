(function () {
  const STORAGE_KEY = '365fitness_help_chat';
  const MAX_STORED = 30;

  function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function loadMessages() {
    try {
      const arr = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
      return Array.isArray(arr) ? arr.filter(m => m && (m.role === 'user' || m.role === 'assistant') && m.content).slice(-MAX_STORED) : [];
    } catch { return []; }
  }

  function saveMessages(messages) {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(messages.slice(-MAX_STORED))); } catch { /* ignore quota */ }
  }

  // Render simple, safe markdown: bold, inline code, links, and line breaks.
  function format(text) {
    let html = esc(text);
    html = html.replace(/`([^`\n]+)`/g, '<code>$1</code>');
    html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    html = html.replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener noreferrer">$1</a>');
    html = html.replace(/\n/g, '<br>');
    return html;
  }

  function renderWorkout(plan) {
    const days = (plan.days || []).map(d => `
      <div class="help-plan-day">
        <div class="help-plan-head"><strong>${esc(d.day)}</strong><span>${esc(d.focus)}</span><em>${esc(d.duration || '')}</em></div>
        ${(d.exercises || []).map(ex => `
          <div class="help-plan-ex">
            <span>${esc(ex.name)}</span>
            <span>${esc(ex.sets)} &times; ${esc(ex.reps)}</span>
            <span class="muted">Rest ${esc(ex.rest)}</span>
          </div>`).join('')}
      </div>`).join('');

    return `
      <div class="help-tool-title">${esc(plan.planName || 'AI Workout Plan')}</div>
      <p class="help-tool-summary">${esc(plan.summary || '')}</p>
      <div class="help-plan-days">${days}</div>
      <ul class="help-plan-notes">${(plan.notes || []).map(n => `<li>${esc(n)}</li>`).join('')}</ul>
      <button type="button" class="btn btn-ghost btn-sm help-tool-again" data-tool="workout">Generate another plan</button>`;
  }

  function renderDiet(plan) {
    const macros = plan.macros || {};
    const meal = (name, m) => `
      <div class="help-plan-day">
        <div class="help-plan-head"><strong>${esc(name)}</strong><span>${esc(m.calories)} kcal</span></div>
        <ul class="help-plan-notes help-meal-items">${(m.items || []).map(i => `<li>${esc(i)}</li>`).join('')}</ul>
      </div>`;
    const meals = plan.meals || {};

    return `
      <div class="help-tool-title">${esc(plan.planName || 'AI Diet Plan')}</div>
      <p class="help-tool-summary">${esc(plan.summary || '')}</p>
      <div class="help-macros">
        <span><strong>${esc(macros.calories)}</strong> kcal</span>
        <span><strong>${esc(macros.protein)}</strong> protein</span>
        <span><strong>${esc(macros.carbs)}</strong> carbs</span>
        <span><strong>${esc(macros.fats)}</strong> fats</span>
      </div>
      ${meal('Breakfast', meals.breakfast || {})}
      ${meal('Lunch', meals.lunch || {})}
      ${meal('Dinner', meals.dinner || {})}
      ${meal('Snacks', meals.snacks || {})}
      <ul class="help-plan-notes">${(plan.notes || []).map(n => `<li>${esc(n)}</li>`).join('')}</ul>
      <button type="button" class="btn btn-ghost btn-sm help-tool-again" data-tool="diet">Generate another plan</button>`;
  }

  function renderBmi(result) {
    const p = result.progress || {};
    return `
      <div class="help-tool-title">Your BMI Result</div>
      <div class="help-macros">
        <span><strong>${esc(result.bmi)}</strong> BMI</span>
        <span><strong>${esc(result.category)}</strong> category</span>
        <span><strong>${esc(result.idealWeightRange?.min)}-${esc(result.idealWeightRange?.max)} kg</strong> ideal range</span>
      </div>
      <p class="help-tool-summary">${esc(result.advice || '')}</p>
      ${p.trend ? `<p class="muted">Progress trend: ${esc(p.trend)}${p.suggestion ? ' &middot; ' + esc(p.suggestion) : ''}</p>` : ''}
      <button type="button" class="btn btn-ghost btn-sm help-tool-again" data-tool="bmi">Check again</button>`;
  }

  const toolRenderers = { workout: renderWorkout, diet: renderDiet, bmi: renderBmi };

  const toolForms = {
    workout: `
      <div class="help-tool-title">AI Workout Planner</div>
      <p class="help-tool-summary">Tell me your goal and I will build a day-wise plan.</p>
      <form class="help-tool-form" data-tool="workout">
        <label>Goal
          <select name="goal">
            <option>Fat Loss</option><option>Muscle Gain</option><option>Strength</option><option>General Fitness</option>
          </select>
        </label>
        <label>Experience
          <select name="experienceLevel">
            <option>Beginner</option><option>Intermediate</option><option>Advanced</option>
          </select>
        </label>
        <label>Days per week<input name="daysPerWeek" type="number" min="2" max="6" value="4"></label>
        <label>Equipment
          <select name="equipment"><option>Gym</option><option>Home / Bodyweight</option><option>Dumbbells</option></select>
        </label>
        <label class="help-tool-wide">Injuries / limitations<input name="injuries" placeholder="none / knee pain etc."></label>
        <div class="help-tool-actions help-tool-wide">
          <button class="btn btn-primary btn-sm" type="submit">Generate plan</button>
          <button class="btn btn-ghost btn-sm" type="button" data-close-tool>Cancel</button>
        </div>
      </form>`,
    diet: `
      <div class="help-tool-title">AI Diet Planner</div>
      <p class="help-tool-summary">I will build meals around your calories and preferences.</p>
      <form class="help-tool-form" data-tool="diet">
        <label>Goal
          <select name="goal"><option>Fat Loss</option><option>Muscle Gain</option><option>Maintenance</option></select>
        </label>
        <label>Diet preference
          <select name="dietaryPreference"><option value="veg">Veg</option><option value="non-veg">Non-Veg</option><option value="vegan">Vegan</option><option value="keto">Keto</option></select>
        </label>
        <label>Calorie target<input name="calorieTarget" type="number" min="1200" max="4000" value="2200"></label>
        <label>Allergies<input name="allergies" placeholder="none / dairy, nuts"></label>
        <div class="help-tool-actions help-tool-wide">
          <button class="btn btn-primary btn-sm" type="submit">Generate diet</button>
          <button class="btn btn-ghost btn-sm" type="button" data-close-tool>Cancel</button>
        </div>
      </form>`,
    bmi: `
      <div class="help-tool-title">AI BMI Checker</div>
      <p class="help-tool-summary">Enter your height and weight for a BMI reading and guidance.</p>
      <form class="help-tool-form" data-tool="bmi">
        <label>Height (cm)<input name="heightCm" type="number" min="50" max="250" required placeholder="170"></label>
        <label>Weight (kg)<input name="weightKg" type="number" min="20" max="300" step="0.1" required placeholder="70"></label>
        <div class="help-tool-actions help-tool-wide">
          <button class="btn btn-primary btn-sm" type="submit">Check BMI</button>
          <button class="btn btn-ghost btn-sm" type="button" data-close-tool>Cancel</button>
        </div>
      </form>`
  };

  function init() {
    if (document.getElementById('helpWidget')) return;

    const widget = document.createElement('div');
    widget.id = 'helpWidget';
    widget.className = 'help-widget';
    widget.innerHTML = `
      <button id="helpToggle" class="help-toggle" type="button" aria-label="Open AI help chat" aria-expanded="false">
        <span class="help-toggle-icon">AI</span>
        <span class="help-toggle-label">Ask 365 AI</span>
      </button>
      <section id="helpPanel" class="help-panel" aria-hidden="true" aria-label="365 FITNESS AI assistant">
        <header class="help-head">
          <div class="help-head-text">
            <strong>365 FITNESS <span class="accent">AI</span></strong>
            <span class="help-status" id="helpStatus">Online &middot; ask me anything</span>
          </div>
          <button id="helpClose" class="icon-btn" type="button" aria-label="Close chat">&times;</button>
        </header>
        <div id="helpTools" class="help-tools">
          <button type="button" class="help-tool-btn" data-tool="workout">Workout plan</button>
          <button type="button" class="help-tool-btn" data-tool="diet">Diet plan</button>
          <button type="button" class="help-tool-btn" data-tool="bmi">BMI check</button>
        </div>
        <div id="helpBody" class="help-body" role="log" aria-live="polite"></div>
        <div id="helpSuggest" class="help-suggest"></div>
        <form id="helpForm" class="help-form">
          <textarea id="helpInput" rows="1" maxlength="1500" placeholder="Ask about plans, expiry, diet, workouts..." required></textarea>
          <button id="helpSend" class="btn btn-primary btn-sm" type="submit">Send</button>
        </form>
        <div class="help-foot">Answers are general guidance, not medical advice. Powered by Gemini / ChatGPT when configured.</div>
      </section>`;
    document.body.appendChild(widget);

    const toggle = document.getElementById('helpToggle');
    const panel = document.getElementById('helpPanel');
    const close = document.getElementById('helpClose');
    const body = document.getElementById('helpBody');
    const form = document.getElementById('helpForm');
    const input = document.getElementById('helpInput');
    const sendBtn = document.getElementById('helpSend');
    const suggest = document.getElementById('helpSuggest');
    const status = document.getElementById('helpStatus');
    const tools = document.getElementById('helpTools');

    let messages = loadMessages();
    let busy = false;

    const suggestions = [
      'What are your membership plans?',
      'When does my plan expire?',
      'How do I renew?',
      'Where is the gym located?'
    ];

    function renderSuggestions() {
      suggest.innerHTML = suggestions
        .map(s => `<button type="button" class="help-chip">${esc(s)}</button>`)
        .join('');
      suggest.querySelectorAll('.help-chip').forEach(btn => {
        btn.addEventListener('click', () => {
          input.value = btn.textContent;
          form.requestSubmit();
        });
      });
    }

    function scrollToBottom() {
      body.scrollTop = body.scrollHeight;
    }

    function addBubble(role, text) {
      const el = document.createElement('div');
      el.className = `help-msg ${role}`;
      el.innerHTML = `<div class="help-bubble">${format(text)}</div>`;
      body.appendChild(el);
      scrollToBottom();
      return el;
    }

    function renderAll() {
      body.innerHTML = '';
      if (!messages.length) {
        addBubble('assistant', 'Hi! I am the 365 FITNESS assistant. Ask me about memberships and pricing, plan expiry and renewals, trainers, workouts, diet, or BMI. You can also use the Workout, Diet, and BMI buttons above.');
      } else {
        messages.forEach(m => addBubble(m.role, m.content));
      }
    }

    function setOpen(open) {
      panel.classList.toggle('open', open);
      widget.classList.toggle('open', open);
      panel.setAttribute('aria-hidden', String(!open));
      toggle.setAttribute('aria-expanded', String(open));
      if (open) {
        setTimeout(() => input.focus(), 120);
        scrollToBottom();
      }
    }

    function bindToolCard(card) {
      const toolForm = card.querySelector('.help-tool-form');
      const tool = toolForm.dataset.tool;

      card.querySelectorAll('[data-close-tool]').forEach(btn => {
        btn.addEventListener('click', () => card.remove());
      });

      toolForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (busy) return;
        busy = true;
        const values = Object.fromEntries(new FormData(toolForm).entries());
        const bubble = card.querySelector('.help-tool-bubble');
        bubble.innerHTML = '<div class="help-tool-loading"><span class="help-typing"><i></i><i></i><i></i></span> Generating your plan...</div>';
        scrollToBottom();

        try {
          const endpoint = tool === 'workout' ? '/api/ai/workout-plan'
            : tool === 'diet' ? '/api/ai/diet-plan'
            : '/api/ai/bmi-check';

          let body = values;
          if (tool === 'workout') {
            body = {
              goal: values.goal,
              experienceLevel: values.experienceLevel,
              daysPerWeek: Number(values.daysPerWeek),
              equipment: values.equipment,
              injuries: values.injuries || 'none'
            };
          } else if (tool === 'diet') {
            body = {
              goal: values.goal,
              dietaryPreference: values.dietaryPreference,
              calorieTarget: Number(values.calorieTarget),
              allergies: values.allergies || 'none'
            };
          } else {
            body = {
              heightCm: Number(values.heightCm),
              weightKg: Number(values.weightKg),
              progressEntries: []
            };
          }

          const data = await API.post(endpoint, body);
          const result = tool === 'workout' ? data.plan : tool === 'diet' ? data.plan : data.result;
          bubble.innerHTML = toolRenderers[tool](result);
          const again = bubble.querySelector('.help-tool-again');
          if (again) {
            again.addEventListener('click', () => {
              card.remove();
              openTool(tool);
            });
          }
        } catch (err) {
          const msg = err && err.status === 429
            ? 'You have reached the AI limit for now. Please try again later.'
            : 'I could not generate that right now. Please try again.';
          bubble.innerHTML = `<p class="help-tool-error">${esc(msg)}</p>`;
        } finally {
          busy = false;
          scrollToBottom();
        }
      });
    }

    function openTool(tool) {
      if (!toolForms[tool]) return;
      setOpen(true);
      const card = document.createElement('div');
      card.className = 'help-msg assistant';
      card.innerHTML = `<div class="help-bubble help-tool-bubble">${toolForms[tool]}</div>`;
      body.appendChild(card);
      bindToolCard(card);
      scrollToBottom();
    }

    tools.querySelectorAll('.help-tool-btn').forEach(btn => {
      btn.addEventListener('click', () => openTool(btn.dataset.tool));
    });

    toggle.addEventListener('click', () => setOpen(!panel.classList.contains('open')));
    close.addEventListener('click', () => setOpen(false));
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && panel.classList.contains('open')) setOpen(false);
    });

    input.addEventListener('input', () => {
      input.style.height = 'auto';
      input.style.height = Math.min(input.scrollHeight, 120) + 'px';
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        form.requestSubmit();
      }
    });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (busy) return;
      const text = input.value.trim();
      if (!text) return;

      busy = true;
      sendBtn.disabled = true;
      input.value = '';
      input.style.height = 'auto';

      messages.push({ role: 'user', content: text });
      saveMessages(messages);
      addBubble('user', text);

      const typing = addBubble('assistant', '');
      typing.querySelector('.help-bubble').innerHTML = '<span class="help-typing"><i></i><i></i><i></i></span>';

      try {
        const data = await API.post('/api/ai/help', { messages: messages.slice(-12) });
        const reply = (data && data.reply) || 'Sorry, I could not answer that right now.';
        messages.push({ role: 'assistant', content: reply });
        saveMessages(messages);
        typing.querySelector('.help-bubble').innerHTML = format(reply);
        scrollToBottom();

        const source = data && data.source;
        if (source && source.startsWith('local')) {
          status.textContent = 'Local assistant \u00b7 add an AI key for live answers';
        } else if (data && data.provider) {
          status.textContent = `Connected \u00b7 ${data.provider === 'gemini' ? 'Gemini' : 'ChatGPT'}`;
        }
      } catch (err) {
        const msg = err && err.status === 429
          ? 'You have reached the AI message limit for now. Please try again later.'
          : 'I could not reach the AI service. Please try again in a moment.';
        typing.querySelector('.help-bubble').innerHTML = format(msg);
        if (err && err.status === 429) status.textContent = 'Rate limit reached';
        else status.textContent = 'Connection issue';
      } finally {
        busy = false;
        sendBtn.disabled = false;
        input.focus();
      }
    });

    renderSuggestions();
    renderAll();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
