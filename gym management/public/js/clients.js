/* ============================================================
   365 FITNESS — Shared Client management (Owner + Trainer)
   Exposes: window.Clients
   ============================================================ */
(function () {
  'use strict';

  const { escapeHtml, formatINR } = window.API;
  const App = window.App;

  const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
  const ALLOWED_PHOTO_TYPES = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/gif'];

  const state = {
    role: null,
    rootId: 'clientsRoot',
    customers: [],
    today: '',
    packages: [],
    trainers: [],
    filters: { search: '', status: '', package_id: '', trainer_id: '' },
    editing: null,
    existingPhoto: null,
    photoFile: null,
    photoPreviewUrl: null,
    removePhoto: false,
    stream: null,
    filterTimer: null,
    loadSeq: 0,
    detailSeq: 0,
    detail: null,
    renewing: null,
    renewReturnDetail: null,
    initialised: false
  };

  function currentRole() {
    return (App.state.user && App.state.user.role) || state.role || 'owner';
  }

  function setRole(role) {
    if (role === 'owner' || role === 'trainer') state.role = role;
  }

  function icon(name) {
    return App.icon(name);
  }

  function emptyFilters() {
    return { search: '', status: '', package_id: '', trainer_id: '' };
  }

  /* ── Data helpers ───────────────────────────────────────── */
  async function ensureMeta() {
    const role = currentRole();
    const tasks = [];
    if (!state.packages.length) {
      tasks.push(
        window.API.packages().then((data) => {
          state.packages = Array.isArray(data.packages) ? data.packages : [];
        })
      );
    }
    if (role === 'owner' && !state.trainers.length) {
      tasks.push(
        window.API.trainers().then((data) => {
          state.trainers = Array.isArray(data.trainers) ? data.trainers : [];
        })
      );
    }
    await Promise.all(tasks);
  }

  function optionList(items, selectedValue, placeholder) {
    const head = placeholder ? `<option value="">${escapeHtml(placeholder)}</option>` : '';
    return (
      head +
      items
        .map((item) => {
          const value = String(item.value);
          return `<option value="${escapeHtml(value)}"${String(selectedValue) === value ? ' selected' : ''}>${escapeHtml(item.label)}</option>`;
        })
        .join('')
    );
  }

  /* ── Panel rendering ────────────────────────────────────── */
  function skeletonMarkup() {
    return `
      <div class="dash-card">
        <div class="skeleton skeleton-line" style="width: 34%; height: 18px;"></div>
        <div class="skeleton skeleton-line" style="width: 55%;"></div>
        <div class="skeleton skeleton-row" style="margin-top: 18px;"></div>
        <div class="skeleton skeleton-row"></div>
        <div class="skeleton skeleton-row"></div>
        <div class="skeleton skeleton-row"></div>
      </div>
    `;
  }

  function renderPanel() {
    const root = document.getElementById(state.rootId);
    if (!root) return;
    const role = currentRole();
    const isOwner = role === 'owner';
    const f = state.filters;

    const packageOptions = optionList(
      state.packages.map((p) => ({ value: p.id, label: `${p.name} · ${formatINR(p.price)}` })),
      f.package_id,
      'All packages'
    );
    const trainerOptions = optionList(
      state.trainers.map((t) => ({ value: t.id, label: `${t.name} (${t.employee_id})` })),
      f.trainer_id,
      'All trainers'
    );

    root.innerHTML = `
      <div class="panel-heading">
        <div>
          <p class="eyebrow">${isOwner ? 'Client Management' : 'My Roster'}</p>
          <h2 class="panel-title">${isOwner ? 'ALL <span class="text-gradient">CLIENTS.</span>' : 'MY <span class="text-gradient-cyan">CLIENTS.</span>'}</h2>
          <p class="panel-sub">${
            isOwner
              ? 'All members, photos, trainers and payments.'
              : 'Your assigned clients.'
          }</p>
        </div>
        <div class="panel-heading-actions">
          <button type="button" class="btn btn-primary" data-action="add-client">
            ${icon('user-plus')} Add Client
          </button>
        </div>
      </div>

      <div class="dash-card">
        <div class="toolbar">
          <div class="field field-search">
            <label for="clientSearch">Search clients</label>
            <div class="input-search">
              ${icon('search')}
              <input type="search" id="clientSearch" placeholder="Name, phone or email" value="${escapeHtml(f.search)}" autocomplete="off">
            </div>
          </div>
          <div class="field field-narrow">
            <label for="clientStatus">Status</label>
            <select id="clientStatus">
              ${optionList(
                [
                  { value: 'Active', label: 'Active' },
                  { value: 'Expiring Soon', label: 'Expiring Soon' },
                  { value: 'Expired', label: 'Expired' }
                ],
                f.status,
                'All statuses'
              )}
            </select>
          </div>
          <div class="field field-narrow">
            <label for="clientPackage">Package</label>
            <select id="clientPackage">${packageOptions}</select>
          </div>
          ${
            isOwner
              ? `<div class="field field-narrow">
                  <label for="clientTrainer">Trainer</label>
                  <select id="clientTrainer">${trainerOptions}</select>
                </div>`
              : ''
          }
          <div class="toolbar-actions">
            <button type="button" class="btn btn-outline btn-sm" data-action="export-clients" title="Export the filtered client list as CSV">${icon('download')} Export CSV</button>
            <button type="button" class="btn btn-glass btn-sm" data-action="clear-filters">${icon('refresh')} Reset</button>
          </div>
        </div>
        <div class="summary-bar" id="clientsSummary"></div>
        <div id="clientsTableWrap">${skeletonTable()}</div>
      </div>
    `;
  }

  function skeletonTable() {
    return `
      <div class="skeleton skeleton-row"></div>
      <div class="skeleton skeleton-row"></div>
      <div class="skeleton skeleton-row"></div>
      <div class="skeleton skeleton-row"></div>
    `;
  }

  async function render(rootId, options = {}) {
    state.rootId = rootId || state.rootId;
    const nextRole = options.role || (App.state.user && App.state.user.role) || state.role || 'owner';
    if (state.role && state.role !== nextRole) {
      // Different role signed in — drop the previous user's cached roster and filters.
      state.filters = emptyFilters();
      state.customers = [];
    }
    state.role = nextRole;
    if (Array.isArray(options.trainers)) state.trainers = options.trainers;

    const root = document.getElementById(state.rootId);
    if (!root) return;
    root.innerHTML = skeletonMarkup();

    try {
      await ensureMeta();
    } catch (err) {
      root.innerHTML = `
        <div class="dash-card">
          <div class="empty-state">
            <span class="empty-icon">${icon('alert')}</span>
            <h3>Could not load client tools</h3>
            <p>${escapeHtml(err.message || 'Please try again.')}</p>
            <button type="button" class="btn btn-primary btn-sm" data-action="retry-render">Try Again</button>
          </div>
        </div>
      `;
      return;
    }

    renderPanel();
    await loadCustomers();
  }

  async function loadCustomers() {
    const wrap = document.getElementById('clientsTableWrap');
    if (!wrap) return;
    const seq = ++state.loadSeq;

    if (!state.customers.length) wrap.innerHTML = skeletonTable();

    const params = { ...state.filters };
    if (currentRole() !== 'owner') delete params.trainer_id;

    try {
      const data = await window.API.customers(params);
      if (seq !== state.loadSeq) return;
      state.customers = Array.isArray(data.customers) ? data.customers : [];
      state.today = data.today || '';
      renderSummary();
      renderTable();
    } catch (err) {
      if (seq !== state.loadSeq) return;
      wrap.innerHTML = `
        <div class="empty-state">
          <span class="empty-icon">${icon('alert')}</span>
          <h3>Could not load clients</h3>
          <p>${escapeHtml(err.message || 'Please try again.')}</p>
          <button type="button" class="btn btn-outline btn-sm" data-action="retry-load">Try Again</button>
        </div>
      `;
    }
  }

  function renderSummary() {
    const el = document.getElementById('clientsSummary');
    if (!el) return;
    const list = state.customers;
    const active = list.filter((c) => c.status === 'Active').length;
    const expiring = list.filter((c) => c.status === 'Expiring Soon').length;
    const expired = list.filter((c) => c.status === 'Expired').length;
    const totalPaid = list.reduce((sum, c) => sum + (Number(c.amount_paid) || 0), 0);
    el.innerHTML = `
      <span class="summary-pill">Showing <b>${list.length}</b> client${list.length === 1 ? '' : 's'}</span>
      <span class="summary-pill lime"><span class="badge-dot"></span>Active <b>${active}</b></span>
      <span class="summary-pill"><span class="badge-dot" style="color: var(--amber)"></span>Expiring Soon <b>${expiring}</b></span>
      <span class="summary-pill magenta"><span class="badge-dot"></span>Expired <b>${expired}</b></span>
      <span class="summary-pill cyan">Collected <b>${formatINR(totalPaid)}</b></span>
    `;
  }

  function renderTable() {
    const wrap = document.getElementById('clientsTableWrap');
    if (!wrap) return;
    const role = currentRole();
    const isOwner = role === 'owner';
    const list = state.customers;
    const hasFilters = Object.values(state.filters).some((value) => String(value || '').trim() !== '');

    if (!list.length) {
      wrap.innerHTML = `
        <div class="empty-state">
          <span class="empty-icon">${icon('users')}</span>
          <h3>${hasFilters ? 'No clients match these filters' : 'No clients yet'}</h3>
          <p>${
            hasFilters
              ? 'Try a different search, status, package or trainer.'
              : isOwner
                ? 'Add your first client to start tracking memberships, photos and payments.'
                : 'Add your first client to start tracking their membership and progress.'
          }</p>
          ${
            hasFilters
              ? '<button type="button" class="btn btn-outline btn-sm" data-action="clear-filters">Clear Filters</button>'
              : `<button type="button" class="btn btn-primary btn-sm" data-action="add-client">${icon('user-plus')} Add Client</button>`
          }
        </div>
      `;
      return;
    }

    const rows = list
      .map((c) => {
        const daysClass = c.status === 'Expired' ? ' style="color:#ff9aa3"' : c.status === 'Expiring Soon' ? ' style="color:#ffc76b"' : '';
        return `
          <tr>
            <td>
              <div class="client-cell" title="${escapeHtml(c.full_name)} — ${escapeHtml(c.email || 'No email')}">
                ${App.customerAvatar(c)}
                <div style="min-width: 0;">
                  <button type="button" class="client-name client-name-btn" data-action="view-client" data-id="${c.id}" title="View ${escapeHtml(c.full_name)}'s profile">${escapeHtml(c.full_name)}</button>
                  <span class="client-sub">${escapeHtml(c.phone)} · ${escapeHtml(c.age)} yrs · ${escapeHtml(c.gender)}</span>
                </div>
              </div>
            </td>
            <td>
              <span style="display:block; font-weight:600; font-size:0.84rem;">${escapeHtml(c.package_name)}</span>
              <span class="client-sub">${escapeHtml(c.duration_days)} days</span>
            </td>
            <td>
              <span class="membership-dates">${App.formatDate(c.start_date, true)} → ${App.formatDate(c.end_date)}</span>
              <span class="membership-days"${daysClass}>${escapeHtml(App.daysLeftLabel(c.days_left))}</span>
            </td>
            <td><span class="amount-cell">${formatINR(c.amount_paid)}</span></td>
            ${
              isOwner
                ? `<td>
                    <span class="trainer-chip">${escapeHtml(c.trainer_name)} <small>${escapeHtml(c.trainer_employee_id || '')}</small></span>
                  </td>`
                : ''
            }
            <td>${App.statusBadge(c.status)}</td>
            <td>
              <div class="row-actions">
                <button type="button" class="btn-icon" data-action="view-client" data-id="${c.id}" title="View ${escapeHtml(c.full_name)}'s profile" aria-label="View ${escapeHtml(c.full_name)}'s profile">${icon('eye')}</button>
                <button type="button" class="btn-icon success" data-action="renew-client" data-id="${c.id}" title="Renew ${escapeHtml(c.full_name)}'s membership" aria-label="Renew ${escapeHtml(c.full_name)}'s membership">${icon('refresh')}</button>
                <button type="button" class="btn-icon success" data-action="edit-client" data-id="${c.id}" title="Edit ${escapeHtml(c.full_name)}" aria-label="Edit ${escapeHtml(c.full_name)}">${icon('edit')}</button>
                <button type="button" class="btn-icon danger" data-action="delete-client" data-id="${c.id}" title="Delete ${escapeHtml(c.full_name)}" aria-label="Delete ${escapeHtml(c.full_name)}">${icon('trash')}</button>
              </div>
            </td>
          </tr>
        `;
      })
      .join('');

    wrap.innerHTML = `
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>Client</th>
              <th>Package</th>
              <th>Membership</th>
              <th>Paid</th>
              ${isOwner ? '<th>Trainer</th>' : ''}
              <th>Status</th>
              <th style="text-align: right;">Actions</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    `;
  }

  function syncToolbarInputs() {
    const map = {
      clientSearch: 'search',
      clientStatus: 'status',
      clientPackage: 'package_id',
      clientTrainer: 'trainer_id'
    };
    Object.keys(map).forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.value = state.filters[map[id]] || '';
    });
  }

  function clearFilters(reload) {
    state.filters = emptyFilters();
    syncToolbarInputs();
    if (reload) loadCustomers();
  }

  /* ── Modal: add / edit client ───────────────────────────── */
  function roleTrainer() {
    return (App.state.user && App.state.user.role) || state.role || 'owner';
  }

  function trainerOptionsFor(customer) {
    const list = state.trainers
      .filter((t) => t.status === 'approved' || (customer && Number(t.id) === Number(customer.trainer_id)))
      .map((t) => ({ value: t.id, label: `${t.name} · ${t.employee_id}${t.status !== 'approved' ? ` (${t.status})` : ''}` }));
    if (
      customer &&
      customer.trainer_id &&
      !list.some((t) => String(t.value) === String(customer.trainer_id))
    ) {
      list.push({
        value: customer.trainer_id,
        label: `${customer.trainer_name || 'Trainer'} · ${customer.trainer_employee_id || ''}`.trim()
      });
    }
    return list;
  }

  function previewMarkup() {
    const url = state.photoPreviewUrl || (!state.removePhoto ? state.existingPhoto : null);
    if (url) {
      return `<img src="${escapeHtml(url)}" alt="Client photo preview">`;
    }
    return `
      <span class="photo-placeholder">
        ${icon('camera')}
        <span>No photo yet</span>
      </span>
    `;
  }

  function updatePhotoPreview() {
    const preview = document.getElementById('clientPhotoPreview');
    const removeBtn = document.getElementById('photoRemoveBtn');
    const hint = document.getElementById('photoHint');
    if (preview) preview.innerHTML = previewMarkup();
    const hasPhoto = Boolean(state.photoPreviewUrl || (state.existingPhoto && !state.removePhoto));
    if (removeBtn) removeBtn.hidden = !hasPhoto;
    if (hint) {
      if (state.photoFile) {
        hint.textContent = `Selected: ${state.photoFile.name} (${Math.max(1, Math.round(state.photoFile.size / 1024))} KB)`;
      } else if (hasPhoto) {
        hint.textContent = 'Current photo shown. Capture or upload another to replace it.';
      } else {
        hint.textContent = 'Optional — capture live with the webcam or upload a JPG/PNG/WEBP (max 5 MB).';
      }
    }
  }

  function selectedPackage() {
    const select = document.getElementById('clientPackageId');
    if (!select) return null;
    return state.packages.find((p) => String(p.id) === String(select.value)) || null;
  }

  function updateMembershipPreview() {
    const startInput = document.getElementById('clientStartDate');
    const el = document.getElementById('membershipPreview');
    if (!el || !startInput) return;
    const pkg = selectedPackage();
    const start = startInput.value;
    if (!pkg || !/^\d{4}-\d{2}-\d{2}$/.test(start)) {
      el.innerHTML = `${icon('calendar')}<span>Choose a package and start date to preview the membership period.</span>`;
      return;
    }
    const end = App.addDays(start, pkg.duration_days);
    el.innerHTML = `${icon('calendar')}<span>Membership runs <strong>${App.formatDate(start)}</strong> → <strong>${App.formatDate(end)}</strong> (${pkg.duration_days} days). Status updates automatically from today's date.</span>`;
  }

  function openForm(customer) {
    const modal = document.getElementById('clientModal');
    if (!modal) return;
    const role = roleTrainer();
    const isOwner = role === 'owner';
    const isEdit = Boolean(customer);
    const trainer = App.state.user || {};

    state.editing = customer || null;
    state.existingPhoto = customer && customer.photo_path ? customer.photo_path : null;
    state.removePhoto = false;
    state.photoFile = null;
    if (state.photoPreviewUrl) {
      URL.revokeObjectURL(state.photoPreviewUrl);
      state.photoPreviewUrl = null;
    }

    const packageOptions = state.packages
      .map((p) => {
        const selected = customer ? Number(customer.package_id) === Number(p.id) : state.packages[0] && Number(state.packages[0].id) === Number(p.id);
        return `<option value="${p.id}" data-price="${Number(p.price)}" data-days="${Number(p.duration_days)}"${selected ? ' selected' : ''}>${escapeHtml(p.name)} — ${formatINR(p.price)} · ${escapeHtml(p.duration_days)} days</option>`;
      })
      .join('');

    const defaultPkgId = customer ? customer.package_id : state.packages[0] && state.packages[0].id;
    const defaultPkg = state.packages.find((p) => Number(p.id) === Number(defaultPkgId));
    const defaultAmount = customer ? Number(customer.amount_paid) : defaultPkg ? Number(defaultPkg.price) : '';
    const defaultStart = customer ? customer.start_date : App.todayISO();
    const genders = ['Male', 'Female', 'Other'];
    const selectedGender = customer ? customer.gender : 'Male';

    const trainerField = isOwner
      ? `<div class="field span-2">
          <label for="clientTrainerId">Assigned trainer</label>
          <select id="clientTrainerId" name="trainer_id" required>
            ${optionList(trainerOptionsFor(customer), customer ? customer.trainer_id : '', 'Select a trainer')}
          </select>
          <span class="field-hint">Clients can only be assigned to approved trainers.</span>
        </div>`
      : `<div class="field span-2">
          <label>Assigned trainer</label>
          <input type="text" value="${escapeHtml(trainer.name || 'You')} (you)" disabled>
          <span class="field-hint">New clients you add are automatically assigned to you.</span>
        </div>`;

    modal.innerHTML = `
      <div class="modal-backdrop" data-close-modal="clientModal"></div>
      <div class="modal-dialog modal-lg" role="dialog" aria-modal="true" aria-labelledby="clientModalTitle">
        <div class="modal-head">
          <div>
            <p class="eyebrow">${isEdit ? 'Edit Client' : 'New Admission'}</p>
            <h2 class="modal-title" id="clientModalTitle">${isEdit ? 'EDIT CLIENT' : 'ADD NEW CLIENT'}</h2>
            <p class="modal-sub">${isEdit ? 'Update client details.' : 'Add a new client.'}</p>
          </div>
          <button type="button" class="modal-close" data-close-modal="clientModal" aria-label="Close form">${icon('x')}</button>
        </div>

        <form id="clientForm" novalidate>
          <div class="modal-body">
            <div class="photo-editor">
              <div class="photo-preview" id="clientPhotoPreview">${previewMarkup()}</div>
              <div class="photo-controls">
                <span class="photo-controls-label">Client photo <span class="label-optional">optional</span></span>
                <small id="photoHint"></small>
                <div class="photo-actions">
                  <button type="button" class="btn btn-glass btn-sm" data-photo="webcam">${icon('camera')} Open Webcam</button>
                  <button type="button" class="btn btn-glass btn-sm" data-photo="upload">${icon('upload')} Upload Photo</button>
                  <button type="button" class="btn btn-ghost btn-sm" data-photo="remove" id="photoRemoveBtn" hidden>${icon('trash')} Remove</button>
                </div>
                <input type="file" id="clientPhotoInput" class="file-input-hidden" accept="image/jpeg,image/png,image/webp,image/gif" tabindex="-1" aria-hidden="true">
              </div>
            </div>

            <div class="webcam-panel" id="webcamPanel" hidden>
              <video id="webcamVideo" class="webcam-video" autoplay playsinline muted></video>
              <p class="webcam-status" id="webcamStatus">Starting camera…</p>
              <div class="webcam-actions">
                <button type="button" class="btn btn-primary btn-sm" data-photo="capture">${icon('camera')} Capture Photo</button>
                <button type="button" class="btn btn-ghost btn-sm" data-photo="close-webcam">Cancel</button>
                <button type="button" class="btn btn-glass btn-sm" data-photo="upload" style="margin-left: auto;">${icon('upload')} Use a file instead</button>
              </div>
            </div>

            <div class="form-grid">
              <div class="field span-2">
                <label for="clientFullName">Full name</label>
                <input type="text" id="clientFullName" name="full_name" maxlength="120" placeholder="e.g. Mithilesh K S" value="${escapeHtml(customer ? customer.full_name : '')}" required autocomplete="off">
              </div>
              <div class="field">
                <label for="clientAge">Age</label>
                <input type="number" id="clientAge" name="age" min="5" max="110" step="1" inputmode="numeric" placeholder="25" value="${customer ? escapeHtml(customer.age) : ''}" required>
              </div>
              <div class="field">
                <label for="clientGender">Gender</label>
                <select id="clientGender" name="gender" required>
                  ${optionList(
                    genders.map((g) => ({ value: g, label: g })),
                    selectedGender
                  )}
                </select>
              </div>
              <div class="field">
                <label for="clientPhone">Phone</label>
                <input type="tel" id="clientPhone" name="phone" maxlength="20" placeholder="10-digit mobile number" value="${escapeHtml(customer ? customer.phone : '')}" required autocomplete="off">
              </div>
              <div class="field">
                <label for="clientEmail">Email <span class="label-optional">optional</span></label>
                <input type="email" id="clientEmail" name="email" maxlength="150" placeholder="client@email.com" value="${escapeHtml(customer ? customer.email : '')}" autocomplete="off">
              </div>
              <div class="field span-2">
                <label for="clientPackageId">Membership package</label>
                <select id="clientPackageId" name="package_id" required>${packageOptions}</select>
              </div>
              <div class="field">
                <label for="clientStartDate">Start date</label>
                <input type="date" id="clientStartDate" name="start_date" value="${escapeHtml(defaultStart)}" required>
              </div>
              <div class="field">
                <label for="clientAmountPaid">Amount paid (₹)</label>
                <input type="number" id="clientAmountPaid" name="amount_paid" min="0" max="10000000" step="0.01" inputmode="decimal" value="${escapeHtml(defaultAmount)}" required>
              </div>
              ${trainerField}
              <div class="span-2 note-strip" id="membershipPreview"></div>
            </div>

            <p class="form-error" id="clientFormError" role="alert" hidden></p>
          </div>
          <div class="modal-foot">
            <button type="button" class="btn btn-ghost" data-close-modal="clientModal">Cancel</button>
            <button type="submit" class="btn btn-primary" id="clientSubmitBtn">${isEdit ? icon('check') + ' Save Changes' : icon('user-plus') + ' Add Client'}</button>
          </div>
        </form>
      </div>
    `;

    App.openModal('clientModal');
    updatePhotoPreview();
    updateMembershipPreview();
    bindFormEvents();
  }

  function stopWebcam() {
    if (state.stream) {
      state.stream.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          /* ignore */
        }
      });
      state.stream = null;
    }
    const video = document.getElementById('webcamVideo');
    if (video) video.srcObject = null;
    const panel = document.getElementById('webcamPanel');
    if (panel) panel.hidden = true;
  }

  function cleanupModalState() {
    stopWebcam();
    if (state.photoPreviewUrl) {
      URL.revokeObjectURL(state.photoPreviewUrl);
      state.photoPreviewUrl = null;
    }
    state.photoFile = null;
    state.existingPhoto = null;
    state.removePhoto = false;
    state.editing = null;
  }

  function handlePhotoFile(file) {
    if (!file) return;
    if (!ALLOWED_PHOTO_TYPES.includes(file.type)) {
      App.toast('Only JPG, PNG, WEBP or GIF images are allowed.', 'error');
      return;
    }
    if (file.size > MAX_PHOTO_BYTES) {
      App.toast('Photo is too large. Maximum size is 5 MB.', 'error');
      return;
    }
    if (state.photoPreviewUrl) URL.revokeObjectURL(state.photoPreviewUrl);
    state.photoFile = file;
    state.photoPreviewUrl = URL.createObjectURL(file);
    state.removePhoto = false;
    updatePhotoPreview();
  }

  async function startWebcam() {
    const panel = document.getElementById('webcamPanel');
    const video = document.getElementById('webcamVideo');
    const statusEl = document.getElementById('webcamStatus');
    if (!panel || !video) return;

    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
      App.toast('Webcam capture is not available in this browser. Use Upload Photo instead.', 'error', 5500);
      return;
    }

    stopWebcam();
    panel.hidden = false;
    statusEl.textContent = 'Requesting camera permission…';

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 720 }, height: { ideal: 720 } },
        audio: false
      });
      // The modal may have been closed while waiting for permission.
      if (!document.getElementById('webcamVideo')) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      state.stream = stream;
      video.srcObject = stream;
      try {
        await video.play();
      } catch {
        /* autoplay/play errors are non-fatal */
      }
      statusEl.textContent = 'Camera ready. Ask the client to look at the camera, then click Capture Photo.';
    } catch (err) {
      stopWebcam();
      let message = 'Could not access the camera. Use Upload Photo instead.';
      if (err && (err.name === 'NotAllowedError' || err.name === 'SecurityError')) {
        message = 'Camera permission was denied. Allow camera access or use Upload Photo instead.';
      } else if (err && (err.name === 'NotFoundError' || err.name === 'OverconstrainedError')) {
        message = 'No camera was found on this device. Use Upload Photo instead.';
      } else if (err && err.name === 'NotReadableError') {
        message = 'The camera is busy in another app. Close it and try again, or use Upload Photo.';
      } else if (window.location.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(window.location.hostname)) {
        message = 'Live webcam needs HTTPS or localhost. Use Upload Photo instead.';
      }
      App.toast(message, 'error', 6000);
    }
  }

  function captureWebcam() {
    const video = document.getElementById('webcamVideo');
    if (!video || !state.stream) {
      App.toast('Open the webcam first.', 'error');
      return;
    }
    if (!video.videoWidth || !video.videoHeight) {
      App.toast('The camera is still starting. Wait a moment and try again.', 'info');
      return;
    }
    const size = Math.min(video.videoWidth, video.videoHeight);
    const out = 480;
    const canvas = document.createElement('canvas');
    canvas.width = out;
    canvas.height = out;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(
      video,
      (video.videoWidth - size) / 2,
      (video.videoHeight - size) / 2,
      size,
      size,
      0,
      0,
      out,
      out
    );
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          App.toast('Could not capture the photo. Please try again.', 'error');
          return;
        }
        const file = new File([blob], `client-photo-${Date.now()}.jpg`, { type: 'image/jpeg' });
        stopWebcam();
        handlePhotoFile(file);
        App.toast('Photo captured. Save the client to keep it.', 'success', 3000);
      },
      'image/jpeg',
      0.9
    );
  }

  function bindFormEvents() {
    const modal = document.getElementById('clientModal');
    const form = document.getElementById('clientForm');
    if (!modal || !form) return;

    const errorEl = document.getElementById('clientFormError');
    const fileInput = document.getElementById('clientPhotoInput');
    const packageSelect = document.getElementById('clientPackageId');
    const startInput = document.getElementById('clientStartDate');
    const amountInput = document.getElementById('clientAmountPaid');

    modal.querySelectorAll('[data-photo]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const action = btn.getAttribute('data-photo');
        if (action === 'webcam') startWebcam();
        else if (action === 'upload') {
          if (fileInput) fileInput.click();
        } else if (action === 'capture') captureWebcam();
        else if (action === 'close-webcam') stopWebcam();
        else if (action === 'remove') {
          stopWebcam();
          if (state.photoPreviewUrl) {
            URL.revokeObjectURL(state.photoPreviewUrl);
            state.photoPreviewUrl = null;
          }
          state.photoFile = null;
          state.removePhoto = Boolean(state.existingPhoto);
          if (fileInput) fileInput.value = '';
          updatePhotoPreview();
        }
      });
    });

    if (fileInput) {
      fileInput.addEventListener('change', () => {
        const file = fileInput.files && fileInput.files[0];
        handlePhotoFile(file);
        fileInput.value = '';
      });
    }

    if (packageSelect) {
      packageSelect.addEventListener('change', () => {
        const pkg = selectedPackage();
        if (pkg && !state.editing && amountInput) {
          amountInput.value = Number(pkg.price);
        }
        updateMembershipPreview();
      });
    }

    if (startInput) startInput.addEventListener('change', updateMembershipPreview);

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (errorEl) {
        errorEl.hidden = true;
        errorEl.textContent = '';
      }

      const showError = (message) => {
        if (!errorEl) {
          App.toast(message, 'error');
          return;
        }
        errorEl.textContent = message;
        errorEl.hidden = false;
        errorEl.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      };

      const fullName = (document.getElementById('clientFullName').value || '').trim();
      const age = (document.getElementById('clientAge').value || '').trim();
      const gender = document.getElementById('clientGender').value;
      const phone = (document.getElementById('clientPhone').value || '').trim();
      const email = (document.getElementById('clientEmail').value || '').trim();
      const packageId = packageSelect ? packageSelect.value : '';
      const startDate = startInput ? startInput.value : '';
      const amountPaid = amountInput ? amountInput.value.trim() : '';
      const trainerEl = document.getElementById('clientTrainerId');
      const trainerId = trainerEl ? trainerEl.value : '';

      if (fullName.length < 2) return showError('Enter the client’s full name (at least 2 characters).');
      const ageNumber = Number(age);
      if (!Number.isInteger(ageNumber) || ageNumber < 5 || ageNumber > 110) return showError('Age must be a whole number between 5 and 110.');
      if (!/^\+?\d{7,15}$/.test(phone.replace(/[\s\-().]/g, ''))) return showError('Enter a valid phone number (7 to 15 digits).');
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return showError('Enter a valid email address or leave it blank.');
      if (!packageId) return showError('Choose a membership package.');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate)) return showError('Choose a valid start date.');
      if (amountPaid === '' || !Number.isFinite(Number(amountPaid)) || Number(amountPaid) < 0) return showError('Enter the amount paid (0 or more).');
      if (roleTrainer() === 'owner' && !trainerId) return showError('Assign this client to an approved trainer.');

      const fd = new FormData();
      fd.append('full_name', fullName);
      fd.append('age', String(ageNumber));
      fd.append('gender', gender);
      fd.append('phone', phone);
      fd.append('email', email);
      fd.append('package_id', packageId);
      fd.append('start_date', startDate);
      fd.append('amount_paid', amountPaid);
      if (roleTrainer() === 'owner') fd.append('trainer_id', trainerId);
      if (state.photoFile) fd.append('photo', state.photoFile, state.photoFile.name);
      else if (state.removePhoto) fd.append('remove_photo', 'true');

      const submitBtn = document.getElementById('clientSubmitBtn');
      App.setButtonLoading(submitBtn, true);
      const wasEditing = Boolean(state.editing);
      const editingId = state.editing ? state.editing.id : null;

      try {
        const res = wasEditing
          ? await window.API.updateCustomer(editingId, fd)
          : await window.API.createCustomer(fd);
        App.closeModal('clientModal');
        App.toast(res.message || (wasEditing ? 'Client updated.' : 'Client added.'), 'success');
        if (!wasEditing) {
          // Make sure the newly created client is visible even if a filter was active.
          state.filters = emptyFilters();
          syncToolbarInputs();
        }
        document.dispatchEvent(new CustomEvent('clients:changed', { detail: { action: wasEditing ? 'updated' : 'created' } }));
        await loadCustomers();
      } catch (err) {
        showError(err.message || 'Could not save the client.');
      } finally {
        App.setButtonLoading(submitBtn, false);
      }
    });
  }

  /* ── Public actions ─────────────────────────────────────── */
  async function openNew() {
    try {
      await ensureMeta();
      if (!state.trainers.length && roleTrainer() === 'owner') {
        App.toast('Add and approve a trainer before adding clients.', 'info', 5000);
        return;
      }
      openForm(null);
    } catch (err) {
      App.toast(err.message || 'Could not open the client form.', 'error');
    }
  }

  async function openEdit(id) {
    try {
      await ensureMeta();
      let customer = state.customers.find((c) => Number(c.id) === Number(id));
      if (!customer) {
        const data = await window.API.customer(id);
        customer = data.customer;
      }
      if (!customer) throw new Error('Client not found.');
      openForm(customer);
    } catch (err) {
      App.toast(err.message || 'Could not open this client.', 'error');
    }
  }

  async function deleteClient(id) {
    const customer = state.customers.find((c) => Number(c.id) === Number(id));
    const name = customer ? customer.full_name : 'this client';
    const ok = await App.confirm({
      title: 'Delete client?',
      message: `${name} and all of their payment history will be permanently removed. This cannot be undone.`,
      confirmText: 'Delete Client',
      cancelText: 'Keep Client',
      danger: true
    });
    if (!ok) return false;
    try {
      const res = await window.API.deleteCustomer(id);
      App.toast(res.message || 'Client deleted.', 'success');
      document.dispatchEvent(new CustomEvent('clients:changed', { detail: { action: 'deleted' } }));
      await loadCustomers();
      return true;
    } catch (err) {
      App.toast(err.message || 'Could not delete the client.', 'error');
      return false;
    }
  }

  /* ── Clients CSV export ───────────────────────────────────── */
  function csvCell(value) {
    let text = String(value ?? '');
    // Guard against spreadsheet formula injection in free-text cells.
    if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  }

  function exportClientsCsv() {
    const list = state.customers;
    if (!list.length) {
      App.toast('There are no clients to export.', 'info');
      return;
    }
    const headers = [
      'ID',
      'Full Name',
      'Age',
      'Gender',
      'Phone',
      'Email',
      'Package',
      'Duration (days)',
      'Start Date',
      'End Date',
      'Days Left',
      'Status',
      'Total Paid (INR)',
      'Trainer',
      'Trainer Employee ID'
    ];
    const rows = list.map((c) =>
      [
        c.id,
        c.full_name,
        c.age,
        c.gender,
        c.phone,
        c.email || '',
        c.package_name,
        c.duration_days,
        c.start_date,
        c.end_date,
        c.days_left,
        c.status,
        Number(c.amount_paid) || 0,
        c.trainer_name || '',
        c.trainer_employee_id || ''
      ]
        .map(csvCell)
        .join(',')
    );
    const csv = `\uFEFF${headers.join(',')}\r\n${rows.join('\r\n')}\r\n`;
    App.download(`365-fitness-clients-${App.todayISO()}.csv`, csv, 'text/csv;charset=utf-8');
    App.toast(`Exported ${list.length} client${list.length === 1 ? '' : 's'} to CSV.`, 'success');
  }

  /* ── Client 360° profile drawer ───────────────────────────── */
  function detailAvatarMarkup(customer) {
    if (customer.photo_path) {
      return `<span class="drawer-avatar"><img src="${escapeHtml(customer.photo_path)}" alt="Photo of ${escapeHtml(customer.full_name)}"></span>`;
    }
    return `<span class="drawer-avatar" aria-hidden="true">${escapeHtml(App.initials(customer.full_name))}</span>`;
  }

  function ledgerMarkup(transactions) {
    const list = Array.isArray(transactions) ? transactions : [];
    if (!list.length) {
      return `<div class="drawer-empty">${icon('receipt')} No payments recorded yet.</div>`;
    }
    return `
      <div class="ledger-list">
        ${list
          .map((tr) => {
            const tone = tr.payment_type === 'Renewal' ? ' cyan' : tr.payment_type === 'Upgrade' ? ' magenta' : '';
            return `
              <div class="ledger-item">
                <span class="ledger-dot${tone}"></span>
                <div class="ledger-info">
                  <div class="ledger-top">
                    <b>${escapeHtml(tr.package_name || 'Membership')}</b>
                    ${App.paymentBadge(tr.payment_type)}
                  </div>
                  <span class="ledger-meta">${escapeHtml(App.formatDate(tr.payment_date))}${tr.notes ? ` \u00b7 ${escapeHtml(tr.notes)}` : ''}</span>
                </div>
                <span class="amount-cell">${formatINR(tr.amount)}</span>
              </div>`;
          })
          .join('')}
      </div>
    `;
  }

  function detailLoadingMarkup() {
    return `
      <div class="modal-backdrop" data-close-modal="clientDetailModal"></div>
      <div class="modal-dialog modal-drawer" role="dialog" aria-modal="true" aria-label="Client profile">
        <div class="drawer-hero">
          <div class="drawer-hero-top">
            <span class="eyebrow">Client 360&deg; profile</span>
            <button type="button" class="modal-close drawer-close" data-close-modal="clientDetailModal" aria-label="Close profile">${icon('x')}</button>
          </div>
          <div class="drawer-loading">
            <div class="skeleton" style="width: 78px; height: 78px; border-radius: 22px;"></div>
            <div style="flex:1;">
              <div class="skeleton skeleton-line" style="width: 55%; height: 22px;"></div>
              <div class="skeleton skeleton-line" style="width: 35%;"></div>
            </div>
          </div>
        </div>
        <div class="drawer-body">
          <div class="skeleton skeleton-row"></div>
          <div class="skeleton skeleton-row"></div>
          <div class="skeleton skeleton-row"></div>
        </div>
      </div>
    `;
  }

  function detailErrorMarkup(message) {
    return `
      <div class="modal-backdrop" data-close-modal="clientDetailModal"></div>
      <div class="modal-dialog modal-drawer" role="dialog" aria-modal="true" aria-label="Client profile">
        <div class="drawer-hero">
          <div class="drawer-hero-top">
            <span class="eyebrow">Client 360&deg; profile</span>
            <button type="button" class="modal-close drawer-close" data-close-modal="clientDetailModal" aria-label="Close profile">${icon('x')}</button>
          </div>
        </div>
        <div class="drawer-body">
          <div class="empty-state">
            <span class="empty-icon">${icon('alert')}</span>
            <h3>Could not load this profile</h3>
            <p>${escapeHtml(message)}</p>
            <button type="button" class="btn btn-glass btn-sm" data-close-modal="clientDetailModal">Close</button>
          </div>
        </div>
      </div>
    `;
  }

  function renderDetail(data) {
    const modal = document.getElementById('clientDetailModal');
    if (!modal) return;
    const c = data.customer;
    const transactions = Array.isArray(data.transactions) ? data.transactions : [];
    const progress = App.membershipProgress(c, state.today || App.todayISO());
    const waUrl = App.whatsappUrl(c.phone, App.renewalReminderMessage(c));
    const trainerLabel = `${c.trainer_name || '\u2014'}${c.trainer_employee_id ? ` (${c.trainer_employee_id})` : ''}`;
    const memberSince = c.created_at ? App.formatDate(c.created_at) : '\u2014';
    const paidTotal = transactions.reduce((sum, tr) => sum + (Number(tr.amount) || 0), 0);

    modal.innerHTML = `
      <div class="modal-backdrop" data-close-modal="clientDetailModal"></div>
      <div class="modal-dialog modal-drawer" role="dialog" aria-modal="true" aria-labelledby="clientDetailTitle">
        <div class="drawer-hero">
          <div class="drawer-hero-top">
            <span class="eyebrow">Client 360&deg; profile</span>
            <button type="button" class="modal-close drawer-close" data-close-modal="clientDetailModal" aria-label="Close profile">${icon('x')}</button>
          </div>
          <div class="drawer-identity">
            ${detailAvatarMarkup(c)}
            <div class="drawer-identity-text">
              <h2 id="clientDetailTitle">${escapeHtml(c.full_name)}</h2>
              <div class="drawer-badges">
                ${App.statusBadge(c.status)}
                <span class="drawer-id">Client #${escapeHtml(c.id)}</span>
              </div>
            </div>
          </div>
          <div class="drawer-progress">
            <div class="drawer-progress-head">
              <span>${escapeHtml(c.package_name)} &middot; ${escapeHtml(c.duration_days)} days</span>
              <b>${escapeHtml(App.daysLeftLabel(c.days_left))}</b>
            </div>
            <div class="drawer-progress-track"><i style="--w: ${progress.percent}%"></i></div>
            <div class="drawer-progress-foot">
              <span>${App.formatDate(c.start_date)}</span>
              <span>${progress.percent}% elapsed</span>
              <span>${App.formatDate(c.end_date)}</span>
            </div>
          </div>
        </div>

        <div class="drawer-body">
          <div class="drawer-actions">
            <button type="button" class="btn btn-primary btn-sm" data-action="renew-from-detail" data-id="${c.id}">${icon('refresh')} Quick Renew</button>
            ${
              waUrl
                ? `<a class="btn btn-outline btn-sm btn-wa" href="${escapeHtml(waUrl)}" target="_blank" rel="noopener noreferrer">${icon('whatsapp')} WhatsApp Reminder</a>`
                : ''
            }
            <a class="btn btn-glass btn-sm" href="tel:${escapeHtml(c.phone)}">${icon('phone')} Call</a>
            <button type="button" class="btn btn-glass btn-sm" data-action="edit-from-detail" data-id="${c.id}">${icon('edit')} Edit Client</button>
          </div>

          <div class="detail-grid">
            <div class="detail-item">
              <span>Package</span>
              <b>${escapeHtml(c.package_name)}</b>
              <small>${escapeHtml(c.duration_days)} days &middot; ${formatINR(c.package_price)}</small>
            </div>
            <div class="detail-item">
              <span>Total paid</span>
              <b class="detail-amount">${formatINR(c.amount_paid)}</b>
              <small>${transactions.length} payment${transactions.length === 1 ? '' : 's'} recorded</small>
            </div>
            <div class="detail-item">
              <span>Assigned trainer</span>
              <b>${escapeHtml(trainerLabel)}</b>
              <small>Member since ${escapeHtml(memberSince)}</small>
            </div>
            <div class="detail-item">
              <span>Phone</span>
              <b>${escapeHtml(c.phone)}</b>
              <small>${escapeHtml(c.email || 'No email provided')}</small>
            </div>
            <div class="detail-item">
              <span>Age / Gender</span>
              <b>${escapeHtml(c.age)} yrs &middot; ${escapeHtml(c.gender)}</b>
              <small>Joined ${App.formatDate(c.start_date)}</small>
            </div>
            <div class="detail-item">
              <span>Current period</span>
              <b>${App.formatDate(c.start_date, true)} \u2192 ${App.formatDate(c.end_date)}</b>
              <small>${escapeHtml(App.daysLeftLabel(c.days_left))}</small>
            </div>
          </div>

          <div class="ledger-section">
            <div class="ledger-head">
              <h3>${icon('receipt')} Payment history</h3>
              <span>${formatINR(paidTotal)} in ledger</span>
            </div>
            ${ledgerMarkup(transactions)}
          </div>
        </div>

        <div class="drawer-foot">
          <button type="button" class="btn btn-ghost btn-sm drawer-delete" data-action="delete-from-detail" data-id="${c.id}">${icon('trash')} Delete Client</button>
          <button type="button" class="btn btn-glass btn-sm" data-close-modal="clientDetailModal">Close</button>
        </div>
      </div>
    `;
  }

  async function openDetail(id) {
    const modal = document.getElementById('clientDetailModal');
    if (!modal) return;
    const seq = ++state.detailSeq;
    modal.innerHTML = detailLoadingMarkup();
    App.openModal(modal);
    try {
      const data = await window.API.customer(id);
      if (seq !== state.detailSeq || modal.hidden) return;
      if (!data || !data.customer) throw new Error('Client not found.');
      state.detail = data;
      renderDetail(data);
    } catch (err) {
      if (seq !== state.detailSeq) return;
      modal.innerHTML = detailErrorMarkup(err.message || 'Please try again.');
    }
  }

  /* ── Quick Renew modal ────────────────────────────────────── */
  function updateRenewPreview() {
    const el = document.getElementById('renewPreview');
    if (!el) return;
    const customer = state.renewing;
    if (!customer) return;
    const pkgSelect = document.getElementById('renewPackageId');
    const startInput = document.getElementById('renewStartDate');
    const amountInput = document.getElementById('renewAmount');
    const pkg = state.packages.find((p) => String(p.id) === String(pkgSelect && pkgSelect.value));
    const start = startInput ? startInput.value : '';
    const amountNum = Number(amountInput && amountInput.value);
    if (!pkg || !/^\d{4}-\d{2}-\d{2}$/.test(start)) {
      el.innerHTML = `${icon('calendar')}<span>Choose a package and start date to preview the new membership.</span>`;
      return;
    }
    const end = App.addDays(start, pkg.duration_days);
    const amount = Number.isFinite(amountNum) && amountNum >= 0 ? amountNum : 0;
    const newTotal = (Number(customer.amount_paid) || 0) + amount;
    el.innerHTML = `
      <div class="renew-preview-row">
        <span>New membership period</span>
        <b>${App.formatDate(start)} \u2192 ${App.formatDate(end)} <small>(${escapeHtml(pkg.duration_days)} days)</small></b>
      </div>
      <div class="renew-preview-row">
        <span>Payment to record</span>
        <b>${formatINR(amount)} <span class="badge badge-renewal">Renewal</span></b>
      </div>
      <div class="renew-preview-row">
        <span>New total paid</span>
        <b>${formatINR(newTotal)}</b>
      </div>
    `;
  }

  function renderRenewModal(customer) {
    const modal = document.getElementById('renewModal');
    if (!modal) return;
    const packages = Array.isArray(state.packages) ? state.packages : [];
    if (!packages.length) {
      App.toast('No active membership packages are available.', 'error');
      return;
    }
    const selectedPkg = packages.find((p) => Number(p.id) === Number(customer.package_id)) || packages[0];
    const today = state.today || App.todayISO();
    const currentEnd = String(customer.end_date || '').slice(0, 10);
    const continuing = currentEnd >= today;
    const defaultStart = continuing ? App.addDays(currentEnd, 1) : today;
    const defaultAmount = Number(selectedPkg.price) || 0;

    const packageOptions = packages
      .map((p) => {
        const selected = Number(p.id) === Number(selectedPkg.id);
        return `<option value="${p.id}" data-price="${Number(p.price)}" data-days="${Number(p.duration_days)}"${selected ? ' selected' : ''}>${escapeHtml(p.name)} \u2014 ${formatINR(p.price)} \u00b7 ${escapeHtml(p.duration_days)} days</option>`;
      })
      .join('');

    modal.innerHTML = `
      <div class="modal-backdrop" data-close-modal="renewModal"></div>
      <div class="modal-dialog modal-md" role="dialog" aria-modal="true" aria-labelledby="renewModalTitle">
        <div class="modal-head">
          <div>
            <p class="eyebrow">Quick Renewal</p>
            <h2 class="modal-title" id="renewModalTitle">RENEW <span class="text-gradient">MEMBERSHIP.</span></h2>
            <p class="modal-sub">Extend ${escapeHtml(customer.full_name)}'s plan and log the payment in one step.</p>
          </div>
          <button type="button" class="modal-close" data-close-modal="renewModal" aria-label="Close renewal form">${icon('x')}</button>
        </div>
        <form id="renewForm" novalidate>
          <div class="modal-body">
            <div class="renew-client-strip">
              ${App.customerAvatar(customer)}
              <div class="renew-client-info">
                <b>${escapeHtml(customer.full_name)}</b>
                <span>${escapeHtml(customer.package_name)} &middot; ends ${App.formatDate(customer.end_date)} &middot; paid ${formatINR(customer.amount_paid)} so far</span>
              </div>
              ${App.statusBadge(customer.status)}
            </div>
            <div class="form-grid">
              <div class="field span-2">
                <label for="renewPackageId">Renewal package</label>
                <select id="renewPackageId" name="package_id" required>${packageOptions}</select>
              </div>
              <div class="field">
                <label for="renewStartDate">New start date</label>
                <input type="date" id="renewStartDate" name="start_date" value="${escapeHtml(defaultStart)}" required>
                <span class="field-hint">${continuing ? 'Defaults to the day after the current plan ends.' : 'Current plan ended, so it starts today.'}</span>
              </div>
              <div class="field">
                <label for="renewAmount">Amount received (\u20b9)</label>
                <input type="number" id="renewAmount" name="amount" min="0" max="10000000" step="0.01" inputmode="decimal" value="${escapeHtml(defaultAmount)}" required>
                <span class="field-hint">Logged as a Renewal payment.</span>
              </div>
              <div class="field span-2">
                <label for="renewNotes">Payment note <span class="label-optional">optional</span></label>
                <input type="text" id="renewNotes" name="notes" maxlength="200" placeholder="e.g. UPI reference, cash, package upgrade note" autocomplete="off">
              </div>
              <div class="span-2 renew-preview" id="renewPreview"></div>
            </div>
            <p class="form-error" id="renewFormError" role="alert" hidden></p>
          </div>
          <div class="modal-foot">
            <button type="button" class="btn btn-ghost" data-close-modal="renewModal">Cancel</button>
            <button type="submit" class="btn btn-primary" id="renewSubmitBtn">${icon('check')} Confirm Renewal</button>
          </div>
        </form>
      </div>
    `;

    App.openModal('renewModal');
    updateRenewPreview();

    const form = document.getElementById('renewForm');
    const pkgSelect = document.getElementById('renewPackageId');
    const startInput = document.getElementById('renewStartDate');
    const amountInput = document.getElementById('renewAmount');
    const notesInput = document.getElementById('renewNotes');
    const errorEl = document.getElementById('renewFormError');
    const submitBtn = document.getElementById('renewSubmitBtn');
    if (!form) return;

    const showError = (message) => {
      if (!errorEl) {
        App.toast(message, 'error');
        return;
      }
      errorEl.textContent = message;
      errorEl.hidden = false;
      errorEl.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    };

    if (pkgSelect) {
      pkgSelect.addEventListener('change', () => {
        const pkg = packages.find((p) => String(p.id) === pkgSelect.value);
        if (pkg && amountInput) amountInput.value = Number(pkg.price);
        updateRenewPreview();
      });
    }
    if (startInput) startInput.addEventListener('change', updateRenewPreview);
    if (amountInput) amountInput.addEventListener('input', updateRenewPreview);

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (errorEl) {
        errorEl.hidden = true;
        errorEl.textContent = '';
      }
      const pkgId = pkgSelect ? pkgSelect.value : '';
      const startDate = startInput ? startInput.value : '';
      const amountRaw = amountInput ? amountInput.value.trim() : '';
      const notes = notesInput ? notesInput.value.trim() : '';
      if (!pkgId) return showError('Choose a package for the renewal.');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate)) return showError('Choose a valid start date.');
      if (amountRaw === '' || !Number.isFinite(Number(amountRaw)) || Number(amountRaw) < 0) {
        return showError('Enter the amount received (0 or more).');
      }
      const returnId = state.renewReturnDetail;
      const current = state.renewing;
      if (!current) return showError('This renewal session expired. Close and try again.');

      App.setButtonLoading(submitBtn, true);
      try {
        const res = await window.API.renewCustomer(current.id, {
          package_id: pkgId,
          start_date: startDate,
          amount: amountRaw,
          notes
        });
        App.closeModal('renewModal');
        App.toast(res.message || 'Membership renewed.', 'success');
        state.renewing = null;
        state.renewReturnDetail = null;
        document.dispatchEvent(new CustomEvent('clients:changed', { detail: { action: 'renewed', id: current.id } }));
        await loadCustomers();
        if (returnId) openDetail(returnId);
      } catch (err) {
        showError(err.message || 'Could not renew this membership.');
      } finally {
        App.setButtonLoading(submitBtn, false);
      }
    });
  }

  async function openRenew(id, options = {}) {
    try {
      await ensureMeta();
      const data = await window.API.customer(id);
      const customer = data && data.customer;
      if (!customer) throw new Error('Client not found.');
      state.renewing = customer;
      state.renewReturnDetail = options.returnToDetail ? Number(customer.id) : null;
      renderRenewModal(customer);
    } catch (err) {
      state.renewing = null;
      state.renewReturnDetail = null;
      App.toast(err.message || 'Could not open the renewal form.', 'error');
    }
  }

  function setTrainers(trainers) {
    if (!Array.isArray(trainers)) return;
    state.trainers = trainers;
    const select = document.getElementById('clientTrainer');
    if (select) {
      const current = select.value;
      select.innerHTML = optionList(
        trainers.map((t) => ({ value: t.id, label: `${t.name} (${t.employee_id})` })),
        current,
        'All trainers'
      );
    }
  }

  /* ── Events ─────────────────────────────────────────────── */
  function init() {
    if (state.initialised) return;
    state.initialised = true;

    const root = document.getElementById('clientsRoot');
    if (root) {
      root.addEventListener('click', (event) => {
        const btn = event.target.closest('[data-action]');
        if (!btn) return;
        const action = btn.getAttribute('data-action');
        if (action === 'add-client') openNew();
        else if (action === 'view-client') openDetail(btn.dataset.id);
        else if (action === 'renew-client') openRenew(btn.dataset.id);
        else if (action === 'edit-client') openEdit(btn.dataset.id);
        else if (action === 'delete-client') deleteClient(btn.dataset.id);
        else if (action === 'export-clients') exportClientsCsv();
        else if (action === 'clear-filters') clearFilters(true);
        else if (action === 'retry-load') loadCustomers();
        else if (action === 'retry-render') render(state.rootId, { role: currentRole() });
      });

      root.addEventListener('input', (event) => {
        if (event.target.id !== 'clientSearch') return;
        state.filters.search = event.target.value;
        clearTimeout(state.filterTimer);
        state.filterTimer = setTimeout(loadCustomers, 320);
      });

      root.addEventListener('change', (event) => {
        const id = event.target.id;
        if (id === 'clientStatus') {
          state.filters.status = event.target.value;
          loadCustomers();
        } else if (id === 'clientPackage') {
          state.filters.package_id = event.target.value;
          loadCustomers();
        } else if (id === 'clientTrainer') {
          state.filters.trainer_id = event.target.value;
          loadCustomers();
        }
      });
    }

    const detailModal = document.getElementById('clientDetailModal');
    if (detailModal) {
      detailModal.addEventListener('click', async (event) => {
        const btn = event.target.closest('[data-action]');
        if (!btn) return;
        const action = btn.getAttribute('data-action');
        const id = btn.dataset.id;
        if (action === 'renew-from-detail') {
          App.closeModal('clientDetailModal');
          openRenew(id, { returnToDetail: true });
        } else if (action === 'edit-from-detail') {
          App.closeModal('clientDetailModal');
          openEdit(id);
        } else if (action === 'delete-from-detail') {
          const ok = await deleteClient(id);
          if (ok) App.closeModal('clientDetailModal');
        }
      });
    }

    document.addEventListener('modal:closed', (event) => {
      const id = event.detail && event.detail.id;
      if (id === 'clientModal') cleanupModalState();
      else if (id === 'renewModal') {
        state.renewing = null;
        state.renewReturnDetail = null;
      } else if (id === 'clientDetailModal') {
        state.detailSeq += 1;
        state.detail = null;
      }
    });
  }

  window.Clients = {
    init,
    render,
    openNew,
    openEdit,
    openDetail,
    openRenew,
    exportCsv: exportClientsCsv,
    setTrainers,
    setRole,
    reload: loadCustomers
  };
})();
