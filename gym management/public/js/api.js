/* ============================================================
   365 FITNESS — API client + formatting helpers
   Exposes: window.API
   ============================================================ */
(function () {
  'use strict';

  const TOKEN_KEY = 'fitness365_token';
  const USER_KEY = 'fitness365_user';

  function getToken() {
    try {
      return localStorage.getItem(TOKEN_KEY) || '';
    } catch {
      return '';
    }
  }

  function getStoredUser() {
    try {
      const raw = localStorage.getItem(USER_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  function setSession(token, user) {
    try {
      localStorage.setItem(TOKEN_KEY, token);
      localStorage.setItem(USER_KEY, JSON.stringify(user));
    } catch {
      /* storage might be unavailable (private mode) */
    }
  }

  function clearSession() {
    try {
      localStorage.removeItem(TOKEN_KEY);
      localStorage.removeItem(USER_KEY);
    } catch {
      /* ignore */
    }
  }

  async function request(path, options = {}) {
    const { method = 'GET', body, auth = true } = options;
    const headers = { Accept: 'application/json' };
    const token = getToken();

    if (auth && token) headers.Authorization = `Bearer ${token}`;

    let payload;
    if (body instanceof FormData) {
      payload = body;
    } else if (body !== undefined && body !== null) {
      headers['Content-Type'] = 'application/json';
      payload = JSON.stringify(body);
    }

    let response;
    try {
      response = await fetch(`/api${path}`, { method, headers, body: payload });
    } catch {
      const err = new Error('Cannot reach the server. Check your connection and try again.');
      err.status = 0;
      throw err;
    }

    let data = null;
    const contentType = response.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      try {
        data = await response.json();
      } catch {
        data = null;
      }
    } else {
      try {
        const text = await response.text();
        data = text ? { message: text } : null;
      } catch {
        data = null;
      }
    }

    if (!response.ok) {
      if (response.status === 401 && auth && token) {
        clearSession();
        window.dispatchEvent(new CustomEvent('fitness365:unauthorized'));
      }
      let message = (data && (data.error || data.message)) || `Request failed (HTTP ${response.status}).`;
      if (response.status === 429) {
        message = message || 'Too many attempts. Please wait a moment and try again.';
      }
      const err = new Error(message);
      err.status = response.status;
      err.data = data;
      throw err;
    }

    return data;
  }

  function toQuery(params = {}) {
    const search = new URLSearchParams();
    Object.keys(params).forEach((key) => {
      const value = params[key];
      if (value !== undefined && value !== null && String(value).trim() !== '') {
        search.set(key, String(value).trim());
      }
    });
    const qs = search.toString();
    return qs ? `?${qs}` : '';
  }

  /* ── Formatting helpers ─────────────────────────────────── */
  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatINR(value) {
    const number = Number(value);
    if (!Number.isFinite(number)) return '₹0';
    const abs = Math.abs(number);
    const hasPaise = Math.abs(abs - Math.round(abs)) > 0.004;
    const formatted = abs.toLocaleString('en-IN', {
      minimumFractionDigits: hasPaise ? 2 : 0,
      maximumFractionDigits: hasPaise ? 2 : 0
    });
    return `${number < 0 ? '-' : ''}₹${formatted}`;
  }

  function formatCompactINR(value) {
    const number = Number(value) || 0;
    const abs = Math.abs(number);
    const sign = number < 0 ? '-' : '';
    if (abs >= 10000000) return `${sign}₹${(abs / 10000000).toFixed(abs >= 100000000 ? 0 : 1)}Cr`;
    if (abs >= 100000) return `${sign}₹${(abs / 100000).toFixed(abs >= 1000000 ? 0 : 1)}L`;
    if (abs >= 1000) return `${sign}₹${(abs / 1000).toFixed(abs >= 10000 ? 0 : 1)}k`;
    return `${sign}₹${Math.round(abs)}`;
  }

  /* ── Auth ───────────────────────────────────────────────── */
  const API = {
    getToken,
    getStoredUser,
    setSession,
    clearSession,
    request,
    escapeHtml,
    formatINR,
    formatCompactINR,

    loginOwner(email, password) {
      return request('/auth/owner/login', { method: 'POST', auth: false, body: { email, password } });
    },
    loginTrainer(employee_id, password) {
      return request('/auth/trainer/login', { method: 'POST', auth: false, body: { employee_id, password } });
    },
    me() {
      return request('/auth/me');
    },
    forgotPassword(role, identifier) {
      return request('/auth/forgot-password', { method: 'POST', auth: false, body: { role, identifier } });
    },
    resetPassword(payload) {
      return request('/auth/reset-password', { method: 'POST', auth: false, body: payload });
    },

    /* ── Public ─────────────────────────────────────────── */
    publicStats() {
      return request('/public/stats', { auth: false });
    },
    packages() {
      return request('/packages', { auth: false });
    },

    /* ── Clients (Owner + Trainer) ──────────────────────── */
    customers(params) {
      return request(`/customers${toQuery(params)}`);
    },
    customer(id) {
      return request(`/customers/${id}`);
    },
    createCustomer(formData) {
      return request('/customers', { method: 'POST', body: formData });
    },
    updateCustomer(id, formData) {
      return request(`/customers/${id}`, { method: 'PUT', body: formData });
    },
    renewCustomer(id, payload) {
      return request(`/customers/${id}/renew`, { method: 'POST', body: payload });
    },
    deleteCustomer(id) {
      return request(`/customers/${id}`, { method: 'DELETE' });
    },

    /* ── Owner ──────────────────────────────────────────── */
    ownerStats() {
      return request('/owner/stats');
    },
    trainers() {
      return request('/owner/trainers');
    },
    addTrainer(payload) {
      return request('/owner/trainers', { method: 'POST', body: payload });
    },
    setTrainerStatus(id, status) {
      return request(`/owner/trainers/${id}/status`, { method: 'PATCH', body: { status } });
    },
    deleteTrainer(id) {
      return request(`/owner/trainers/${id}`, { method: 'DELETE' });
    },
    owners() {
      return request('/owner/owners');
    },
    addOwner(payload) {
      return request('/owner/owners', { method: 'POST', body: payload });
    },
    deleteOwner(id) {
      return request(`/owner/owners/${id}`, { method: 'DELETE' });
    },
    transactions(params) {
      return request(`/owner/transactions${toQuery(params)}`);
    },

    /* ── AI tools (Owner + Trainer) ─────────────────────── */
    workoutPlan(payload) {
      return request('/ai/workout-plan', { method: 'POST', body: payload });
    },
    dietPlan(payload) {
      return request('/ai/diet-plan', { method: 'POST', body: payload });
    },
    bmiCheck(payload) {
      return request('/ai/bmi-check', { method: 'POST', body: payload });
    }
  };

  window.API = API;
})();
