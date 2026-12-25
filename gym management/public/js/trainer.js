/* ============================================================
   365 FITNESS — Trainer dashboard (own clients only)
   Exposes: window.Trainer
   ============================================================ */
(function () {
  'use strict';

  const { escapeHtml, formatINR } = window.API;
  const App = window.App;

  const state = {
    overviewSeq: 0,
    clientsCache: [],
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
    const first = String(name || '').trim().split(/\s+/)[0] || 'Coach';
    return first.charAt(0).toUpperCase() + first.slice(1);
  }

  function todayLabel() {
    return new Date().toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  }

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

  function attentionMarkup(items) {
    if (!items.length) {
      return `<div class="empty-state"><span class="empty-icon">${icon('check')}</span><h4>No renewals pending</h4><p>None of your clients are expired or expiring within 5 days.</p></div>`;
    }
    return `
      <div class="attention-list">
        ${items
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
                  <span>${escapeHtml(c.package_name)} · ends ${App.formatDate(c.end_date)} · ${escapeHtml(c.phone)}</span>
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

  function rosterMarkup(list) {
    if (!list.length) {
      return `<div class="empty-state"><span class="empty-icon">${icon('users')}</span><h4>No clients yet</h4><p>Add your first client to start tracking memberships and payments.</p><button type="button" class="btn btn-primary btn-sm" data-action="add-client">${icon('user-plus')} Add Client</button></div>`;
    }
    return `
      <div class="table-wrap">
        <table class="data-table" style="min-width: 520px;">
          <thead>
            <tr><th>Client</th><th>Ends</th><th style="text-align:right;">Paid</th><th>Status</th><th style="text-align:right;">Profile</th></tr>
          </thead>
          <tbody>
            ${list
              .map(
                (c) => `
                <tr>
                  <td>
                    <div class="client-cell">
                      ${App.customerAvatar(c)}
                      <div style="min-width: 0;">
                        <button type="button" class="client-name client-name-btn" style="max-width: 170px;" data-action="view-client" data-id="${c.id}" title="View ${escapeHtml(c.full_name)}'s profile">${escapeHtml(c.full_name)}</button>
                        <span class="client-sub">${escapeHtml(c.package_name)}</span>
                      </div>
                    </div>
                  </td>
                  <td class="cell-nowrap">
                    <span class="membership-dates">${App.formatDate(c.end_date)}</span>
                    <span class="membership-days">${escapeHtml(App.daysLeftLabel(c.days_left))}</span>
                  </td>
                  <td style="text-align: right;"><span class="amount-cell">${formatINR(c.amount_paid)}</span></td>
                  <td>${App.statusBadge(c.status)}</td>
                  <td style="text-align: right;"><button type="button" class="btn-icon" data-action="view-client" data-id="${c.id}" title="View ${escapeHtml(c.full_name)}'s profile" aria-label="View ${escapeHtml(c.full_name)}'s profile">${icon('eye')}</button></td>
                </tr>`
              )
              .join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  function renderOverview(customers) {
    const root = el('overviewRoot');
    if (!root) return;
    const user = App.state.user || {};
    const list = Array.isArray(customers) ? customers : [];

    const total = list.length;
    const active = list.filter((c) => c.status === 'Active').length;
    const expiring = list.filter((c) => c.status === 'Expiring Soon').length;
    const expired = list.filter((c) => c.status === 'Expired').length;
    const pendingRenewals = expiring + expired;
    const revenue = list.reduce((sum, c) => sum + (Number(c.amount_paid) || 0), 0);
    const avg = total ? revenue / total : 0;

    const attention = list
      .filter((c) => c.status !== 'Active')
      .sort((a, b) => String(a.end_date).localeCompare(String(b.end_date)))
      .slice(0, 6);

    // Roster snapshot: soonest-to-expire first so the overview stays actionable.
    const roster = list
      .slice()
      .sort((a, b) => String(a.end_date).localeCompare(String(b.end_date)))
      .slice(0, 6);

    root.innerHTML = `
      <div class="welcome-strip trainer">
        <div>
          <p class="eyebrow">Trainer overview · ${escapeHtml(todayLabel())}</p>
          <h2>${greetingWord().toUpperCase()}, <span class="text-gradient-cyan">${escapeHtml(firstName(user.name))}.</span></h2>
          <p>${total} client${total === 1 ? '' : 's'} on your roster · ${active} active · ${pendingRenewals} renewal${pendingRenewals === 1 ? '' : 's'} to follow up · ${formatINR(revenue)} collected from your clients.</p>
        </div>
        <div class="welcome-actions">
          <button type="button" class="btn btn-primary" data-action="add-client">${icon('user-plus')} Add Client</button>
          <button type="button" class="btn btn-glass" data-action="goto-clients">${icon('users')} My Clients</button>
        </div>
      </div>

      <div class="stat-grid cols-4">
        ${statCard({
          label: 'My Clients',
          value: String(total),
          sub: `Avg ${formatINR(Math.round(avg))} per client`,
          iconName: 'users',
          tone: 'lime'
        })}
        ${statCard({
          label: 'Active Members',
          value: String(active + expiring),
          sub: `${active} active · ${expiring} expiring soon`,
          iconName: 'flame',
          tone: 'cyan'
        })}
        ${statCard({
          label: 'Pending Renewals',
          value: String(pendingRenewals),
          sub: `${expiring} expiring soon · ${expired} expired`,
          iconName: 'clock',
          tone: 'amber'
        })}
        ${statCard({
          label: 'Client Revenue',
          value: formatINR(revenue),
          sub: 'Total payments from your clients',
          iconName: 'wallet',
          tone: 'magenta'
        })}
      </div>

      <div class="dash-grid">
        <div class="dash-card">
          <div class="card-head">
            <div>
              <h3 class="card-title">${icon('clock')} Renewals to follow up</h3>
              <p class="card-sub">Expired or expiring within 5 days.</p>
            </div>
            <button type="button" class="card-link" data-action="goto-clients">My clients ${icon('arrow-right')}</button>
          </div>
          ${attentionMarkup(attention)}
        </div>
        <div class="dash-card">
          <div class="card-head">
            <div>
              <h3 class="card-title cyan">${icon('users')} Roster snapshot</h3>
              <p class="card-sub">Clients sorted by the nearest membership end date.</p>
            </div>
          </div>
          ${rosterMarkup(roster)}
        </div>
      </div>

      <div class="dash-card">
        <div class="card-head">
          <div>
            <h3 class="card-title">${icon('sparkles')} 365 AI Coach</h3>
            <p class="card-sub">Workout, diet and BMI tools.</p>
          </div>
          <button type="button" class="card-link js-goto-ai">Open AI tools ${icon('arrow-right')}</button>
        </div>
        <div class="quick-ai-grid">
          <button type="button" class="quick-ai-card" data-ai-target="workout">
            <span class="bento-icon lime">${icon('dumbbell')}</span>
            <b>Workout Planner</b>
            <span>7-day split tuned to goal, gear and injuries.</span>
          </button>
          <button type="button" class="quick-ai-card" data-ai-target="diet">
            <span class="bento-icon cyan">${icon('leaf')}</span>
            <b>Diet Planner</b>
            <span>Indian + international meals with macros and allergies handled.</span>
          </button>
          <button type="button" class="quick-ai-card" data-ai-target="bmi">
            <span class="bento-icon magenta">${icon('activity')}</span>
            <b>BMI &amp; Progress</b>
            <span>BMI category, healthy range and a weight trend chart.</span>
          </button>
        </div>
      </div>
    `;
  }

  async function loadOverview() {
    const root = el('overviewRoot');
    if (!root) return;
    const seq = ++state.overviewSeq;
    root.innerHTML = `
      <div class="welcome-strip trainer">
        <div>
          <div class="skeleton skeleton-line" style="width: 160px; height: 12px;"></div>
          <div class="skeleton skeleton-line" style="width: 320px; height: 34px; margin-top: 12px;"></div>
          <div class="skeleton skeleton-line" style="width: 420px; max-width: 100%;"></div>
        </div>
      </div>
      <div class="stat-grid cols-4">
        ${Array.from({ length: 4 })
          .map(
            () => `<div class="stat-card"><div class="skeleton skeleton-line" style="width: 60%;"></div><div class="skeleton skeleton-line" style="width: 45%; height: 30px;"></div><div class="skeleton skeleton-line" style="width: 75%;"></div></div>`
          )
          .join('')}
      </div>
      <div class="dash-grid">
        <div class="dash-card"><div class="skeleton skeleton-line" style="width: 40%;"></div><div class="skeleton skeleton-row" style="margin-top:16px;"></div><div class="skeleton skeleton-row"></div><div class="skeleton skeleton-row"></div></div>
        <div class="dash-card"><div class="skeleton skeleton-line" style="width: 40%;"></div><div class="skeleton skeleton-row" style="margin-top:16px;"></div><div class="skeleton skeleton-row"></div><div class="skeleton skeleton-row"></div></div>
      </div>
    `;

    try {
      const data = await window.API.customers();
      if (seq !== state.overviewSeq) return;
      state.clientsCache = Array.isArray(data.customers) ? data.customers : [];
      renderOverview(state.clientsCache);
    } catch (err) {
      if (seq !== state.overviewSeq) return;
      root.innerHTML = `
        <div class="dash-card">
          <div class="empty-state">
            <span class="empty-icon">${icon('alert')}</span>
            <h3>Could not load your overview</h3>
            <p>${escapeHtml(err.message || 'Please try again.')}</p>
            <button type="button" class="btn btn-primary btn-sm" data-action="reload-overview">Try Again</button>
          </div>
        </div>
      `;
    }
  }

  async function onTab(tab) {
    if (tab === 'overview') return loadOverview();
    if (tab === 'clients') return window.Clients.render('clientsRoot', { role: 'trainer' });
    return undefined;
  }

  function init() {
    if (state.initialised) return;
    state.initialised = true;

    const root = el('overviewRoot');
    if (!root) return;

    root.addEventListener('click', async (event) => {
      if (!App.state.user || App.state.user.role !== 'trainer') return;
      const aiBtn = event.target.closest('[data-ai-target]');
      if (aiBtn) {
        const target = aiBtn.getAttribute('data-ai-target');
        await App.switchTab('ai');
        if (window.AI && typeof window.AI.switchTool === 'function') window.AI.switchTool(target);
        return;
      }
      const btn = event.target.closest('[data-action]');
      if (!btn) return;
      const action = btn.getAttribute('data-action');
      if (action === 'add-client') {
        window.Clients.setRole('trainer');
        window.Clients.openNew();
      } else if (action === 'edit-client') {
        window.Clients.setRole('trainer');
        window.Clients.openEdit(btn.dataset.id);
      } else if (action === 'renew-client') {
        window.Clients.setRole('trainer');
        window.Clients.openRenew(btn.dataset.id);
      } else if (action === 'view-client') {
        window.Clients.setRole('trainer');
        window.Clients.openDetail(btn.dataset.id);
      } else if (action === 'goto-clients') App.switchTab('clients');
      else if (action === 'reload-overview') loadOverview();
    });

    document.addEventListener('clients:changed', () => {
      if (!App.state.user || App.state.user.role !== 'trainer') return;
      if (App.state.tab === 'overview') loadOverview();
    });
  }

  window.Trainer = {
    init,
    onTab,
    reloadOverview: loadOverview
  };
})();
