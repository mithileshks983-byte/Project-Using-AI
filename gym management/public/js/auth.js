/* ============================================================
   365 FITNESS — Authentication (Owner + Trainer only)
   No customer login or customer portal exists by design.
   Exposes: window.Auth
   ============================================================ */
(function () {
  'use strict';

  const App = window.App;
  const API = window.API;

  const state = {
    authRole: 'owner',
    recoveryRole: 'owner',
    recoveryIdentifier: '',
    unauthorizedOpen: false,
    initialised: false
  };

  function el(id) {
    return document.getElementById(id);
  }

  function setHidden(node, hidden) {
    if (node) node.hidden = hidden;
  }

  function showError(node, message) {
    if (!node) return;
    node.textContent = message || '';
    node.hidden = !message;
  }

  function formErrorNode(form) {
    return form ? form.querySelector('[data-form-error]') : null;
  }

  /* ── Session / dashboard chrome ─────────────────────────── */
  function updateUserChrome(user) {
    const role = user.role;
    const roleLabel = role === 'owner' ? 'Owner' : 'Trainer';
    const dashRoleBadge = el('dashRoleBadge');
    if (dashRoleBadge) dashRoleBadge.textContent = role === 'owner' ? 'Owner Dashboard' : 'Trainer Dashboard';

    const initials = App.initials(user.name);
    const tone = role === 'trainer' ? ' cyan' : '';
    const topAvatar = el('dashUserAvatar');
    const sideAvatar = el('sideAvatar');
    if (topAvatar) {
      topAvatar.textContent = initials;
      topAvatar.className = `avatar avatar-sm${tone}`;
    }
    if (sideAvatar) {
      sideAvatar.textContent = initials;
      sideAvatar.className = `avatar avatar-lg${tone}`;
    }

    const meta = role === 'owner' ? user.email : [user.employee_id, user.email || user.phone].filter(Boolean).join(' · ');
    const setText = (id, value) => {
      const node = el(id);
      if (node) node.textContent = value;
    };
    setText('dashUserName', user.name || roleLabel);
    setText('dashUserMeta', meta || roleLabel);
    setText('sideName', user.name || roleLabel);
    setText('sideRole', roleLabel);
    setText('sideMeta', meta || '');

    setHidden(el('ownerNav'), role !== 'owner');
    setHidden(el('trainerNav'), role !== 'trainer');
  }

  async function applyUser(user, options = {}) {
    state.unauthorizedOpen = false;
    App.state.user = user;
    if (window.Clients && typeof window.Clients.setRole === 'function') window.Clients.setRole(user.role);
    updateUserChrome(user);
    App.showView('dashboard');
    if (window.AI && typeof window.AI.onUserChanged === 'function') window.AI.onUserChanged();
    if (options.tab) {
      await App.switchTab(options.tab);
    } else {
      await App.switchTab('overview');
    }
  }

  function showLanding() {
    App.state.user = null;
    App.state.tab = null;
    App.showView('landing');
    App.closeMobileNav();
  }

  async function logout(options = {}) {
    const hadUser = Boolean(App.state.user);
    API.clearSession();
    state.unauthorizedOpen = false;
    showLanding();
    if (window.AI && typeof window.AI.onUserChanged === 'function') window.AI.onUserChanged();
    if (!options.silent && hadUser) App.toast('You have been logged out.', 'success', 3000);
  }

  function handleUnauthorized() {
    if (state.unauthorizedOpen) return;
    const hadUser = Boolean(App.state.user);
    state.unauthorizedOpen = true;
    API.clearSession();
    const previousRole = App.state.user ? App.state.user.role : state.authRole;
    showLanding();
    if (window.AI && typeof window.AI.onUserChanged === 'function') window.AI.onUserChanged();
    if (hadUser) {
      App.toast('Your session has expired. Please log in again.', 'error', 5000);
      openAuth(previousRole);
    }
  }

  async function handleLogin(role, payload, form) {
    const errorEl = formErrorNode(form);
    showError(errorEl, '');
    const submitBtn = form.querySelector('button[type="submit"]');
    App.setButtonLoading(submitBtn, true);
    try {
      const result = role === 'owner'
        ? await API.loginOwner(payload.email, payload.password)
        : await API.loginTrainer(payload.employee_id, payload.password);
      if (!result || !result.token || !result.user) throw new Error('Unexpected response from the server. Please try again.');
      API.setSession(result.token, result.user);
      App.closeModal('authModal');
      form.reset();
      await applyUser(result.user);
      App.toast(`Welcome back, ${String(result.user.name || '').split(/\s+/)[0] || (role === 'owner' ? 'Owner' : 'Trainer')}!`, 'success', 3200);
    } catch (err) {
      showError(errorEl, err.message || 'Login failed. Please check your details and try again.');
    } finally {
      App.setButtonLoading(submitBtn, false);
    }
  }

  function resetPasswordVisibility(form) {
    if (!form) return;
    form.querySelectorAll('input[type="text"][autocomplete="current-password"], input[type="text"][autocomplete="new-password"]').forEach((input) => {
      input.type = 'password';
    });
    form.querySelectorAll('[data-pw-toggle]').forEach((btn) => {
      btn.setAttribute('aria-label', 'Show password');
      const use = btn.querySelector('use');
      if (use) use.setAttribute('href', '#i-eye');
    });
  }

  /* ── Auth modal ─────────────────────────────────────────── */
  function setAuthRole(role) {
    state.authRole = role === 'trainer' ? 'trainer' : 'owner';
    document.querySelectorAll('[data-auth-role]').forEach((tab) => {
      const active = tab.getAttribute('data-auth-role') === state.authRole;
      tab.classList.toggle('is-active', active);
      tab.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    const ownerForm = el('ownerLoginForm');
    const trainerForm = el('trainerLoginForm');
    setHidden(ownerForm, state.authRole !== 'owner');
    setHidden(trainerForm, state.authRole !== 'trainer');
    if (ownerForm) {
      showError(formErrorNode(ownerForm), '');
      resetPasswordVisibility(ownerForm);
    }
    if (trainerForm) {
      showError(formErrorNode(trainerForm), '');
      resetPasswordVisibility(trainerForm);
    }
  }

  function showAuthView(view) {
    setHidden(el('authMain'), view !== 'main');
    setHidden(el('authRecovery'), view !== 'recovery');
  }

  function openAuth(role = 'owner') {
    showAuthView('main');
    setAuthRole(role);
    App.openModal('authModal');
    const target = state.authRole === 'owner' ? el('ownerEmail') : el('trainerEmployeeId');
    if (target) setTimeout(() => target.focus({ preventScroll: true }), 80);
  }

  /* ── Password show/hide ─────────────────────────────────── */
  function togglePassword(btn) {
    const wrap = btn.closest('.input-icon-wrap');
    const input = wrap ? wrap.querySelector('input') : null;
    if (!input) return;
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    btn.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
    const use = btn.querySelector('use');
    if (use) use.setAttribute('href', show ? '#i-eye-off' : '#i-eye');
  }

  /* ── Forgot / reset password ────────────────────────────── */
  function setRecoveryRole(role) {
    state.recoveryRole = role === 'trainer' ? 'trainer' : 'owner';
    document.querySelectorAll('[data-forgot-role]').forEach((tab) => {
      const active = tab.getAttribute('data-forgot-role') === state.recoveryRole;
      tab.classList.toggle('is-active', active);
      tab.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    const label = el('forgotIdentifierLabel');
    const input = el('forgotIdentifier');
    if (state.recoveryRole === 'owner') {
      if (label) label.textContent = 'Owner email';
      if (input) {
        input.type = 'email';
        input.placeholder = 'owner@365fitness.com';
        input.setAttribute('autocomplete', 'email');
      }
    } else {
      if (label) label.textContent = 'Employee ID or email';
      if (input) {
        input.type = 'text';
        input.placeholder = 'e.g. EMP001';
        input.setAttribute('autocomplete', 'username');
      }
    }
    showError(el('forgotError'), '');
  }

  function resetRecoveryView(role) {
    showAuthView('recovery');
    setHidden(el('forgotStep'), false);
    setHidden(el('resetStep'), true);
    setHidden(el('recoverySuccess'), true);
    setHidden(el('devCodeBox'), true);
    showError(el('forgotError'), '');
    showError(el('resetError'), '');
    const forgotForm = el('forgotRequestForm');
    const resetForm = el('resetPasswordForm');
    if (forgotForm) forgotForm.reset();
    if (resetForm) resetForm.reset();
    setRecoveryRole(role || state.authRole);
    state.recoveryIdentifier = '';
  }

  function openRecovery(role) {
    resetRecoveryView(role);
    const target = el('forgotIdentifier');
    if (target) setTimeout(() => target.focus({ preventScroll: true }), 80);
  }

  function backToLogin() {
    showAuthView('main');
    showError(el('forgotError'), '');
    showError(el('resetError'), '');
    // Pre-fill the identifier that just completed a reset, if any.
    if (state.recoveryIdentifier) {
      if (state.recoveryRole === 'owner') {
        const email = el('ownerEmail');
        if (email) email.value = state.recoveryIdentifier;
      } else {
        const emp = el('trainerEmployeeId');
        if (emp) emp.value = state.recoveryIdentifier;
      }
    }
    setAuthRole(state.recoveryRole);
  }

  async function handleForgotSubmit(event) {
    event.preventDefault();
    const errorEl = el('forgotError');
    showError(errorEl, '');
    const input = el('forgotIdentifier');
    const identifier = input ? input.value.trim() : '';
    if (!identifier) {
      showError(errorEl, state.recoveryRole === 'owner' ? 'Enter your owner email address.' : 'Enter your Employee ID or email address.');
      if (input) input.focus();
      return;
    }
    if (state.recoveryRole === 'owner' && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(identifier)) {
      showError(errorEl, 'Enter a valid email address.');
      if (input) input.focus();
      return;
    }

    const btn = el('forgotSubmitBtn');
    App.setButtonLoading(btn, true);
    try {
      const res = await API.forgotPassword(state.recoveryRole, identifier);
      state.recoveryIdentifier = identifier;

      const roleLabel = state.recoveryRole === 'owner' ? 'Owner' : 'Trainer';
      const info = el('resetInfo');
      if (info) {
        info.textContent = `${res.message || 'If an account matches those details, a 6-digit reset code has been sent.'} Enter it below for the ${roleLabel} account “${identifier}”.`;
      }

      const devBox = el('devCodeBox');
      if (res.dev_code) {
        const valueEl = el('devCodeValue');
        const noteEl = el('devCodeNote');
        if (valueEl) valueEl.textContent = res.dev_code;
        if (noteEl) noteEl.textContent = res.dev_note || 'No delivery provider is configured, so this code is shown for local testing only.';
        setHidden(devBox, false);
      } else {
        setHidden(devBox, true);
      }

      setHidden(el('forgotStep'), true);
      setHidden(el('resetStep'), false);
      setHidden(el('recoverySuccess'), true);
      const resetForm = el('resetPasswordForm');
      if (resetForm) resetForm.reset();
      showError(el('resetError'), '');
      const codeInput = el('resetCode');
      if (codeInput) setTimeout(() => codeInput.focus({ preventScroll: true }), 80);
    } catch (err) {
      showError(errorEl, err.message || 'Could not send a reset code. Please try again.');
    } finally {
      App.setButtonLoading(btn, false);
    }
  }

  async function handleResetSubmit(event) {
    event.preventDefault();
    const errorEl = el('resetError');
    showError(errorEl, '');
    const code = (el('resetCode') ? el('resetCode').value : '').trim();
    const newPassword = el('resetNewPassword') ? el('resetNewPassword').value : '';
    const confirmPassword = el('resetConfirmPassword') ? el('resetConfirmPassword').value : '';

    if (!/^\d{6}$/.test(code)) {
      showError(errorEl, 'Enter the 6-digit reset code.');
      return;
    }
    if (newPassword.length < 6) {
      showError(errorEl, 'New password must be at least 6 characters.');
      return;
    }
    if (newPassword.length > 72) {
      showError(errorEl, 'New password must be at most 72 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      showError(errorEl, 'Passwords do not match. Please type the same password twice.');
      return;
    }
    if (!state.recoveryIdentifier) {
      showError(errorEl, 'Request a new reset code to continue.');
      return;
    }

    const btn = el('resetSubmitBtn');
    App.setButtonLoading(btn, true);
    try {
      await API.resetPassword({
        role: state.recoveryRole,
        identifier: state.recoveryIdentifier,
        code,
        new_password: newPassword
      });
      setHidden(el('forgotStep'), true);
      setHidden(el('resetStep'), true);
      setHidden(el('recoverySuccess'), false);
      const text = el('recoverySuccessText');
      if (text) {
        text.textContent = `Your ${state.recoveryRole === 'owner' ? 'Owner' : 'Trainer'} password has been updated. Log in with your new password.`;
      }
      const resetForm = el('resetPasswordForm');
      if (resetForm) resetForm.reset();
    } catch (err) {
      showError(errorEl, err.message || 'Could not reset your password. Please try again.');
    } finally {
      App.setButtonLoading(btn, false);
    }
  }

  /* ── Session restore ────────────────────────────────────── */
  async function restoreSession() {
    const token = API.getToken();
    if (!token) return;

    const stored = API.getStoredUser();
    if (stored && (stored.role === 'owner' || stored.role === 'trainer')) {
      // Optimistic render so a refresh lands straight on the dashboard.
      App.state.user = stored;
      if (window.Clients && typeof window.Clients.setRole === 'function') window.Clients.setRole(stored.role);
      updateUserChrome(stored);
      App.showView('dashboard');
      if (window.AI && typeof window.AI.onUserChanged === 'function') window.AI.onUserChanged();
      App.switchTab('overview').catch(() => {});
    }

    try {
      const data = await API.me();
      const user = data && data.user;
      if (!user || (user.role !== 'owner' && user.role !== 'trainer')) {
        throw Object.assign(new Error('Invalid session.'), { status: 401 });
      }
      if (user.role === 'trainer' && user.status && user.status !== 'approved') {
        API.clearSession();
        showLanding();
        App.toast('Your trainer account is not approved. Contact the Owner for access.', 'error', 5500);
        openAuth('trainer');
        return;
      }
      API.setSession(token, user);
      const changed =
        !stored ||
        stored.role !== user.role ||
        stored.id !== user.id ||
        stored.name !== user.name ||
        stored.status !== user.status;
      if (changed) {
        await applyUser(user);
      } else {
        App.state.user = user;
        state.unauthorizedOpen = false;
        updateUserChrome(user);
      }
    } catch (err) {
      // A 401 already triggered the global handler; for any other failure fall back to the landing page.
      if (err && err.status === 401) {
        if (!state.unauthorizedOpen) {
          API.clearSession();
          showLanding();
        }
      } else {
        // Network hiccup: keep the optimistic dashboard if we had a stored user, otherwise stay on landing.
        if (!App.state.user) showLanding();
      }
    }
  }

  /* ── Init / events ──────────────────────────────────────── */
  function init() {
    if (state.initialised) return;
    state.initialised = true;

    // Open auth modal from any landing CTA.
    document.addEventListener('click', (event) => {
      const opener = event.target.closest('.js-open-auth');
      if (opener) openAuth(opener.getAttribute('data-role') || 'owner');
    });

    // Owner / Trainer login tabs.
    document.querySelectorAll('[data-auth-role]').forEach((tab) => {
      tab.addEventListener('click', () => setAuthRole(tab.getAttribute('data-auth-role')));
    });

    // Password visibility toggles (delegated so modal forms always work).
    document.addEventListener('click', (event) => {
      const toggle = event.target.closest('[data-pw-toggle]');
      if (toggle) togglePassword(toggle);
    });

    // Login forms.
    const ownerForm = el('ownerLoginForm');
    if (ownerForm) {
      ownerForm.addEventListener('submit', (event) => {
        event.preventDefault();
        const email = (el('ownerEmail') ? el('ownerEmail').value : '').trim();
        const password = el('ownerPassword') ? el('ownerPassword').value : '';
        if (!email || !password) {
          showError(formErrorNode(ownerForm), 'Enter your email and password.');
          return;
        }
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
          showError(formErrorNode(ownerForm), 'Enter a valid email address.');
          return;
        }
        handleLogin('owner', { email, password }, ownerForm);
      });
    }

    const trainerForm = el('trainerLoginForm');
    if (trainerForm) {
      trainerForm.addEventListener('submit', (event) => {
        event.preventDefault();
        const empInput = el('trainerEmployeeId');
        const employee_id = (empInput ? empInput.value : '').trim().toUpperCase();
        if (empInput) empInput.value = employee_id;
        const password = el('trainerPassword') ? el('trainerPassword').value : '';
        if (!employee_id || !password) {
          showError(formErrorNode(trainerForm), 'Enter your Employee ID and password.');
          return;
        }
        handleLogin('trainer', { employee_id, password }, trainerForm);
      });
    }

    // Forgot password links.
    document.addEventListener('click', (event) => {
      const link = event.target.closest('.js-forgot');
      if (link) openRecovery(link.getAttribute('data-role') || state.authRole);
    });

    // Recovery role tabs.
    document.querySelectorAll('[data-forgot-role]').forEach((tab) => {
      tab.addEventListener('click', () => setRecoveryRole(tab.getAttribute('data-forgot-role')));
    });

    const backBtn = el('recoveryBackBtn');
    if (backBtn) backBtn.addEventListener('click', backToLogin);
    const doneBtn = el('recoveryDoneBtn');
    if (doneBtn) doneBtn.addEventListener('click', backToLogin);

    const forgotForm = el('forgotRequestForm');
    if (forgotForm) forgotForm.addEventListener('submit', handleForgotSubmit);
    const resetForm = el('resetPasswordForm');
    if (resetForm) resetForm.addEventListener('submit', handleResetSubmit);

    // Only digits in the reset code field.
    const resetCode = el('resetCode');
    if (resetCode) {
      resetCode.addEventListener('input', () => {
        resetCode.value = resetCode.value.replace(/\D/g, '').slice(0, 6);
      });
    }

    // Auth modal closing resets transient state.
    document.addEventListener('modal:closed', (event) => {
      if (!event.detail || event.detail.id !== 'authModal') return;
      showAuthView('main');
      const forms = [el('ownerLoginForm'), el('trainerLoginForm'), el('forgotRequestForm'), el('resetPasswordForm')];
      forms.forEach((form) => {
        if (!form) return;
        showError(formErrorNode(form), '');
        resetPasswordVisibility(form);
        form.querySelectorAll('input[type="password"], input[type="text"]').forEach((input) => {
          if (input.id === 'ownerEmail' || input.id === 'trainerEmployeeId' || input.id === 'forgotIdentifier') return;
          input.value = '';
        });
      });
      showError(el('forgotError'), '');
      showError(el('resetError'), '');
      const codeInput = el('resetCode');
      if (codeInput) codeInput.value = '';
      setHidden(el('devCodeBox'), true);
    });

    // Dashboard header controls.
    const logoutBtn = el('logoutBtn');
    if (logoutBtn) logoutBtn.addEventListener('click', () => logout());
    const dashHome = el('dashHomeBtn');
    if (dashHome) {
      dashHome.addEventListener('click', () => {
        if (App.state.user) App.switchTab('overview');
      });
    }

    // Session expiry from the API layer.
    window.addEventListener('fitness365:unauthorized', handleUnauthorized);

    // Kick off session restore after all modules have initialised.
    restoreSession();
  }

  window.Auth = {
    init,
    open: openAuth,
    logout,
    applyUser,
    restoreSession
  };
})();
