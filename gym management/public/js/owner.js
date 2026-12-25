/* ============================================================
   365 FITNESS — Owner dashboard (overview, trainers, transactions)
   Exposes: window.Owner
   ============================================================ */
(function () {
  'use strict';

  const { escapeHtml, formatINR, formatCompactINR, request } = window.API;
  const App = window.App;

  const PAYMENT_TYPES = ['New', 'Renewal', 'Upgrade', 'Other'];

  const state = {
    overviewSeq: 0,
    trainersSeq: 0,
    ownersSeq: 0,
    txSeq: 0,
    txTimer: null,
    trainers: [],
    owners: [],
    txFilters: { from: '', to: '', package_id: '', trainer_id: '', type: '', search: '' },
    txData: null,
    initialised: false
  };

  function icon(name) {
    return App.icon(name);
  }

  function el(id) {
    return document.getElementById(id);
  }

  function greetingWord() {
    const hour = new Date().getHours();
    if (hour < 12) return 'Good morning';
    if (hour < 17) return 'Good afternoon';
    return 'Good evening';
  }

  function firstName(name) {
    const first = String(name || '').trim().split(/\s+/)[0] || 'Owner';
    return first.charAt(0).toUpperCase() + first.slice(1);
  }

  function skeletonCards(count = 3) {
    return Array.from({ length: count })
      .map(
        () => `
        <div class="dash-card">
          <div class="skeleton skeleton-line" style="width: 38%; height: 16px;"></div>
          <div class="skeleton skeleton-row" style="margin-top: 16px;"></div>
          <div class="skeleton skeleton-row"></div>
        </div>`
      )
      .join('');
  }

  /* ── OVERVIEW ───────────────────────────────────────────── */
  function statCard({ label, value, sub, iconName, tone = '' }) {
    return `
      <div class="stat-card ${tone}">
        <div class="stat-card-top">
          <span class="stat-card-label">${escapeHtml(label)}</span>
          <span class="stat-card-icon">${icon(iconName)}</span>
        </div>
        <div class="stat-card-value">${escapeHtml(value)}</div>
        <div class="stat-card-sub">${sub}</div>
      </div>
    `;
  }

  function revenueChartMarkup(revenueByMonth, today) {
    const list = Array.isArray(revenueByMonth) ? revenueByMonth : [];
    if (!list.length) {
      return `<div class="empty-state"><span class="empty-icon">${icon('chart')}</span><h4>No revenue data yet</h4><p>Add your first client payment to see monthly income here.</p></div>`;
    }
    const currentMonth = String(today || '').slice(0, 7);
    const max = Math.max(...list.map((m) => Number(m.total) || 0), 1);
    return `
      <div class="bar-chart" role="img" aria-label="Revenue for the last ${list.length} months">
        ${list
          .map((m) => {
            const total = Number(m.total) || 0;
            const pct = total > 0 ? Math.max(6, Math.round((total / max) * 100)) : 0;
            const isCurrent = m.month === currentMonth;
            return `
              <div class="bar-col${isCurrent ? ' is-current' : ''}" title="${escapeHtml(m.fullLabel || m.label)}: ${formatINR(total)}">
                <span class="bar-value">${total > 0 ? escapeHtml(formatCompactINR(total)) : '—'}</span>
                <div class="bar-track"><div class="bar-fill" style="--h: ${pct}%;"></div></div>
                <span class="bar-label">${escapeHtml(m.label)}</span>
              </div>
            `;
          })
          .join('')}
      </div>
    `;
  }

  function breakdownMarkup(rows) {
    const list = Array.isArray(rows) ? rows : [];
    const withClients = list.filter((r) => Number(r.clients) > 0);
    if (!list.length) return '';
    const maxClients = Math.max(...list.map((r) => Number(r.clients) || 0), 1);
    return `
      <div class="breakdown-list">
        ${list
          .slice(0, 6)
          .map((row) => {
            const clients = Number(row.clients) || 0;
            const width = clients > 0 ? Math.max(4, Math.round((clients / maxClients) * 100)) : 0;
            return `
              <div class="breakdown-row">
                <div class="breakdown-top">
                  <b>${escapeHtml(row.package_name)}</b>
                  <span>${clients} client${clients === 1 ? '' : 's'} · ${formatINR(row.revenue)}</span>
                </div>
                <div class="breakdown-bar"><i style="--w: ${width}%;"></i></div>
              </div>
            `;
          })
          .join('')}
      </div>
      ${withClients.length ? '' : '<p class="field-hint" style="margin-top: 10px;">No clients are assigned to packages yet.</p>'}
    `;
  }

  function attentionMarkup(items) {
    const list = Array.isArray(items) ? items : [];
    if (!list.length) {
      return `<div class="empty-state"><span class="empty-icon">${icon('check')}</span><h4>All caught up</h4><p>No memberships are expiring in the next 5 days.</p></div>`;
    }
    return `
      <div class="attention-list">
        ${list
          .map((c) => {
            const avatar = c.photo_path
              ? `<span class="attention-avatar"><img src="${escapeHtml(c.photo_path)}" alt="Photo of ${escapeHtml(c.full_name)}" loading="lazy"></span>`
              : `<span class="attention-avatar">${escapeHtml(App.initials(c.full_name))}</span>`;
            const overdue = Number(c.days_left) < 0;
            const waUrl = App.whatsappUrl(c.phone, App.renewalReminderMessage(c));
            return `
              <div class="attention-item">
                ${avatar}
                <div class="attention-info">
                  <b>${escapeHtml(c.full_name)}</b>
                  <span>${escapeHtml(c.package_name)} · ${escapeHtml(c.trainer_name)} · ends ${App.formatDate(c.end_date)}</span>
                </div>
                <div class="attention-actions">
                  <span class="attention-days"${overdue ? ' style="color:#ff9aa3"' : ''}>${escapeHtml(App.daysLeftLabel(c.days_left))}</span>
                  ${
                    waUrl
                      ? `<a class="btn-icon btn-wa" href="${escapeHtml(waUrl)}" target="_blank" rel="noopener noreferrer" title="Send WhatsApp reminder to ${escapeHtml(c.full_name)}" aria-label="Send WhatsApp reminder to ${escapeHtml(c.full_name)}">${icon('whatsapp')}</a>`
                      : ''
                  }
                  <button type="button" class="btn btn-outline btn-sm" data-action="renew-client" data-id="${c.id}">Renew</button>
                </div>
              </div>
            `;
          })
          .join('')}
      </div>
    `;
  }

  function recentTransactionsMarkup(rows) {
    const list = Array.isArray(rows) ? rows : [];
    if (!list.length) {
      return `<div class="empty-state"><span class="empty-icon">${icon('receipt')}</span><h4>No payments yet</h4><p>Payments will show up here.</p></div>`;
    }
    return `
      <div class="table-wrap">
        <table class="data-table" style="min-width: 480px;">
          <thead>
            <tr><th>Client</th><th>Package</th><th>Type</th><th style="text-align:right;">Amount</th></tr>
          </thead>
          <tbody>
            ${list
              .map(
                (t) => `
                <tr>
                  <td>
                    <span class="client-name" style="max-width: 150px;">${escapeHtml(t.customer_name)}</span>
                    <span class="client-sub">${App.formatDate(t.payment_date)}</span>
                  </td>
                  <td><span style="font-size:0.8rem; color:#c7d2cd;">${escapeHtml(t.package_name)}</span></td>
                  <td>${App.paymentBadge(t.payment_type)}</td>
                  <td style="text-align:right;"><span class="amount-cell">${formatINR(t.amount)}</span></td>
                </tr>`
              )
              .join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  function renderOverview(stats) {
    const root = el('overviewRoot');
    if (!root) return;
    const user = App.state.user || {};
    const active = Number(stats.activeMembers) || 0;
    const pending = Number(stats.pendingRenewals) || 0;
    const total = Number(stats.totalClients) || 0;
    const expiring = Number(stats.expiringSoon) || 0;
    const expired = Number(stats.expired) || 0;
    const activeOnly = Number(stats.activeClients) || 0;
    const pendingApprovals = Number(stats.pendingTrainers) || 0;

    root.innerHTML = `
      <div class="welcome-strip">
        <div>
          <p class="eyebrow">Owner overview · ${App.formatDate(stats.today)}</p>
          <h2>${greetingWord().toUpperCase()}, <span class="text-gradient">${escapeHtml(firstName(user.name))}.</span></h2>
          <p>${total} client${total === 1 ? '' : 's'} on the floor · ${active} active member${active === 1 ? '' : 's'} · ${pending} renewal${pending === 1 ? '' : 's'} need attention · ${formatINR(stats.monthlyIncome)} collected this month.</p>
        </div>
        <div class="welcome-actions">
          <button type="button" class="btn btn-primary" data-action="add-client">${icon('user-plus')} Add Client</button>
          <button type="button" class="btn btn-glass" data-action="goto-clients">${icon('users')} All Clients</button>
          <button type="button" class="btn btn-glass js-goto-ai">${icon('sparkles')} AI Tools</button>
        </div>
      </div>

      <div class="stat-grid">
        ${statCard({
          label: 'Total Revenue',
          value: formatINR(stats.totalRevenue),
          sub: 'All recorded payments',
          iconName: 'wallet',
          tone: 'lime'
        })}
        ${statCard({
          label: 'Monthly Income',
          value: formatINR(stats.monthlyIncome),
          sub: `Collected in ${App.formatDate(`${String(stats.today || '').slice(0, 7)}-01`, true).replace(/\s\d+$/, '')}`,
          iconName: 'trend',
          tone: 'cyan'
        })}
        ${statCard({
          label: 'Pending Renewals',
          value: String(pending),
          sub: `${expiring} expiring soon · ${expired} expired`,
          iconName: 'clock',
          tone: 'amber'
        })}
        ${statCard({
          label: 'Active Members',
          value: String(active),
          sub: `${activeOnly} active · ${expiring} expiring soon`,
          iconName: 'flame',
          tone: 'magenta'
        })}
        ${statCard({
          label: 'Total Clients',
          value: String(total),
          sub: `${Number(stats.approvedTrainers) || 0} approved trainer${Number(stats.approvedTrainers) === 1 ? '' : 's'}${pendingApprovals ? ` · ${pendingApprovals} pending` : ''}`,
          iconName: 'users',
          tone: ''
        })}
      </div>

      <div class="dash-grid">
        <div class="dash-card">
          <div class="card-head">
            <div>
              <h3 class="card-title">${icon('chart')} Revenue · last 6 months</h3>
              <p class="card-sub">Payments · last 6 months.</p>
            </div>
            <button type="button" class="card-link" data-action="goto-transactions">View transactions ${icon('arrow-right')}</button>
          </div>
          ${revenueChartMarkup(stats.revenueByMonth, stats.today)}
        </div>
        <div class="dash-card">
          <div class="card-head">
            <div>
              <h3 class="card-title cyan">${icon('card')} Package mix</h3>
              <p class="card-sub">Clients and revenue by membership plan.</p>
            </div>
          </div>
          ${breakdownMarkup(stats.packageBreakdown)}
        </div>
      </div>

      <div class="dash-grid">
        <div class="dash-card">
          <div class="card-head">
            <div>
              <h3 class="card-title">${icon('clock')} Renewals needing attention</h3>
              <p class="card-sub">Expired or expiring within 5 days.</p>
            </div>
            <button type="button" class="card-link" data-action="goto-clients">All clients ${icon('arrow-right')}</button>
          </div>
          ${attentionMarkup(stats.attention)}
        </div>
        <div class="dash-card">
          <div class="card-head">
            <div>
              <h3 class="card-title cyan">${icon('receipt')} Recent payments</h3>
              <p class="card-sub">Latest payments.</p>
            </div>
            <button type="button" class="card-link" data-action="goto-transactions">History ${icon('arrow-right')}</button>
          </div>
          ${recentTransactionsMarkup(stats.recentTransactions)}
        </div>
      </div>
    `;
  }

  async function loadOverview() {
    const root = el('overviewRoot');
    if (!root) return;
    const seq = ++state.overviewSeq;
    root.innerHTML = `
      <div class="welcome-strip">
        <div>
          <div class="skeleton skeleton-line" style="width: 160px; height: 12px;"></div>
          <div class="skeleton skeleton-line" style="width: 320px; height: 34px; margin-top: 12px;"></div>
          <div class="skeleton skeleton-line" style="width: 420px; max-width: 100%;"></div>
        </div>
      </div>
      <div class="stat-grid">
        ${Array.from({ length: 5 })
          .map(
            () => `<div class="stat-card"><div class="skeleton skeleton-line" style="width: 60%;"></div><div class="skeleton skeleton-line" style="width: 45%; height: 30px;"></div><div class="skeleton skeleton-line" style="width: 75%;"></div></div>`
          )
          .join('')}
      </div>
      <div class="dash-grid">${skeletonCards(2)}</div>
      <div class="dash-grid">${skeletonCards(2)}</div>
    `;
    try {
      const stats = await window.API.ownerStats();
      if (seq !== state.overviewSeq) return;
      renderOverview(stats);
    } catch (err) {
      if (seq !== state.overviewSeq) return;
      root.innerHTML = `
        <div class="dash-card">
          <div class="empty-state">
            <span class="empty-icon">${icon('alert')}</span>
            <h3>Could not load the overview</h3>
            <p>${escapeHtml(err.message || 'Please try again.')}</p>
            <button type="button" class="btn btn-primary btn-sm" data-action="reload-overview">Try Again</button>
          </div>
        </div>
      `;
    }
  }

  /* ── TRAINERS ───────────────────────────────────────────── */
  function trainerCardMarkup(t) {
    const status = t.status || 'pending';
    const lastLogin = t.last_login_at ? App.formatDateTime(t.last_login_at) : 'Never logged in';
    const isSeedSelf = /EMP001/i.test(t.employee_id || '');
    const actions = [];
    if (status !== 'approved') {
      actions.push(`<button type="button" class="btn btn-primary btn-sm" data-action="trainer-status" data-status="approved" data-id="${t.id}">${icon('check')} Approve</button>`);
    }
    if (status !== 'rejected') {
      actions.push(`<button type="button" class="btn btn-glass btn-sm" data-action="trainer-status" data-status="rejected" data-id="${t.id}">${icon('x')} Reject</button>`);
    }
    actions.push(`<button type="button" class="btn btn-ghost btn-sm" data-action="delete-trainer" data-id="${t.id}" title="Delete trainer" aria-label="Delete ${escapeHtml(t.name)}">${icon('trash')} Delete</button>`);

    return `
      <article class="trainer-card is-${escapeHtml(status)}">
        <div class="trainer-card-head">
          <span class="avatar${App.avatarTone(t.id)}">${escapeHtml(App.initials(t.name))}</span>
          <div class="trainer-card-id">
            <b>${escapeHtml(t.name)}</b>
            <span>${escapeHtml(t.employee_id)}${isSeedSelf ? ' · Head Trainer' : ''}</span>
          </div>
          ${App.trainerStatusBadge(status)}
        </div>
        <div class="trainer-meta">
          <span>${icon('mail')} ${escapeHtml(t.email || 'No email on file')}</span>
          <span>${icon('phone')} ${escapeHtml(t.phone || 'No phone on file')}</span>
          <span>${icon('clock')} Last login: ${escapeHtml(lastLogin)}</span>
        </div>
        <div class="trainer-stats">
          <div class="trainer-stat"><b>${Number(t.client_count) || 0}</b><span>Clients</span></div>
          <div class="trainer-stat"><b>${Number(t.active_clients) || 0}</b><span>Active</span></div>
          <div class="trainer-stat"><b>${escapeHtml(formatCompactINR(t.revenue))}</b><span>Revenue</span></div>
        </div>
        <div class="trainer-actions">${actions.join('')}</div>
      </article>
    `;
  }

  function renderTrainers() {
    const root = el('trainersRoot');
    if (!root) return;
    const list = state.trainers;
    const approved = list.filter((t) => t.status === 'approved').length;
    const pending = list.filter((t) => t.status === 'pending').length;

    root.innerHTML = `
      <div class="panel-heading">
        <div>
          <p class="eyebrow">Team Management</p>
          <h2 class="panel-title">TRAINERS <span class="text-gradient">ROSTER.</span></h2>
          <p class="panel-sub">Approve trainers and track client load.</p>
        </div>
        <div class="panel-heading-actions">
          <button type="button" class="btn btn-primary" data-action="add-trainer">${icon('plus')} Add Trainer</button>
        </div>
      </div>
      <div class="dash-card" style="margin-bottom:16px;">
        <div class="summary-bar" style="margin-bottom:0;">
          <span class="summary-pill">Total trainers <b>${list.length}</b></span>
          <span class="summary-pill lime"><span class="badge-dot"></span>Approved <b>${approved}</b></span>
          <span class="summary-pill"><span class="badge-dot" style="color: var(--amber)"></span>Pending <b>${pending}</b></span>
        </div>
      </div>
      ${
        list.length
          ? `<div class="trainer-grid">${list.map(trainerCardMarkup).join('')}</div>`
          : `<div class="dash-card"><div class="empty-state"><span class="empty-icon">${icon('shield')}</span><h3>No trainers yet</h3><p>Add your first trainer so clients can be assigned and managed.</p><button type="button" class="btn btn-primary btn-sm" data-action="add-trainer">${icon('plus')} Add Trainer</button></div></div>`
      }
    `;
  }

  async function loadTrainers() {
    const root = el('trainersRoot');
    if (!root) return;
    const seq = ++state.trainersSeq;
    root.innerHTML = `
      <div class="dash-card">${skeletonCards(1)}</div>
    `;
    try {
      const data = await window.API.trainers();
      if (seq !== state.trainersSeq) return;
      state.trainers = Array.isArray(data.trainers) ? data.trainers : [];
      App.state.trainers = state.trainers;
      window.Clients.setTrainers(state.trainers);
      renderTrainers();
    } catch (err) {
      if (seq !== state.trainersSeq) return;
      root.innerHTML = `
        <div class="dash-card">
          <div class="empty-state">
            <span class="empty-icon">${icon('alert')}</span>
            <h3>Could not load trainers</h3>
            <p>${escapeHtml(err.message || 'Please try again.')}</p>
            <button type="button" class="btn btn-primary btn-sm" data-action="reload-trainers">Try Again</button>
          </div>
        </div>
      `;
    }
  }

  function openTrainerModal() {
    const modal = el('trainerModal');
    if (!modal) return;
    modal.innerHTML = `
      <div class="modal-backdrop" data-close-modal="trainerModal"></div>
      <div class="modal-dialog modal-md" role="dialog" aria-modal="true" aria-labelledby="trainerModalTitle">
        <div class="modal-head">
          <div>
            <p class="eyebrow">New Team Member</p>
            <h2 class="modal-title" id="trainerModalTitle">ADD TRAINER</h2>
            <p class="modal-sub">Trainers log in with Employee ID and password.</p>
          </div>
          <button type="button" class="modal-close" data-close-modal="trainerModal" aria-label="Close form">${icon('x')}</button>
        </div>
        <form id="trainerForm" novalidate>
          <div class="modal-body">
            <div class="form-grid">
              <div class="field span-2">
                <label for="trainerName">Full name</label>
                <input type="text" id="trainerName" name="name" maxlength="120" placeholder="e.g. Arjun Sharma" required autocomplete="off">
              </div>
              <div class="field">
                <label for="newTrainerEmployeeId">Employee ID</label>
                <input type="text" id="newTrainerEmployeeId" name="employee_id" maxlength="20" placeholder="e.g. EMP002" required autocomplete="off" autocapitalize="characters" style="text-transform: uppercase;">
                <span class="field-hint">3–20 letters, numbers, hyphen or underscore.</span>
              </div>
              <div class="field">
                <label for="trainerStatus">Account status</label>
                <select id="trainerStatus" name="status">
                  <option value="approved" selected>Approved — can log in now</option>
                  <option value="pending">Pending — approve later</option>
                </select>
              </div>
              <div class="field">
                <label for="trainerEmail">Email <span class="label-optional">optional</span></label>
                <input type="email" id="trainerEmail" name="email" maxlength="150" placeholder="trainer@365fitness.com" autocomplete="off">
              </div>
              <div class="field">
                <label for="trainerPhone">Phone <span class="label-optional">optional</span></label>
                <input type="tel" id="trainerPhone" name="phone" maxlength="20" placeholder="10-digit mobile number" autocomplete="off">
              </div>
              <div class="field span-2">
                <label for="newTrainerPassword">Temporary password</label>
                <input type="password" id="newTrainerPassword" name="password" maxlength="72" placeholder="At least 6 characters" autocomplete="new-password" required>
                <span class="field-hint">Share securely with the trainer.</span>
              </div>
            </div>
            <p class="form-error" id="trainerFormError" role="alert" hidden></p>
          </div>
          <div class="modal-foot">
            <button type="button" class="btn btn-ghost" data-close-modal="trainerModal">Cancel</button>
            <button type="submit" class="btn btn-primary" id="trainerSubmitBtn">${icon('plus')} Add Trainer</button>
          </div>
        </form>
      </div>
    `;
    App.openModal('trainerModal');

    const form = el('trainerForm');
    const errorEl = el('trainerFormError');
    if (!form) return;

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (errorEl) {
        errorEl.hidden = true;
        errorEl.textContent = '';
      }
      const showError = (message) => {
        if (errorEl) {
          errorEl.textContent = message;
          errorEl.hidden = false;
        } else {
          App.toast(message, 'error');
        }
      };

      const payload = {
        name: (el('trainerName').value || '').trim(),
        employee_id: (el('newTrainerEmployeeId').value || '').trim().toUpperCase(),
        email: (el('trainerEmail').value || '').trim(),
        phone: (el('trainerPhone').value || '').trim(),
        password: el('newTrainerPassword').value || '',
        status: el('trainerStatus').value || 'approved'
      };

      if (payload.name.length < 2) return showError('Enter the trainer’s full name.');
      if (!/^[A-Z0-9][A-Z0-9_-]{2,19}$/.test(payload.employee_id)) return showError('Employee ID must be 3–20 characters: letters, numbers, hyphen or underscore.');
      if (payload.email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(payload.email)) return showError('Enter a valid email address or leave it blank.');
      if (payload.phone && !/^\+?\d{7,15}$/.test(payload.phone.replace(/[\s\-().]/g, ''))) return showError('Enter a valid phone number or leave it blank.');
      if (payload.password.length < 6) return showError('Password must be at least 6 characters.');
      if (payload.password.length > 72) return showError('Password must be at most 72 characters.');

      const btn = el('trainerSubmitBtn');
      App.setButtonLoading(btn, true);
      try {
        if (!payload.email) delete payload.email;
        if (!payload.phone) delete payload.phone;
        const res = await window.API.addTrainer(payload);
        App.closeModal('trainerModal');
        App.toast(res.message || 'Trainer added.', 'success');
        await refreshAfterTrainerChange();
      } catch (err) {
        showError(err.message || 'Could not add the trainer.');
        App.setButtonLoading(btn, false);
      }
    });
  }

  async function refreshAfterTrainerChange() {
    try {
      const data = await window.API.trainers();
      state.trainers = Array.isArray(data.trainers) ? data.trainers : [];
      App.state.trainers = state.trainers;
      window.Clients.setTrainers(state.trainers);
    } catch {
      /* keep previous list if refresh fails */
    }
    if (App.state.tab === 'trainers') renderTrainers();
  }

  async function setTrainerStatus(id, status, btn) {
    const trainer = state.trainers.find((t) => Number(t.id) === Number(id));
    const outcome = status === 'approved' ? 'approved' : 'rejected';
    App.setButtonLoading(btn, true);
    try {
      const res = await window.API.setTrainerStatus(id, status);
      App.toast(res.message || `${trainer ? trainer.name : 'Trainer'} ${outcome}.`, 'success');
      await refreshAfterTrainerChange();
    } catch (err) {
      App.toast(err.message || 'Could not update the trainer status.', 'error');
      App.setButtonLoading(btn, false);
    }
  }

  async function deleteTrainer(id) {
    const trainer = state.trainers.find((t) => Number(t.id) === Number(id));
    const name = trainer ? trainer.name : 'this trainer';
    const ok = await App.confirm({
      title: 'Delete trainer account?',
      message: `${name}${trainer ? ` (${trainer.employee_id})` : ''} will lose access permanently. Trainers with clients or payment history cannot be deleted until their clients are reassigned.`,
      confirmText: 'Delete Trainer',
      cancelText: 'Keep Trainer',
      danger: true
    });
    if (!ok) return;
    try {
      const res = await window.API.deleteTrainer(id);
      App.toast(res.message || 'Trainer account deleted.', 'success');
      await refreshAfterTrainerChange();
    } catch (err) {
      App.toast(err.message || 'Could not delete the trainer.', 'error');
    }
  }

  /* ── OWNERS (partners with full access) ─────────────────── */
  function ownerCardMarkup(o) {
    const lastLogin = o.last_login_at ? App.formatDateTime(o.last_login_at) : 'Never logged in';
    const added = o.created_at ? App.formatDate(o.created_at) : '—';
    const self = Boolean(o.is_self);
    return `
      <article class="trainer-card owner-card${self ? ' is-self' : ''}">
        <div class="trainer-card-head">
          <span class="avatar${App.avatarTone(o.id)}">${escapeHtml(App.initials(o.name))}</span>
          <div class="trainer-card-id">
            <b>${escapeHtml(o.name)}${self ? ' <em class="owner-you">You</em>' : ''}</b>
            <span>${escapeHtml(o.email)}</span>
          </div>
          <span class="badge badge-approved"><span class="badge-dot"></span>Owner</span>
        </div>
        <div class="trainer-meta">
          <span>${icon('clock')} Last login: ${escapeHtml(lastLogin)}</span>
          <span>${icon('calendar')} Added ${escapeHtml(added)}</span>
        </div>
        <div class="owner-actions">
          ${
            self
              ? `<span class="owner-self-note">${icon('shield')} This is your account</span>`
              : `<button type="button" class="btn btn-ghost btn-sm" data-action="delete-owner" data-id="${o.id}" aria-label="Remove ${escapeHtml(o.name)}">${icon('trash')} Remove</button>`
          }
        </div>
      </article>
    `;
  }

  function renderOwners() {
    const root = el('ownersRoot');
    if (!root) return;
    const list = state.owners;
    root.innerHTML = `
      <div class="panel-heading">
        <div>
          <p class="eyebrow">Partnership Access</p>
          <h2 class="panel-title">OWNERS <span class="text-gradient">TEAM.</span></h2>
          <p class="panel-sub">Every owner has full access to clients, trainers, payments and AI tools.</p>
        </div>
        <div class="panel-heading-actions">
          <button type="button" class="btn btn-primary" data-action="add-owner">${icon('user-plus')} Add Owner</button>
        </div>
      </div>
      <div class="dash-card" style="margin-bottom:16px;">
        <div class="summary-bar" style="margin-bottom:0;">
          <span class="summary-pill lime"><span class="badge-dot"></span>Owners <b>${list.length}</b></span>
          <span class="summary-pill">Full access <b>${list.length}</b></span>
        </div>
      </div>
      ${
        list.length
          ? `<div class="trainer-grid">${list.map(ownerCardMarkup).join('')}</div>`
          : `<div class="dash-card"><div class="empty-state"><span class="empty-icon">${icon('crown')}</span><h3>No owners found</h3></div></div>`
      }
    `;
  }

  async function loadOwners() {
    const root = el('ownersRoot');
    if (!root) return;
    const seq = ++state.ownersSeq;
    root.innerHTML = `<div class="dash-card">${skeletonCards(1)}</div>`;
    try {
      const data = await window.API.owners();
      if (seq !== state.ownersSeq) return;
      state.owners = Array.isArray(data.owners) ? data.owners : [];
      renderOwners();
    } catch (err) {
      if (seq !== state.ownersSeq) return;
      root.innerHTML = `
        <div class="dash-card">
          <div class="empty-state">
            <span class="empty-icon">${icon('alert')}</span>
            <h3>Could not load owners</h3>
            <p>${escapeHtml(err.message || 'Please try again.')}</p>
            <button type="button" class="btn btn-primary btn-sm" data-action="reload-owners">Try Again</button>
          </div>
        </div>
      `;
    }
  }

  function openOwnerModal() {
    const modal = el('ownerModal');
    if (!modal) return;
    modal.innerHTML = `
      <div class="modal-backdrop" data-close-modal="ownerModal"></div>
      <div class="modal-dialog modal-md" role="dialog" aria-modal="true" aria-labelledby="ownerModalTitle">
        <div class="modal-head">
          <div>
            <p class="eyebrow">New Partner Owner</p>
            <h2 class="modal-title" id="ownerModalTitle">ADD OWNER</h2>
            <p class="modal-sub">They get full owner access immediately.</p>
          </div>
          <button type="button" class="modal-close" data-close-modal="ownerModal" aria-label="Close form">${icon('x')}</button>
        </div>
        <form id="ownerForm" novalidate>
          <div class="modal-body">
            <div class="form-grid">
              <div class="field span-2">
                <label for="newOwnerName">Full name</label>
                <input type="text" id="newOwnerName" name="name" maxlength="120" placeholder="e.g. Partner Name" required autocomplete="off">
              </div>
              <div class="field span-2">
                <label for="newOwnerEmail">Email</label>
                <input type="email" id="newOwnerEmail" name="email" maxlength="150" placeholder="partner@365fitness.com" required autocomplete="off">
              </div>
              <div class="field">
                <label for="newOwnerPassword">Password</label>
                <input type="password" id="newOwnerPassword" name="password" maxlength="72" placeholder="At least 6 characters" autocomplete="new-password" required>
              </div>
              <div class="field">
                <label for="newOwnerConfirm">Confirm password</label>
                <input type="password" id="newOwnerConfirm" name="confirm_password" maxlength="72" placeholder="Type it again" autocomplete="new-password" required>
              </div>
            </div>
            <p class="form-error" id="ownerFormError" role="alert" hidden></p>
          </div>
          <div class="modal-foot">
            <button type="button" class="btn btn-ghost" data-close-modal="ownerModal">Cancel</button>
            <button type="submit" class="btn btn-primary" id="ownerSubmitBtn">${icon('plus')} Add Owner</button>
          </div>
        </form>
      </div>
    `;
    App.openModal('ownerModal');

    const form = el('ownerForm');
    const errorEl = el('ownerFormError');
    if (!form) return;

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (errorEl) {
        errorEl.hidden = true;
        errorEl.textContent = '';
      }
      const showError = (message) => {
        if (errorEl) {
          errorEl.textContent = message;
          errorEl.hidden = false;
        } else {
          App.toast(message, 'error');
        }
      };

      const payload = {
        name: (el('newOwnerName').value || '').trim(),
        email: (el('newOwnerEmail').value || '').trim().toLowerCase(),
        password: el('newOwnerPassword').value || ''
      };
      const confirmPassword = el('newOwnerConfirm').value || '';

      if (payload.name.length < 2) return showError('Enter the owner’s full name.');
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(payload.email)) return showError('Enter a valid email address.');
      if (payload.password.length < 6) return showError('Password must be at least 6 characters.');
      if (payload.password.length > 72) return showError('Password must be at most 72 characters.');
      if (payload.password !== confirmPassword) return showError('Passwords do not match.');

      const btn = el('ownerSubmitBtn');
      App.setButtonLoading(btn, true);
      try {
        const res = await window.API.addOwner(payload);
        App.closeModal('ownerModal');
        App.toast(res.message || 'Owner added.', 'success');
        await loadOwners();
      } catch (err) {
        showError(err.message || 'Could not add the owner.');
        App.setButtonLoading(btn, false);
      }
    });
  }

  async function deleteOwner(id) {
    const owner = state.owners.find((o) => Number(o.id) === Number(id));
    const name = owner ? owner.name : 'this owner';
    const ok = await App.confirm({
      title: 'Remove owner access?',
      message: `${name}${owner ? ` (${owner.email})` : ''} will lose owner access permanently.`,
      confirmText: 'Remove Owner',
      cancelText: 'Keep Owner',
      danger: true
    });
    if (!ok) return;
    try {
      const res = await window.API.deleteOwner(id);
      App.toast(res.message || 'Owner account removed.', 'success');
      await loadOwners();
    } catch (err) {
      App.toast(err.message || 'Could not remove the owner.', 'error');
    }
  }

  /* ── TRANSACTIONS ───────────────────────────────────────── */
  function buildTransactionsShell() {
    const root = el('transactionsRoot');
    if (!root) return;
    const f = state.txFilters;
    const trainers = state.trainers;
    const packages = (App.state.packages && App.state.packages.length
      ? App.state.packages
      : [
          { id: 1, name: 'Monthly' },
          { id: 2, name: '3 Months' },
          { id: 3, name: '6 Months' },
          { id: 4, name: 'Yearly' },
          { id: 5, name: 'Personal Training 1 Month' },
          { id: 6, name: 'Personal Training 3 Months' }
        ]);

    const pkgOptions = packages
      .map((p) => `<option value="${p.id}"${String(f.package_id) === String(p.id) ? ' selected' : ''}>${escapeHtml(p.name)}</option>`)
      .join('');
    const trainerOptions = trainers
      .map((t) => `<option value="${t.id}"${String(f.trainer_id) === String(t.id) ? ' selected' : ''}>${escapeHtml(t.name)} (${escapeHtml(t.employee_id)})</option>`)
      .join('');
    const typeOptions = PAYMENT_TYPES.map((type) => `<option value="${type}"${f.type === type ? ' selected' : ''}>${type}</option>`).join('');

    root.innerHTML = `
      <div class="panel-heading">
        <div>
          <p class="eyebrow">Revenue Ledger</p>
          <h2 class="panel-title">TRANSACTION <span class="text-gradient-cyan">HISTORY.</span></h2>
          <p class="panel-sub">Filter payments and export CSV.</p>
        </div>
        <div class="panel-heading-actions">
          <button type="button" class="btn btn-outline" data-action="export-csv">${icon('download')} Export CSV</button>
        </div>
      </div>

      <div class="dash-card">
        <div class="toolbar">
          <div class="field field-search">
            <label for="txSearch">Search client</label>
            <div class="input-search">
              ${icon('search')}
              <input type="search" id="txSearch" placeholder="Name, phone or email" value="${escapeHtml(f.search)}" autocomplete="off">
            </div>
          </div>
          <div class="field field-narrow">
            <label for="txFrom">From</label>
            <input type="date" id="txFrom" value="${escapeHtml(f.from)}">
          </div>
          <div class="field field-narrow">
            <label for="txTo">To</label>
            <input type="date" id="txTo" value="${escapeHtml(f.to)}">
          </div>
          <div class="field field-narrow">
            <label for="txPackage">Package</label>
            <select id="txPackage"><option value="">All packages</option>${pkgOptions}</select>
          </div>
          <div class="field field-narrow">
            <label for="txTrainer">Trainer</label>
            <select id="txTrainer"><option value="">All trainers</option>${trainerOptions}</select>
          </div>
          <div class="field field-narrow">
            <label for="txType">Type</label>
            <select id="txType"><option value="">All types</option>${typeOptions}</select>
          </div>
          <div class="toolbar-actions">
            <button type="button" class="btn btn-glass btn-sm" data-action="reset-tx-filters">${icon('refresh')} Reset</button>
          </div>
        </div>
        <div class="summary-bar" id="txSummary"></div>
        <div id="txTableWrap">${skeletonCards(1)}</div>
      </div>
    `;
  }

  function renderTransactions(data) {
    const summaryEl = el('txSummary');
    const wrap = el('txTableWrap');
    if (!summaryEl || !wrap) return;
    const list = Array.isArray(data.transactions) ? data.transactions : [];
    const summary = data.summary || { count: list.length, total: 0 };

    summaryEl.innerHTML = `
      <span class="summary-pill">Showing <b>${Number(summary.count) || 0}</b> transaction${Number(summary.count) === 1 ? '' : 's'}</span>
      <span class="summary-pill lime">Total collected <b>${formatINR(summary.total)}</b></span>
      ${
        list.length
          ? `<span class="summary-pill cyan">Average payment <b>${formatINR((Number(summary.total) || 0) / Math.max(1, Number(summary.count) || 1))}</b></span>`
          : ''
      }
    `;

    if (!list.length) {
      wrap.innerHTML = `
        <div class="empty-state">
          <span class="empty-icon">${icon('receipt')}</span>
          <h3>No transactions match these filters</h3>
          <p>Try widening the date range or resetting the filters.</p>
          <button type="button" class="btn btn-outline btn-sm" data-action="reset-tx-filters">Reset Filters</button>
        </div>
      `;
      return;
    }

    wrap.innerHTML = `
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>Date</th>
              <th>Client</th>
              <th>Package</th>
              <th>Trainer</th>
              <th>Type</th>
              <th style="text-align: right;">Amount</th>
              <th>Notes</th>
            </tr>
          </thead>
          <tbody>
            ${list
              .map((t) => {
                const client = { id: t.customer_id, full_name: t.customer_name, photo_path: t.customer_photo || null };
                return `
                  <tr>
                    <td class="cell-nowrap">
                      <span class="membership-dates">${App.formatDate(t.payment_date, true)}</span>
                      <span class="membership-days">${escapeHtml(App.formatDateTime(t.payment_date).split(', ').pop() || '')}</span>
                    </td>
                    <td>
                      <div class="client-cell" style="min-width: 170px;">
                        ${App.customerAvatar(client)}
                        <div style="min-width: 0;">
                          <span class="client-name" style="max-width: 180px;">${escapeHtml(t.customer_name)}</span>
                          <span class="client-sub">${escapeHtml(t.customer_phone || '')}</span>
                        </div>
                      </div>
                    </td>
                    <td><span style="font-size:0.82rem; font-weight:600;">${escapeHtml(t.package_name)}</span></td>
                    <td><span class="trainer-chip">${escapeHtml(t.trainer_name)} <small>${escapeHtml(t.trainer_employee_id || '')}</small></span></td>
                    <td>${App.paymentBadge(t.payment_type)}</td>
                    <td style="text-align: right;"><span class="amount-cell">${formatINR(t.amount)}</span></td>
                    <td><span style="font-size:0.78rem; color: var(--muted);">${t.notes ? escapeHtml(t.notes) : '—'}</span></td>
                  </tr>
                `;
              })
              .join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  async function loadTransactionData() {
    const wrap = el('txTableWrap');
    if (!wrap) return;
    const seq = ++state.txSeq;
    try {
      const data = await window.API.transactions(state.txFilters);
      if (seq !== state.txSeq) return;
      state.txData = data;
      if (data && data.filters) {
        // Keep filters aligned with what the server actually applied.
        state.txFilters = {
          from: data.filters.from || '',
          to: data.filters.to || '',
          package_id: data.filters.package_id ? String(data.filters.package_id) : '',
          trainer_id: data.filters.trainer_id ? String(data.filters.trainer_id) : '',
          type: data.filters.type || '',
          search: data.filters.search || ''
        };
      }
      renderTransactions(data);
    } catch (err) {
      if (seq !== state.txSeq) return;
      if (wrap) {
        wrap.innerHTML = `
          <div class="empty-state">
            <span class="empty-icon">${icon('alert')}</span>
            <h3>Could not load transactions</h3>
            <p>${escapeHtml(err.message || 'Please try again.')}</p>
            <button type="button" class="btn btn-outline btn-sm" data-action="reload-tx">Try Again</button>
          </div>
        `;
      }
    }
  }

  async function loadTransactions() {
    const root = el('transactionsRoot');
    if (!root) return;
    if (!state.trainers.length) {
      try {
        const data = await window.API.trainers();
        state.trainers = Array.isArray(data.trainers) ? data.trainers : [];
        App.state.trainers = state.trainers;
      } catch {
        /* filters can still work without the trainer list */
      }
    }
    buildTransactionsShell();
    await loadTransactionData();
  }

  function scheduleTransactionReload(delay = 260) {
    clearTimeout(state.txTimer);
    state.txTimer = setTimeout(loadTransactionData, delay);
  }

  function exportTransactionsCsv() {
    const data = state.txData;
    const list = data && Array.isArray(data.transactions) ? data.transactions : [];
    if (!list.length) {
      App.toast('There are no transactions to export.', 'info');
      return;
    }
    const headers = ['Date', 'Client', 'Phone', 'Package', 'Trainer', 'Employee ID', 'Type', 'Amount (INR)', 'Notes'];
    const escapeCell = (value) => {
      const text = String(value ?? '');
      return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
    };
    const rows = list.map((t) =>
      [
        App.formatDateTime(t.payment_date),
        t.customer_name,
        t.customer_phone || '',
        t.package_name,
        t.trainer_name,
        t.trainer_employee_id || '',
        t.payment_type,
        Number(t.amount) || 0,
        t.notes || ''
      ]
        .map(escapeCell)
        .join(',')
    );
    const csv = `\uFEFF${headers.join(',')}\r\n${rows.join('\r\n')}\r\n`;
    App.download(`365-fitness-transactions-${App.todayISO()}.csv`, csv, 'text/csv;charset=utf-8');
    App.toast(`Exported ${list.length} transaction${list.length === 1 ? '' : 's'} to CSV.`, 'success');
  }

  /* ── Routing ────────────────────────────────────────────── */
  async function onTab(tab) {
    if (tab === 'overview') return loadOverview();
    if (tab === 'clients') {
      try {
        if (!state.trainers.length) {
          const data = await window.API.trainers();
          state.trainers = Array.isArray(data.trainers) ? data.trainers : [];
          App.state.trainers = state.trainers;
        }
      } catch {
        /* Clients.render will surface any error */
      }
      return window.Clients.render('clientsRoot', { role: 'owner', trainers: state.trainers });
    }
    if (tab === 'trainers') return loadTrainers();
    if (tab === 'owners') return loadOwners();
    if (tab === 'transactions') return loadTransactions();
    return undefined;
  }

  /* ── Events ─────────────────────────────────────────────── */
  function bindRoot(id, handler) {
    const root = el(id);
    if (!root) return;
    root.addEventListener('click', (event) => {
      const btn = event.target.closest('[data-action]');
      if (!btn || !root.contains(btn)) return;
      handler(btn.getAttribute('data-action'), btn, event);
    });
  }

  function init() {
    if (state.initialised) return;
    state.initialised = true;

    bindRoot('overviewRoot', (action, btn) => {
      if (!App.state.user || App.state.user.role !== 'owner') return;
      if (action === 'add-client') {
        // Make sure shared client state is in owner mode before opening the form.
        window.Clients.setRole('owner');
        window.Clients.openNew();
      } else if (action === 'edit-client') {
        window.Clients.setRole('owner');
        window.Clients.openEdit(btn.dataset.id);
      } else if (action === 'renew-client') {
        window.Clients.setRole('owner');
        window.Clients.openRenew(btn.dataset.id);
      } else if (action === 'goto-clients') App.switchTab('clients');
      else if (action === 'goto-transactions') App.switchTab('transactions');
      else if (action === 'reload-overview') loadOverview();
    });

    bindRoot('trainersRoot', (action, btn) => {
      if (action === 'add-trainer') openTrainerModal();
      else if (action === 'trainer-status') setTrainerStatus(btn.dataset.id, btn.dataset.status, btn);
      else if (action === 'delete-trainer') deleteTrainer(btn.dataset.id);
      else if (action === 'reload-trainers') loadTrainers();
    });

    bindRoot('ownersRoot', (action, btn) => {
      if (action === 'add-owner') openOwnerModal();
      else if (action === 'delete-owner') deleteOwner(btn.dataset.id);
      else if (action === 'reload-owners') loadOwners();
    });

    const txRoot = el('transactionsRoot');
    if (txRoot) {
      txRoot.addEventListener('click', (event) => {
        const btn = event.target.closest('[data-action]');
        if (!btn) return;
        const action = btn.getAttribute('data-action');
        if (action === 'export-csv') exportTransactionsCsv();
        else if (action === 'reload-tx') loadTransactionData();
        else if (action === 'reset-tx-filters') {
          state.txFilters = { from: '', to: '', package_id: '', trainer_id: '', type: '', search: '' };
          buildTransactionsShell();
          loadTransactionData();
        }
      });

      txRoot.addEventListener('input', (event) => {
        const id = event.target.id;
        if (id === 'txSearch') {
          state.txFilters.search = event.target.value;
          scheduleTransactionReload(320);
        } else if (id === 'txFrom') {
          state.txFilters.from = event.target.value;
          scheduleTransactionReload(120);
        } else if (id === 'txTo') {
          state.txFilters.to = event.target.value;
          scheduleTransactionReload(120);
        }
      });

      txRoot.addEventListener('change', (event) => {
        const id = event.target.id;
        if (id === 'txPackage') state.txFilters.package_id = event.target.value;
        else if (id === 'txTrainer') state.txFilters.trainer_id = event.target.value;
        else if (id === 'txType') state.txFilters.type = event.target.value;
        else if (id === 'txFrom' || id === 'txTo') return; // handled on input
        else return;
        loadTransactionData();
      });
    }

    document.addEventListener('clients:changed', () => {
      if (!App.state.user || App.state.user.role !== 'owner') return;
      if (App.state.tab === 'overview') loadOverview();
      else if (App.state.tab === 'trainers') refreshAfterTrainerChange();
    });
  }

  window.Owner = {
    init,
    onTab,
    reloadOverview: loadOverview,
    reloadTrainers: loadTrainers,
    reloadTransactions: loadTransactionData
  };
})();
