(function () {
  function esc(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
  function money(v) { return '₹' + Number(v || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }

  async function loadStats() {
    const d = await API.get('/api/owner/stats');
    document.getElementById('ownerStats').innerHTML = [
      ['Total Revenue', money(d.totalRevenue), 'All-time collected payments'],
      ['Monthly Income', money(d.monthlyIncome), 'Current calendar month'],
      ['Pending Renewals', Number(d.pendingRenewals || 0), 'Expiring soon or expired'],
      ['Active Members', Number(d.activeMembers || 0), `${Number(d.totalCustomers||0)} total clients`]
    ].map(([label, value, sub]) => `
      <div class="stat-card glass"><div class="stat-label">${label}</div><div class="stat-value">${esc(String(value))}</div><div class="stat-sub">${esc(sub)}</div></div>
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
    const trainerId = document.getElementById('txTrainer')?.value || '';
    const customer = document.getElementById('txCustomer').value.trim();
    if (from) params.set('from', from);
    if (to) params.set('to', to);
    if (pkg) params.set('packageId', pkg);
    if (trainerId) params.set('trainerId', trainerId);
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
    const txTrainer = document.getElementById('txTrainer');
    if (txTrainer) {
      const cur = txTrainer.value;
      txTrainer.innerHTML = '<option value="">All Trainers</option>' + rows.map(t => `<option value="${t.id}">${esc(t.name)}</option>`).join('');
      txTrainer.value = cur;
    }
    const tbody = document.getElementById('ownerTrainerTableBody');
    if (!rows.length) { tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;color:#9aa7b7;padding:2rem;">No trainers found.</td></tr>'; return; }
    tbody.innerHTML = rows.map(t => `
      <tr>
        <td>${esc(t.employee_id)}</td>
        <td>${esc(t.name)}</td>
        <td>${esc(t.email)}</td>
        <td><span class="badge ${t.status === 'approved' ? 'badge-active' : t.status === 'pending' ? 'badge-soon' : 'badge-expired'}">${esc(t.status)}</span></td>
        <td><div class="actions">
          ${t.status !== 'approved' ? `<button class="btn btn-primary btn-sm" data-trainer-status="${t.id}" data-status="approved">Approve</button>` : ''}
          ${t.status !== 'rejected' ? `<button class="btn btn-ghost btn-sm" data-trainer-status="${t.id}" data-status="rejected">Reject</button>` : ''}
          <button class="btn btn-ghost btn-sm" data-trainer-delete="${t.id}" data-name="${esc(t.name)}" style="color:#ff9aa2;">Delete</button>
        </div></td>
      </tr>`).join('');
  }

  async function loadNotificationStatus() {
    const el = document.getElementById('notifyStatus');
    if (!el) return;
    try {
      const d = await API.get('/api/owner/notifications/status');
      const channelRow = (name, channel) => `
        <div class="notify-row">
          <span>${esc(name)}</span>
          <span class="badge ${channel.enabled ? 'badge-active' : 'badge-expired'}">${channel.enabled ? 'Enabled' : 'Off'}</span>
          <em>${esc(channel.provider)}</em>
        </div>`;
      const templateRow = (name, tpl) => `
        <div class="notify-row">
          <span>${esc(name)}</span>
          <span class="badge ${(tpl.metaName || tpl.twilioContentSid) ? 'badge-active' : 'badge-soon'}">${(tpl.metaName || tpl.twilioContentSid) ? 'Template' : 'Plain text'}</span>
          <em>${esc(tpl.metaName || (tpl.twilioContentSid ? 'Twilio Content SID' : 'not configured'))}</em>
        </div>`;
      el.innerHTML = `
        <div class="notify-grid">
          <div>
            <p class="notify-title">Channels</p>
            ${channelRow('WhatsApp', d.channels.whatsapp)}
            ${channelRow('SMS', d.channels.sms)}
            ${channelRow('Email', d.channels.email)}
          </div>
          <div>
            <p class="notify-title">WhatsApp templates</p>
            ${templateRow('Expiry soon', d.templates.expirySoon)}
            ${templateRow('Expiry today', d.templates.expiryToday)}
            ${templateRow('Payment receipt', d.templates.paymentRecorded)}
          </div>
        </div>
        <p class="notify-meta">Schedule: ${esc(d.schedule)} &middot; ${Number(d.reminderWindow || 0)} in the 5-day reminder window &middot; ${Number(d.expiresToday || 0)} expiring today.</p>`;
    } catch (err) {
      el.innerHTML = `<p class="muted">${esc(err.message)}</p>`;
    }
  }

  function setExportMsg(id, text, type) {
    const el = document.getElementById(id);
    if (!el) return;
    if (!text) { el.className = 'msg'; el.textContent = ''; return; }
    el.className = 'msg ' + (type === 'success' ? 'success' : 'error');
    el.textContent = text;
  }

  async function handleExport(type) {
    setExportMsg('exportMsg', '', '');
    try {
      await API.download(`/api/owner/export/${type}`, `365fitness-${type}.csv`);
      setExportMsg('exportMsg', `${type} export downloaded.`, 'success');
    } catch (err) {
      setExportMsg('exportMsg', err.message, 'error');
    }
  }

  async function handleBackup() {
    setExportMsg('exportMsg', '', '');
    try {
      await API.download('/api/owner/backup', '365fitness-backup.json');
      setExportMsg('exportMsg', 'Full backup downloaded.', 'success');
    } catch (err) {
      setExportMsg('exportMsg', err.message, 'error');
    }
  }

  async function runExpiryNow() {
    const btn = document.getElementById('runExpiryBtn');
    if (!confirm('Run the expiry check now? This can send WhatsApp, SMS, and email reminders.')) return;
    if (btn) btn.disabled = true;
    setExportMsg('notifyMsg', 'Running expiry check...', 'success');
    try {
      const d = await API.post('/api/owner/notifications/run-expiry', {});
      setExportMsg('notifyMsg', `Checked ${d.checked} clients. ${d.updated} status update(s), ${d.notified} reminder(s) sent.`, 'success');
      await loadNotificationStatus();
    } catch (err) {
      setExportMsg('notifyMsg', err.message, 'error');
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  function init() {
    document.getElementById('txFilterBtn').addEventListener('click', loadTransactions);
    document.getElementById('ownerTrainerTableBody').addEventListener('click', async (e) => {
      const del = e.target.closest('[data-trainer-delete]');
      if (del) {
        if (!confirm(`Delete trainer ${del.dataset.name}? This only works when no clients or transactions are linked.`)) return;
        try {
          await API.del(`/api/owner/trainers/${del.dataset.trainerDelete}`);
          window.UI.toast('Trainer deleted');
          await loadTrainers();
        } catch (err) { window.UI.toast(err.message, true); }
        return;
      }
      const btn = e.target.closest('[data-trainer-status]');
      if (!btn) return;
      try {
        await API.patch(`/api/owner/trainers/${btn.dataset.trainerStatus}/status`, { status: btn.dataset.status });
        window.UI.toast(`Trainer ${btn.dataset.status}`);
        await loadTrainers();
      } catch (err) { window.UI.toast(err.message, true); }
    });
    document.querySelectorAll('[data-export]').forEach((btn) => {
      btn.addEventListener('click', () => handleExport(btn.dataset.export));
    });
    const backupBtn = document.querySelector('[data-backup]');
    if (backupBtn) backupBtn.addEventListener('click', handleBackup);
    const runExpiryBtn = document.getElementById('runExpiryBtn');
    if (runExpiryBtn) runExpiryBtn.addEventListener('click', runExpiryNow);
    const addBtn = document.getElementById('addTrainerBtn');
    const form = document.getElementById('addTrainerForm');
    const cancel = document.getElementById('cancelAddTrainer');
    if (addBtn && form) addBtn.addEventListener('click', () => { form.classList.toggle('hidden'); document.getElementById('addTrainerMsg').className='msg'; document.getElementById('addTrainerMsg').textContent=''; });
    if (cancel && form) cancel.addEventListener('click', () => { form.classList.add('hidden'); form.reset(); });
    if (form) form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      const msg = document.getElementById('addTrainerMsg');
      try {
        await API.post('/api/owner/trainers', Object.fromEntries(fd.entries()));
        msg.className='msg success'; msg.textContent='Trainer added.';
        form.reset(); form.classList.add('hidden');
        await loadTrainers();
      } catch (err) { msg.className='msg error'; msg.textContent=err.message; }
    });
  }

  async function load() {
    await Promise.all([loadStats(), loadPackages(), loadTransactions(), loadTrainers(), loadNotificationStatus()]);
    await Trainer.loadPackages();
    await Trainer.loadOwnerCustomers();
    const search = document.getElementById('ownerCustomerSearch');
    const filter = document.getElementById('ownerStatusFilter');
    if (search && !search._bound) { search._bound = true; search.addEventListener('input', debounce(() => Trainer.loadOwnerCustomers(), 300)); }
    if (filter && !filter._bound) { filter._bound = true; filter.addEventListener('change', () => Trainer.loadOwnerCustomers()); }
  }

  function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }

  window.Owner = { init, load, loadTrainers };
})();
