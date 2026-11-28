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
        const featured = i === 1 || /quarter|3 month/i.test(p.name);
        const per = p.duration_days >= 365 ? '/year' : p.duration_days >= 180 ? '/6 months' : p.duration_days >= 90 ? '/3 months' : '/month';
        return `
          <article class="plan-card ${featured ? 'featured' : ''}">
            ${featured ? '<div class="plan-badge">Most Popular</div>' : ''}
            <div class="plan-name">${esc(p.name)}</div>
            <div class="plan-price">₹${Number(p.price).toLocaleString('en-IN')}<span>${per}</span></div>
            <p>${esc(p.description || 'Membership package')}</p>
            <ul class="plan-details">
              <li>${p.duration_days} days full access</li>
              <li>Trainer support & tracking</li>
              <li>${p.duration_days >= 365 ? 'Personal training session included' : p.duration_days >= 90 ? 'Group classes included' : 'All gym facilities access'}</li>
            </ul>
            <button class="btn ${featured ? 'btn-primary' : 'btn-outline'} btn-block" onclick="document.getElementById('navLoginBtn').click()">Get Started</button>
          </article>`;
      }).join('');
    } catch (e) { qs('plansGrid').innerHTML = '<p style="color:#9aa7b7">Unable to load plans. Make sure the server and database are running.</p>'; }
  }

  function statusBadge(status) {
    const cls = status === 'Active' ? 'badge-active' : status === 'Expiring Soon' ? 'badge-soon' : 'badge-expired';
    return `<span class="badge ${cls}">${esc(status)}</span>`;
  }

  async function loadCustomerDashboard() {
    const data = await API.get('/api/customer/me');
    const c = data.customer;
    qs('customerWelcome').innerHTML = `HI, <span class="accent">${esc(c.full_name.toUpperCase())}</span>`;
    qs('customerStats').innerHTML = [
      ['Membership Status', statusBadge(c.status), 'Current package status'],
      ['Package', esc(c.package_name), `${c.duration_days} days`],
      ['Valid Until', esc(String(c.end_date).slice(0,10)), `Started ${esc(String(c.start_date).slice(0,10))}`],
      ['Amount Paid', `₹${Number(c.amount_paid).toLocaleString('en-IN')}`, 'Latest package payment']
    ].map(([label, value, sub]) => `<div class="stat-card"><div class="stat-label">${label}</div><div class="stat-value" style="font-size:1.6rem">${value}</div><div class="stat-sub">${sub}</div></div>`).join('');
    qs('customerDetail').innerHTML = [
      ['Full Name', c.full_name], ['Email', c.email], ['Phone', c.phone], ['Age', c.age], ['Gender', c.gender],
      ['Trainer', c.trainer_name], ['Start Date', String(c.start_date).slice(0,10)], ['End Date', String(c.end_date).slice(0,10)],
      ['Status', c.status]
    ].map(([k,v]) => `<div class="detail-item"><div class="label">${esc(k)}</div><div class="value">${esc(String(v))}</div></div>`).join('');
  }

  async function enterDashboard() {
    const user = API.getUser();
    if (!user) { showView('auth'); return; }
    try {
      if (user.role === 'trainer') {
        qs('trainerWelcome').innerHTML = `WELCOME, <span class="accent">${esc(user.name.toUpperCase())}</span>`;
        showView('trainer'); await Trainer.load();
      } else if (user.role === 'owner') {
        showView('owner'); await Owner.load();
      } else if (user.role === 'customer') {
        showView('customer'); await loadCustomerDashboard();
      } else { showView('landing'); }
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
    loadPlans(); syncNav();
    const user = API.getUser();
    if (user) enterDashboard(); else showView('landing');
  }
  document.addEventListener('DOMContentLoaded', init);
})();
