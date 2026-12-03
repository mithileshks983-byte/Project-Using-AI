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

    let messages = loadMessages();
    let busy = false;

    const suggestions = [
      'What are your membership plans?',
      'When does my plan expire?',
      'How do I renew?',
      'Suggest a beginner workout'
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
        addBubble('assistant', 'Hi! I am the 365 FITNESS assistant. Ask me about memberships and pricing, plan expiry and renewals, opening hours, trainers, workouts, diet, or BMI tracking.');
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
