(function () {
  function esc(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
  function money(v) { return '₹' + Number(v || 0).toLocaleString('en-IN', {minimumFractionDigits:2, maximumFractionDigits:2}); }
  function statusBadge(s) {
    const map = { approved: 'badge-approved', pending: 'badge-pending', rejected: 'badge-rejected' };
    return `<span class="badge ${map[s] || 'badge-pending'}">${esc(s)}</span>`;
  }

  async function loadStats() {
    const d = await API.get('/api/owner/stats');
    document.getElementById('ownerStats').innerHTML = [
      ['Total Revenue', money(d.totalRevenue), 'All-time collected payments'],
      ['Monthly Income', money(d.monthlyIncome), 'Current calendar month'],
      ['Pending Renewals', Number(d.pendingRenewals || 0), 'Expiring soon or expired'],
      ['Active Members', Number(d.activeMembers || 0), `${Number(d.totalCustomers||0)} total customers`]
    ].map(([label, value, sub]) => `
      <div class="stat-card"><div class="stat-label">${label}</div><div class="stat-value">${value}</div><div class="stat-sub">${esc(sub)}</div></div>
    `).join('');
  }

  async function loadPackages() {
    const data = await API.get('/api/packages');
    const sel = document.getElementById('txPackage');
    const current = sel.value;
    sel.innerHTML = '<option value="">All Packages</option>' + (data.packages||[]).map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join('');
    sel.value = current;
  }

  async function loadTransactions() {
    const params = new URLSearchParams();
    const from = document.getElementById('txFrom').value;
    const to = document.getElementById('txTo').value;
    const pkg = document.getElementById('txPackage').value;
    const customer = document.getElementById('txCustomer').value.trim();
    if (from) params.set('from', from);
    if (to) params.set('to', to);
    if (pkg) params.set('packageId', pkg);
    if (customer) params.set('customer', customer);
    const data = await API.get('/api/owner/transactions?' + params.toString());
    const rows = data.transactions || [];
    const tbody = document.getElementById('txTableBody');
    if (!rows.length) { tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;color:#9aa7b7;padding:2rem;">No transactions found.</td></tr>'; return; }
    tbody.innerHTML = rows.map(t => `
      <tr>
        <td>${esc(String(t.payment_date).slice(0,16).replace('T',' '))}</td>
        <td>${esc(t.customer_name)}</td>
        <td>${esc(t.package_name)}</td>
        <td>${esc(t.trainer_name)}</td>
        <td>${esc(t.payment_type)}</td>
        <td>${money(t.amount)}</td>
      </tr>`).join('');
  }

  async function loadTrainers() {
    const data = await API.get('/api/owner/trainers');
    const rows = data.trainers || [];
    const tbody = document.getElementById('trainerTableBody');
    if (!rows.length) { tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;color:#9aa7b7;padding:2rem;">No trainers found.</td></tr>'; return; }
    tbody.innerHTML = rows.map(t => `
      <tr>
        <td>${esc(t.employee_id)}</td><td>${esc(t.name)}</td><td>${esc(t.email)}</td>
        <td>${statusBadge(t.status)}</td>
        <td><div class="actions">
          ${t.status !== 'approved' ? `<button class="btn btn-primary btn-sm" data-approve="${t.id}">Approve</button>` : ''}
          ${t.status !== 'rejected' ? `<button class="btn btn-ghost btn-sm" data-reject="${t.id}">Reject</button>` : ''}
          ${t.status === 'rejected' ? `<button class="btn btn-ghost btn-sm" data-pending="${t.id}">Set Pending</button>` : ''}
        </div></td>
      </tr>`).join('');
  }

  async function onTrainerAction(e) {
    const btn = e.target.closest('[data-approve],[data-reject],[data-pending]');
    if (!btn) return;
    const id = btn.dataset.approve || btn.dataset.reject || btn.dataset.pending;
    const status = btn.dataset.approve ? 'approved' : btn.dataset.reject ? 'rejected' : 'pending';
    try {
      await API.patch('/api/owner/trainers/' + id + '/status', { status });
      window.UI.toast(`Trainer ${status}`);
      await loadTrainers();
      await loadStats();
    } catch (err) { window.UI.toast(err.message, true); }
  }

  function init() {
    document.getElementById('txFilterBtn').addEventListener('click', loadTransactions);
    document.getElementById('trainerTableBody').addEventListener('click', onTrainerAction);
  }

  async function load() {
    await Promise.all([loadStats(), loadPackages(), loadTransactions(), loadTrainers()]);
  }

  window.Owner = { init, load };
})();
