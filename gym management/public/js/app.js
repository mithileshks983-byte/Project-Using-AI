/* ============================================================
   365 FITNESS — Shared UI helpers, landing page, view routing
   Exposes: window.App
   ============================================================ */
(function () {
  'use strict';

  const { escapeHtml, formatINR } = window.API;

  const App = {
    state: {
      user: null,
      tab: null,
      packages: null,
      trainers: null,
      landingReady: false
    }
  };

  /* ── Small helpers ──────────────────────────────────────── */
  App.icon = function icon(name, className = '') {
    const cls = className ? `icon ${className}` : 'icon';
    return `<svg class="${cls}" aria-hidden="true"><use href="#i-${name}"></use></svg>`;
  };

  App.escape = escapeHtml;
  App.formatINR = formatINR;

  App.initials = function initials(name) {
    const parts = String(name || '?')
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    if (!parts.length) return '?';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  };

  App.avatarTone = function avatarTone(id) {
    const tones = ['', ' cyan', ' magenta'];
    return tones[Math.abs(Number(id) || 0) % tones.length];
  };

  App.statusBadge = function statusBadge(status) {
    const map = {
      Active: 'badge-active',
      'Expiring Soon': 'badge-warn',
      Expired: 'badge-danger'
    };
    const cls = map[status] || 'badge-neutral';
    return `<span class="badge ${cls}"><span class="badge-dot"></span>${escapeHtml(status || '—')}</span>`;
  };

  App.paymentBadge = function paymentBadge(type) {
    const map = { New: 'badge-new', Renewal: 'badge-renewal', Upgrade: 'badge-upgrade', Other: 'badge-neutral' };
    return `<span class="badge ${map[type] || 'badge-neutral'}">${escapeHtml(type || 'Other')}</span>`;
  };

  App.trainerStatusBadge = function trainerStatusBadge(status) {
    const map = { approved: 'badge-approved', pending: 'badge-pending', rejected: 'badge-rejected' };
    const labels = { approved: 'Approved', pending: 'Pending', rejected: 'Rejected' };
    return `<span class="badge ${map[status] || 'badge-neutral'}"><span class="badge-dot"></span>${labels[status] || escapeHtml(status || '—')}</span>`;
  };

  App.daysLeftLabel = function daysLeftLabel(days) {
    const d = Number(days);
    if (!Number.isFinite(d)) return '';
    if (d < 0) return `${Math.abs(d)} day${Math.abs(d) === 1 ? '' : 's'} overdue`;
    if (d === 0) return 'Expires today';
    if (d === 1) return '1 day left';
    return `${d} days left`;
  };

  App.customerAvatar = function customerAvatar(customer, extraClass = '') {
    const cls = `client-avatar${App.avatarTone(customer.id)}${extraClass ? ' ' + extraClass : ''}`;
    if (customer.photo_path) {
      return `<span class="${cls}"><img src="${escapeHtml(customer.photo_path)}" alt="Photo of ${escapeHtml(customer.full_name)}" loading="lazy"></span>`;
    }
    return `<span class="${cls}" aria-hidden="true">${escapeHtml(App.initials(customer.full_name))}</span>`;
  };

  App.formatDate = function formatDate(value, short = false) {
    if (!value) return '—';
    const raw = String(value);
    const datePart = /^\d{4}-\d{2}-\d{2}/.test(raw) ? raw.slice(0, 10) : null;
    if (!datePart) return escapeHtml(raw);
    const date = new Date(`${datePart}T00:00:00Z`);
    if (Number.isNaN(date.getTime())) return escapeHtml(raw);
    return date.toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: short ? undefined : 'numeric',
      timeZone: 'UTC'
    });
  };

  App.formatDateTime = function formatDateTime(value) {
    if (!value) return '—';
    const raw = String(value);
    const date = new Date(raw.includes('T') ? raw : raw.replace(' ', 'T'));
    if (Number.isNaN(date.getTime())) return escapeHtml(raw);
    return date.toLocaleString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit'
    });
  };

  App.todayISO = function todayISO() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  };

  /** Client-side preview of membership end date (matches server: start + duration_days). */
  App.addDays = function addDays(dateString, days) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateString)) return '';
    const [y, m, d] = dateString.split('-').map(Number);
    const date = new Date(Date.UTC(y, m - 1, d) + Number(days) * 86400000);
    return date.toISOString().slice(0, 10);
  };

  /** Normalise an Indian phone number to the wa.me format (91XXXXXXXXXX). */
  App.whatsappNumber = function whatsappNumber(phone) {
    let digits = String(phone || '').replace(/\D/g, '');
    if (digits.length === 10) digits = `91${digits}`;
    else if (digits.length === 11 && digits.startsWith('0')) digits = `91${digits.slice(1)}`;
    else if (digits.startsWith('91') && digits.length > 12) digits = digits.slice(0, 12);
    return digits;
  };

  App.whatsappUrl = function whatsappUrl(phone, message = '') {
    const number = App.whatsappNumber(phone);
    if (!number) return '';
    return `https://wa.me/${number}${message ? `?text=${encodeURIComponent(message)}` : ''}`;
  };

  App.renewalReminderMessage = function renewalReminderMessage(customer = {}) {
    const first = String(customer.full_name || 'there').trim().split(/\s+/)[0] || 'there';
    const plan = customer.package_name ? `${customer.package_name} ` : '';
    const end = App.formatDate(customer.end_date);
    const days = Number(customer.days_left);
    if (customer.status === 'Expired' || days < 0) {
      return `Hi ${first}, your 365 FITNESS ${plan}membership expired on ${end}. Renew today and keep your 365-day streak going! \u2014 365 FITNESS`;
    }
    if (days === 0) {
      return `Hi ${first}, your 365 FITNESS ${plan}membership expires today (${end}). Renew now to keep your access uninterrupted. \u2014 365 FITNESS`;
    }
    return `Hi ${first}, a quick reminder from 365 FITNESS: your ${plan}membership ends on ${end} (${App.daysLeftLabel(days)}). Reply here or visit us to renew. \u2014 365 FITNESS`;
  };

  /** How far through the current membership cycle the client is. */
  App.membershipProgress = function membershipProgress(customer = {}, todayIso) {
    const dayMs = 86400000;
    const start = Date.parse(`${String(customer.start_date || '').slice(0, 10)}T00:00:00Z`);
    const end = Date.parse(`${String(customer.end_date || '').slice(0, 10)}T00:00:00Z`);
    const today = Date.parse(`${String(todayIso || App.todayISO()).slice(0, 10)}T00:00:00Z`);
    const valid = Number.isFinite(start) && Number.isFinite(end) && end > start;
    const total = valid ? Math.max(1, Math.round((end - start) / dayMs)) : 0;
    let elapsed = valid && Number.isFinite(today) ? Math.round((today - start) / dayMs) : 0;
    elapsed = Math.max(0, Math.min(total, elapsed));
    const percent = total ? Math.max(0, Math.min(100, Math.round((elapsed / total) * 100))) : 0;
    return { total, elapsed, percent, remaining: Math.max(0, total - elapsed) };
  };

  /* ── Toasts ─────────────────────────────────────────────── */
  App.toast = function toast(message, type = 'info', timeout = 4200) {
    const stack = document.getElementById('toastStack');
    if (!stack) return;
    const icons = { success: 'check', error: 'alert', info: 'info' };
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.setAttribute('role', type === 'error' ? 'alert' : 'status');
    el.innerHTML = `
      <span class="toast-icon">${App.icon(icons[type] || 'info')}</span>
      <span class="toast-msg">${escapeHtml(message)}</span>
      <button type="button" class="toast-close" aria-label="Dismiss notification">${App.icon('x')}</button>
    `;
    const remove = () => {
      if (!el.isConnected) return;
      el.classList.add('is-leaving');
      setTimeout(() => el.remove(), 240);
    };
    el.querySelector('.toast-close').addEventListener('click', remove);
    stack.appendChild(el);
    if (timeout > 0) setTimeout(remove, timeout);
  };

  /* ── Modals ─────────────────────────────────────────────── */
  App.openModal = function openModal(id) {
    const el = typeof id === 'string' ? document.getElementById(id) : id;
    if (!el) return;
    el.hidden = false;
    el.setAttribute('aria-hidden', 'false');
    document.body.classList.add('modal-open');
    const focusTarget = el.querySelector('[autofocus], input:not([type="hidden"]):not([disabled]), select, textarea, button');
    if (focusTarget) setTimeout(() => focusTarget.focus({ preventScroll: true }), 60);
  };

  App.closeModal = function closeModal(id) {
    const el = typeof id === 'string' ? document.getElementById(id) : id;
    if (!el || el.hidden) return;
    el.hidden = true;
    el.setAttribute('aria-hidden', 'true');
    const stillOpen = document.querySelector('.modal:not([hidden])');
    if (!stillOpen) document.body.classList.remove('modal-open');
    document.dispatchEvent(new CustomEvent('modal:closed', { detail: { id: el.id } }));
  };

  App.confirm = function confirmDialog(options = {}) {
    const {
      title = 'Are you sure?',
      message = '',
      confirmText = 'Confirm',
      cancelText = 'Cancel',
      danger = false
    } = options;

    return new Promise((resolve) => {
      const root = document.getElementById('confirmModal');
      if (!root) return resolve(window.confirm(message || title));

      root.innerHTML = `
        <div class="modal-backdrop" data-confirm-action="cancel"></div>
        <div class="modal-dialog modal-sm" role="alertdialog" aria-modal="true" aria-labelledby="confirmTitle">
          <div class="confirm-dialog">
            <span class="confirm-icon${danger ? ' danger' : ''}">${App.icon(danger ? 'alert' : 'info')}</span>
            <h3 class="confirm-title" id="confirmTitle">${escapeHtml(title)}</h3>
            <p class="confirm-message">${escapeHtml(message)}</p>
            <div class="confirm-actions">
              <button type="button" class="btn btn-glass" data-confirm-action="cancel">${escapeHtml(cancelText)}</button>
              <button type="button" class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-confirm-action="ok">${escapeHtml(confirmText)}</button>
            </div>
          </div>
        </div>
      `;

      let settled = false;
      const finish = (value) => {
        if (settled) return;
        settled = true;
        root.removeEventListener('click', onClick);
        document.removeEventListener('modal:closed', onClosed);
        if (!root.hidden) App.closeModal(root);
        resolve(value);
      };
      const onClick = (event) => {
        const btn = event.target.closest('[data-confirm-action]');
        if (!btn) return;
        finish(btn.getAttribute('data-confirm-action') === 'ok');
      };
      const onClosed = (event) => {
        if (event.detail && event.detail.id === 'confirmModal') finish(false);
      };

      root.addEventListener('click', onClick);
      document.addEventListener('modal:closed', onClosed);
      App.openModal(root);
      const okBtn = root.querySelector('[data-confirm-action="ok"]');
      if (okBtn) setTimeout(() => okBtn.focus({ preventScroll: true }), 60);
    });
  };

  /* ── File download helper ───────────────────────────────── */
  App.download = function download(filename, content, mime = 'text/plain;charset=utf-8') {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  };

  App.setButtonLoading = function setButtonLoading(btn, loading) {
    if (!btn) return;
    if (loading) {
      if (!btn.dataset.originalHtml) btn.dataset.originalHtml = btn.innerHTML;
      btn.classList.add('is-loading');
      btn.disabled = true;
    } else {
      btn.classList.remove('is-loading');
      btn.disabled = false;
      if (btn.dataset.originalHtml) {
        btn.innerHTML = btn.dataset.originalHtml;
        delete btn.dataset.originalHtml;
      }
    }
  };

  /* ── View switching ─────────────────────────────────────── */
  App.showView = function showView(view) {
    const landing = document.getElementById('landingView');
    const dashboard = document.getElementById('dashboardView');
    if (!landing || !dashboard) return;
    const showDash = view === 'dashboard';
    landing.hidden = showDash;
    dashboard.hidden = !showDash;
    document.body.classList.toggle('in-dashboard', showDash);
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  App.TRAINER_TABS = ['overview', 'clients', 'ai'];

  App.switchTab = async function switchTab(tab) {
    const user = App.state.user;
    if (!user) return;
    if (user.role === 'trainer' && !App.TRAINER_TABS.includes(tab)) tab = 'overview';

    const panel = document.querySelector(`.dash-panel[data-panel="${tab}"]`);
    if (!panel) return;

    document.querySelectorAll('.dash-panel').forEach((el) => {
      el.hidden = el.dataset.panel !== tab;
    });
    document.querySelectorAll('.dash-nav-btn').forEach((btn) => {
      const active = btn.dataset.tab === tab;
      btn.classList.toggle('is-active', active);
      if (active) btn.setAttribute('aria-current', 'page');
      else btn.removeAttribute('aria-current');
    });

    App.state.tab = tab;
    App.closeMobileNav();

    const module = user.role === 'owner' ? window.Owner : window.Trainer;
    if (module && typeof module.onTab === 'function') {
      try {
        await module.onTab(tab);
      } catch (err) {
        App.toast(err.message || 'Could not load that section.', 'error');
      }
    }
  };

  App.closeMobileNav = function closeMobileNav() {
    const nav = document.getElementById('siteNav');
    const toggle = document.getElementById('navToggle');
    if (nav) nav.classList.remove('is-open');
    if (toggle) {
      toggle.setAttribute('aria-expanded', 'false');
      toggle.setAttribute('aria-label', 'Open menu');
    }
  };

  /* ── Landing page ───────────────────────────────────────── */
  const FALLBACK_PACKAGES = [
    { id: 1, name: 'Monthly', duration_days: 30, price: 1800, description: '30-day full gym access' },
    { id: 2, name: '3 Months', duration_days: 90, price: 4000, description: '90-day full gym access' },
    { id: 3, name: '6 Months', duration_days: 180, price: 6500, description: '180-day full gym access' },
    { id: 4, name: 'Yearly', duration_days: 365, price: 9500, description: '365-day full gym access' },
    { id: 5, name: 'Personal Training 1 Month', duration_days: 30, price: 5000, description: '1-on-1 personal training for 30 days' },
    { id: 6, name: 'Personal Training 3 Months', duration_days: 90, price: 15000, description: '1-on-1 personal training for 90 days' }
  ];

  const PLAN_FEATURES = [
    ['Full gym floor access', 'Strength & cardio zones', 'Trainer-guided onboarding', 'Monthly progress check-in'],
    ['Everything in Monthly', '90 days of consistency', 'Quarterly progress review', 'Priority batch timings'],
    ['Everything in 3 Months', 'Half-year transformation focus', 'Bi-weekly progress check-ins', 'AI workout & diet plan via your trainer'],
    ['Full year of unlimited access', 'Best value per month', 'Seasonal fitness assessments', '365-day consistency club'],
    ['Everything in standard access', 'Dedicated personal trainer', 'Custom workout & diet plan', 'Weekly progress review'],
    ['Everything in 1 Month PT', '90-day transformation roadmap', 'Form coaching every session', 'Bi-weekly measurements & reviews']
  ];

  const PLAN_ICONS = ['calendar', 'calendar', 'flame', 'star', 'target', 'target'];
  const PLAN_TONES = ['', 'cyan', 'lime', 'lime', 'magenta', 'magenta'];

  function renderPlanCard(pkg, index, baseMonthly, total) {
    const name = String(pkg.name || 'Plan');
    const isPT = /personal\s*training/i.test(name);
    const duration = Number(pkg.duration_days) || 30;
    const price = Number(pkg.price) || 0;
    const months = duration / 30;
    const monthlyEquiv = Math.round(price / months);
    const featured = /6\s*months/i.test(name) || (duration === 180 && !isPT);

    let title = name;
    let durationLabel = `${duration} days`;
    if (isPT) {
      title = 'Personal Training';
      const suffix = name.replace(/^personal\s*training\s*/i, '').trim();
      durationLabel = `${suffix || `${Math.round(months)} Month`} · ${duration} days`;
    }

    let perLine;
    if (isPT) {
      perLine = `1-on-1 coaching · ${duration} days`;
    } else {
      const save = baseMonthly > 0 ? Math.round((1 - monthlyEquiv / baseMonthly) * 100) : 0;
      perLine = `${formatINR(monthlyEquiv)} / month${months > 1 && save > 0 ? ` · save ${save}%` : ' · flexible start'}`;
    }

    const features =
      PLAN_FEATURES[index % PLAN_FEATURES.length] ||
      ['Full gym access', 'Expert guidance', 'Progress tracking', 'AI-powered plans'];
    const icon = PLAN_ICONS[index % PLAN_ICONS.length] || 'calendar';
    const tone = PLAN_TONES[index % PLAN_TONES.length] || '';
    const ctaClass = featured ? 'btn-primary' : 'btn-outline';
    const ctaText = isPT ? 'Train 1-on-1' : 'Join at the gym';
    const delay = ['', ' delay-1', ' delay-2', '', ' delay-1', ' delay-2'][index % 6] || '';

    return `
      <article class="plan-card glass reveal${featured ? ' featured' : ''}${isPT ? ' plan-pt' : ''}${delay}">
        ${featured ? '<span class="plan-ribbon">Most Popular</span>' : ''}
        <div class="plan-head">
          <div>
            <h3>${escapeHtml(title)}</h3>
            <span class="plan-duration">${escapeHtml(durationLabel)}</span>
          </div>
          <span class="plan-icon ${tone}">${App.icon(icon)}</span>
        </div>
        <div class="plan-price"><span class="rupee">₹</span>${price.toLocaleString('en-IN')}</div>
        <p class="plan-per">${escapeHtml(perLine)}</p>
        <ul class="plan-features">
          ${features.map((f) => `<li>${App.icon('check')} ${escapeHtml(f)}</li>`).join('')}
        </ul>
        <a href="#location" class="btn ${ctaClass} btn-block">${ctaText}</a>
      </article>
    `;
  }

  App.renderPlans = function renderPlans(packages) {
    const grid = document.getElementById('plansGrid');
    if (!grid) return;
    const list = Array.isArray(packages) && packages.length ? packages : FALLBACK_PACKAGES;
    const monthly = list.find((p) => /^monthly$/i.test(String(p.name).trim()));
    const baseMonthly = monthly ? Number(monthly.price) : 1800;
    grid.innerHTML = list.map((pkg, i) => renderPlanCard(pkg, i, baseMonthly, list.length)).join('');
    // Newly inserted cards should reveal immediately if in view.
    grid.querySelectorAll('.reveal').forEach((el) => observeReveal(el));
  };

  async function loadLandingPackages() {
    try {
      const data = await window.API.packages();
      if (data && Array.isArray(data.packages) && data.packages.length) {
        App.state.packages = data.packages;
        App.renderPlans(data.packages);
      }
    } catch {
      // Static fallback plans from index.html remain visible.
    }
  }

  function animateNumber(el, target) {
    const end = Math.max(0, Number(target) || 0);
    const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduceMotion || end > 100000) {
      el.textContent = end.toLocaleString('en-IN');
      return;
    }
    const duration = 950;
    const start = performance.now();
    const from = 0;
    const step = (now) => {
      const progress = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      el.textContent = Math.round(from + (end - from) * eased).toLocaleString('en-IN');
      if (progress < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  async function loadPublicStats() {
    try {
      const stats = await window.API.publicStats();
      const values = {
        members: Math.max(0, Number(stats.members) || 0),
        trainers: Math.max(0, Number(stats.trainers) || 0),
        days: Math.max(1, Number(stats.days) || 365)
      };
      document.querySelectorAll('[data-stat]').forEach((el) => {
        const key = el.getAttribute('data-stat');
        if (key in values) animateNumber(el, values[key]);
      });
    } catch {
      /* keep server-rendered fallback values (1 / 1 / 365) */
    }
  }

  let revealObserver = null;
  function observeReveal(el) {
    if (!el || el.classList.contains('is-visible')) return;
    if (!('IntersectionObserver' in window)) {
      el.classList.add('is-visible');
      return;
    }
    if (!revealObserver) {
      revealObserver = new IntersectionObserver(
        (entries, observer) => {
          entries.forEach((entry) => {
            if (entry.isIntersecting) {
              entry.target.classList.add('is-visible');
              observer.unobserve(entry.target);
            }
          });
        },
        { threshold: 0.08, rootMargin: '0px 0px -30px 0px' }
      );
    }
    revealObserver.observe(el);
  }

  function initReveal() {
    const items = document.querySelectorAll('#landingView .reveal');
    if (!('IntersectionObserver' in window)) {
      items.forEach((el) => el.classList.add('is-visible'));
      return;
    }
    items.forEach(observeReveal);
  }

  function initHeader() {
    const header = document.getElementById('siteHeader');
    const toggle = document.getElementById('navToggle');
    const nav = document.getElementById('siteNav');
    if (!header) return;

    const onScroll = () => header.classList.toggle('scrolled', window.scrollY > 16);
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();

    if (toggle && nav) {
      toggle.addEventListener('click', (event) => {
        event.stopPropagation();
        const open = nav.classList.toggle('is-open');
        toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
        toggle.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
      });
      nav.querySelectorAll('a').forEach((link) => link.addEventListener('click', App.closeMobileNav));
      document.addEventListener('click', (event) => {
        if (!nav.classList.contains('is-open')) return;
        if (!nav.contains(event.target) && !toggle.contains(event.target)) App.closeMobileNav();
      });
    }

    // Highlight the nav link for the section currently in view.
    const links = Array.from(document.querySelectorAll('.nav-link'));
    const sections = links
      .map((link) => document.querySelector(link.getAttribute('href')))
      .filter(Boolean);
    if (sections.length && 'IntersectionObserver' in window) {
      const spy = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (!entry.isIntersecting) return;
            links.forEach((link) => {
              link.classList.toggle('is-active', link.getAttribute('href') === `#${entry.target.id}`);
            });
          });
        },
        { rootMargin: '-45% 0px -50% 0px', threshold: 0 }
      );
      sections.forEach((section) => spy.observe(section));
    }
  }

  App.initLanding = function initLanding() {
    const year = document.getElementById('yearNow');
    if (year) year.textContent = String(new Date().getFullYear());
    initHeader();
    initReveal();
    loadPublicStats();
    loadLandingPackages();
    App.state.landingReady = true;
  };

  /* ── Global modal / nav bindings ────────────────────────── */
  document.addEventListener('click', (event) => {
    const closer = event.target.closest('[data-close-modal]');
    if (closer) App.closeModal(closer.getAttribute('data-close-modal'));
  });

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    const open = Array.from(document.querySelectorAll('.modal:not([hidden])'));
    if (open.length) App.closeModal(open[open.length - 1].id);
  });

  document.addEventListener('click', (event) => {
    const navBtn = event.target.closest('.dash-nav-btn');
    if (navBtn && navBtn.dataset.tab) App.switchTab(navBtn.dataset.tab);
    const aiBtn = event.target.closest('.js-goto-ai');
    if (aiBtn) App.switchTab('ai');
  });

  /* ── Boot ───────────────────────────────────────────────── */
  document.addEventListener('DOMContentLoaded', () => {
    App.initLanding();
    ['Clients', 'AI', 'Owner', 'Trainer', 'Auth'].forEach((name) => {
      const mod = window[name];
      if (mod && typeof mod.init === 'function') {
        try {
          mod.init();
        } catch (err) {
          console.error(`[init] ${name} failed:`, err);
        }
      }
    });
  });

  window.App = App;
})();
