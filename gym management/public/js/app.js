(function () {
  function qs(id) { return document.getElementById(id); }
  function esc(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
  function toast(msg, isError) { const t = qs('toast'); t.textContent = msg; t.className = 'toast show' + (isError ? ' error' : ''); clearTimeout(toast._t); toast._t = setTimeout(() => { t.className = 'toast'; }, 2800); }
  function setMsg(id, text, type) { const el = qs(id); if (!text) { el.className = 'msg'; el.textContent = ''; return; } el.className = 'msg ' + (type === 'success' ? 'success' : 'error'); el.textContent = text; }
  function showView(name) { document.querySelectorAll('.view').forEach(v => v.classList.add('hidden')); const el = qs('view-' + name); if (el) el.classList.remove('hidden'); window.scrollTo({ top: 0, behavior: 'smooth' }); syncNav(); }
  function syncNav() { const user = API.getUser(); const loggedIn = !!user; qs('navLoginBtn').classList.toggle('hidden', loggedIn); qs('navDashBtn').classList.toggle('hidden', !loggedIn); qs('navLogoutBtn').classList.toggle('hidden', !loggedIn); qs('navLinks').style.display = loggedIn ? 'none' : ''; }

  async function loadPlans() {
    try {
      const data = await API.get('/api/packages');
      const plans = data.packages || [];
      qs('plansGrid').innerHTML = plans.map((p, i) => {
        const featured = /yearly/i.test(p.name);
        const per = p.duration_days >= 365 ? '/year' : p.duration_days >= 180 ? '/6 months' : p.duration_days >= 90 ? '/3 months' : '/month';
        return `
          <article class="plan-card glass ${featured ? 'featured' : ''}">
            ${featured ? '<div class="plan-badge">Best Value</div>' : ''}
            <div class="plan-name">${esc(p.name)}</div>
            <div class="plan-price">₹${Number(p.price).toLocaleString('en-IN')}<span>${per}</span></div>
            <p>${esc(p.description || 'Membership package')}</p>
            <ul class="plan-details">
              <li>${p.duration_days} days access</li>
              <li>Trainer support & tracking</li>
              <li>${/personal/i.test(p.name) ? '1-on-1 coaching sessions' : 'Full gym facility access'}</li>
            </ul>
            <button class="btn ${featured ? 'btn-primary' : 'btn-outline'} btn-block" onclick="document.getElementById('navLoginBtn').click()">Get Started</button>
          </article>`;
      }).join('');
    } catch (e) { qs('plansGrid').innerHTML = '<p class="muted">Unable to load plans. Make sure the server and database are running.</p>'; }
  }

  async function loadPublicStats() {
    try {
      const d = await API.get('/api/public/stats');
      if (qs('statMembers')) qs('statMembers').textContent = String(d.members ?? 1);
      if (qs('statTrainers')) qs('statTrainers').textContent = String(d.trainers ?? 3);
    } catch {}
  }

  async function enterDashboard() {
    const user = API.getUser();
    if (!user) { showView('auth'); return; }
    try {
      if (user.role === 'trainer') {
        window.Trainer.setRole('trainer');
        qs('trainerWelcome').innerHTML = `WELCOME, <span class="accent">${esc(user.name.toUpperCase())}</span>`;
        showView('trainer');
        await window.Trainer.load();
        if (window.AITools) window.AITools.mount('trainerAiTools');
      } else if (user.role === 'owner') {
        window.Trainer.setRole('owner');
        showView('owner');
        await window.Owner.load();
        if (window.AITools) window.AITools.mount('ownerAiTools');
      } else {
        API.clearSession();
        showView('landing');
        toast('This portal is for Owner and Trainer accounts only.', true);
      }
    } catch (err) {
      if (err.status === 401 || err.status === 403) { logout(); toast('Session expired. Please login again.', true); }
      else toast(err.message, true);
    }
  }

  function logout() { API.clearSession(); syncNav(); showView('landing'); }

  function init() {
    window.UI = { toast, setMsg, showView };
    window.App = { enterDashboard, logout, showView };
    Auth.init(); Trainer.init(); Owner.init();
    qs('navLoginBtn').addEventListener('click', () => { Auth.switchRole('trainer'); showView('auth'); });
    qs('heroLoginBtn').addEventListener('click', () => { Auth.switchRole('trainer'); showView('auth'); });
    qs('navLogoutBtn').addEventListener('click', logout);
    qs('navDashBtn').addEventListener('click', enterDashboard);
    document.querySelector('.brand').addEventListener('click', (e) => { e.preventDefault(); showView('landing'); });
    loadPlans(); loadPublicStats(); syncNav();
    const user = API.getUser();
    if (user) enterDashboard(); else showView('landing');
  }

  document.addEventListener('DOMContentLoaded', init);
})();
