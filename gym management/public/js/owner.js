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
          <button class="btn btn-ghost btn-sm" data-trainer-reset="${t.id}" data-name="${esc(t.name)}" style="color:#00d4ff;">Reset Password</button>
          <button class="btn btn-ghost btn-sm" data-trainer-edit="${t.id}" data-name="${esc(t.name)}" style="color:#00d4ff;">Edit</button>
          <button class="btn btn-ghost btn-sm" data-trainer-delete="${t.id}" data-name="${esc(t.name)}" style="color:#ff9aa2;">Delete</button>
        </div></td>
      </tr>`).join('');
  }

  let ownersCache = [];

  async function loadOwners() {
    const tbody = document.getElementById('ownerOwnerTableBody');
    if (!tbody) return;
    try {
      const data = await API.get('/api/owner/owners');
      const rows = data.owners || [];
      ownersCache = rows;
      const me = API.getUser();
      if (!rows.length) {
        tbody.innerHTML = '<tr><td colspan="4" style="text-align:center;color:#9aa7b7;padding:2rem;">No owner accounts found.</td></tr>';
        return;
      }
      tbody.innerHTML = rows.map(o => {
        const isMe = me && (Number(o.id) === Number(me.id) || String(o.email).toLowerCase() === String(me.email).toLowerCase());
        return `
          <tr>
            <td>${esc(o.name)}${isMe ? ' <span class="badge badge-active">You</span>' : ''}</td>
            <td>${esc(o.email)}</td>
            <td>${esc(o.phone || '-')}</td>
            <td><span class="badge">${esc(o.role || 'Partner')}</span></td>
            <td>${esc(String(o.created_at).slice(0,10))}</td>
            <td><div class="actions">
              <button class="btn btn-ghost btn-sm" data-owner-edit="${o.id}">Edit</button>
              ${isMe
                ? '<span class="muted owner-lock-note">Current account</span>'
                : `<button class="btn btn-ghost btn-sm" data-owner-remove="${o.id}" data-name="${esc(o.name)}" style="color:#ff9aa2;">Remove</button>`}
            </div></td>
          </tr>`;
      }).join('');
    } catch (err) {
      tbody.innerHTML = `<tr><td colspan="4" style="text-align:center;color:#ff9aa2;padding:2rem;">${esc(err.message)}</td></tr>`;
    }
  }

  function resetOwnerForm() {
    const form = document.getElementById('addOwnerForm');
    if (!form) return;
    form.reset();
    form.elements.ownerId.value = '';
    form.classList.add('hidden');
    document.getElementById('ownerFormTitle').textContent = 'Add Owner';
    document.getElementById('saveOwnerBtn').textContent = 'Save Owner';
    document.getElementById('ownerPasswordHint').textContent = 'Required for a new owner';
    form.elements.password.required = true;
  }

  function openOwnerForm(owner) {
    const form = document.getElementById('addOwnerForm');
    if (!form) return;
    form.reset();
    const msg = document.getElementById('addOwnerMsg');
    msg.className = 'msg'; msg.textContent = '';
    if (owner) {
      form.elements.ownerId.value = owner.id;
      form.elements.name.value = owner.name;
      form.elements.email.value = owner.email;
      form.elements.phone.value = owner.phone || '';
      form.elements.role.value = owner.role || 'Partner';
      form.elements.password.required = false;
      document.getElementById('ownerFormTitle').textContent = 'Edit Owner Details';
      document.getElementById('saveOwnerBtn').textContent = 'Update Owner';
      document.getElementById('ownerPasswordHint').textContent = 'Leave blank to keep the current password';
    } else {
      form.elements.ownerId.value = '';
      form.elements.password.required = true;
      document.getElementById('ownerFormTitle').textContent = 'Add Owner';
      document.getElementById('saveOwnerBtn').textContent = 'Save Owner';
      document.getElementById('ownerPasswordHint').textContent = 'Required for a new owner';
    }
    form.classList.remove('hidden');
    form.scrollIntoView({ behavior: 'smooth', block: 'center' });
    form.elements.name.focus();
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
      const reset = e.target.closest('[data-trainer-reset]');
      if (reset) {
        const newPassword = prompt(`Enter new password for ${reset.dataset.name}:`);
        if (!newPassword || newPassword.length < 6) { window.UI.toast('Password must be at least 6 characters', true); return; }
        try {
          await API.put(`/api/owner/trainers/${reset.dataset.trainerReset}/password`, { password: newPassword });
          window.UI.toast('Trainer password reset');
        } catch (err) { window.UI.toast(err.message, true); }
        return;
      }
      const editTrainer = e.target.closest('[data-trainer-edit]');
      if (editTrainer) {
        const name = prompt(`Enter new name for ${editTrainer.dataset.name}:`);
        if (name === null || !name.trim()) { window.UI.toast('Name is required', true); return; }
        const email = prompt('Enter email (leave blank to clear):');
        const phone = prompt('Enter phone (leave blank to clear):');
        const password = prompt('Enter new password (min 6 chars, leave blank to keep current):');
        if (password !== null && password.trim() && password.trim().length < 6) {
          window.UI.toast('Password must be at least 6 characters', true); return;
        }
        try {
          await API.put(`/api/owner/trainers/${editTrainer.dataset.trainerEdit}`, {
            name: name.trim(),
            email: email === null ? null : String(email).trim() || null,
            phone: phone === null ? null : String(phone).trim() || null,
            password: password === null ? null : String(password).trim() || null
          });
          window.UI.toast('Trainer updated');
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

    const addOwnerBtn = document.getElementById('addOwnerBtn');
    const ownerForm = document.getElementById('addOwnerForm');
    const cancelOwner = document.getElementById('cancelAddOwner');
    if (addOwnerBtn && ownerForm) addOwnerBtn.addEventListener('click', () => openOwnerForm(null));
    if (cancelOwner && ownerForm) cancelOwner.addEventListener('click', resetOwnerForm);
    if (ownerForm) ownerForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(ownerForm);
      const msg = document.getElementById('addOwnerMsg');
      const id = fd.get('ownerId');
      const password = String(fd.get('password') || '');
      const body = {
        name: String(fd.get('name') || '').trim(),
        email: String(fd.get('email') || '').trim(),
        phone: String(fd.get('phone') || '').trim() || null,
        role: String(fd.get('role') || 'Partner').trim()
      };
      if (password) body.password = password;
      try {
        if (id) {
          const data = await API.put('/api/owner/owners/' + id, body);
          const me = API.getUser();
          if (me && Number(id) === Number(me.id)) {
            API.setSession(API.getToken(), { ...me, name: data.owner.name, email: data.owner.email });
          }
          msg.className = 'msg success'; msg.textContent = 'Owner details updated.';
        } else {
          await API.post('/api/owner/owners', body);
          msg.className = 'msg success'; msg.textContent = 'Owner added. They can log in with that email and password.';
        }
        resetOwnerForm();
        await loadOwners();
      } catch (err) { msg.className = 'msg error'; msg.textContent = err.message; }
    });
    const ownerTable = document.getElementById('ownerOwnerTableBody');
    if (ownerTable) ownerTable.addEventListener('click', async (e) => {
      const edit = e.target.closest('[data-owner-edit]');
      if (edit) {
        const owner = ownersCache.find(o => String(o.id) === String(edit.dataset.ownerEdit));
        if (owner) openOwnerForm(owner);
        return;
      }
      const btn = e.target.closest('[data-owner-remove]');
      if (!btn) return;
      if (!confirm(`Remove owner ${btn.dataset.name}? They will no longer be able to log in.`)) return;
      try {
        await API.del('/api/owner/owners/' + btn.dataset.ownerRemove);
        window.UI.toast('Owner removed');
        await loadOwners();
      } catch (err) { window.UI.toast(err.message, true); }
    });
  }

  async function load() {
    await Promise.all([loadStats(), loadPackages(), loadTransactions(), loadTrainers(), loadOwners(), loadActivity()]);
    await Trainer.loadPackages();
    await Trainer.loadOwnerCustomers();
    const search = document.getElementById('ownerCustomerSearch');
    const filter = document.getElementById('ownerStatusFilter');
    if (search && !search._bound) { search._bound = true; search.addEventListener('input', debounce(() => Trainer.loadOwnerCustomers(), 300)); }
    if (filter && !filter._bound) { filter._bound = true; filter.addEventListener('change', () => Trainer.loadOwnerCustomers()); }
  }

  async function loadActivity() {
    const tbody = document.getElementById('activityLogTableBody');
    if (!tbody) return;
    try {
      const data = await API.get('/api/owner/activity?limit=30');
      const rows = data.activities || [];
      if (!rows.length) {
        tbody.innerHTML = '<tr><td colspan="4" style="text-align:center;color:#9aa7b7;padding:2rem;">No recent activity.</td></tr>';
        return;
      }
      tbody.innerHTML = rows.map(a => {
        const when = a.created_at ? String(a.created_at).slice(0, 16).replace('T', ' ') : '-';
        let details = '';
        if (a.details) {
          try { const d = typeof a.details === 'string' ? JSON.parse(a.details) : a.details; details = JSON.stringify(d).slice(0, 120); } catch { details = String(a.details).slice(0, 120); }
        }
        return `
          <tr>
            <td>${esc(a.action)}</td>
            <td>${esc(a.actor_name || '-')}</td>
            <td>${esc(details)}</td>
            <td>${esc(when)}</td>
          </tr>`;
      }).join('');
    } catch (err) {
      tbody.innerHTML = `<tr><td colspan="4" style="text-align:center;color:#ff9aa2;padding:2rem;">${esc(err.message)}</td></tr>`;
    }
  }

  function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }

  window.Owner = { init, load, loadTrainers };
})();
