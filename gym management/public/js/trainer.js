(function () {
  let packages = [];
  let customers = [];
  let ownerCustomers = [];
  let capturedPhotoBlob = null;
  let currentRole = 'trainer';

  function esc(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
  function badge(status) {
    const cls = status === 'Active' ? 'badge-active' : status === 'Expiring Soon' ? 'badge-soon' : 'badge-expired';
    return `<span class="badge ${cls}">${esc(status)}</span>`;
  }
  function money(v) { return '₹' + Number(v || 0).toLocaleString('en-IN'); }

  async function loadPackages() {
    const data = await API.get('/api/packages');
    packages = data.packages || [];
    const sel = document.getElementById('customerPackage');
    sel.innerHTML = '<option value="">Select package</option>' + packages.map(p => `<option value="${p.id}" data-price="${p.price}">${esc(p.name)} - ₹${Number(p.price).toLocaleString('en-IN')}</option>`).join('');
    return packages;
  }

  async function loadCustomers() {
    const q = document.getElementById('customerSearch').value.trim();
    const status = document.getElementById('statusFilter').value;
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (status) params.set('status', status);
    const data = await API.get('/api/customers?' + params.toString());
    customers = data.customers || [];
    render();
  }

  function render() {
    const tbody = document.getElementById('customerTableBody');
    if (!customers.length) {
      tbody.innerHTML = '<tr><td colspan="12" style="text-align:center;color:#9aa7b7;padding:2rem;">No customers found.</td></tr>';
      return;
    }
    tbody.innerHTML = customers.map(c => `
      <tr>
        <td>${c.photo_path ? `<img src="${esc(c.photo_path)}" alt="photo" class="avatar-sm">` : '<span style="color:#9aa7b7">-</span>'}</td>
        <td>${esc(c.full_name)}</td><td>${esc(c.age)}</td><td>${esc(c.gender)}</td>
        <td>${esc(c.phone)}</td><td>${esc(c.email)}</td><td>${esc(c.package_name)}</td>
        <td>${esc(String(c.start_date).slice(0,10))}</td><td>${esc(String(c.end_date).slice(0,10))}</td><td>${money(c.amount_paid)}</td>
        <td>${badge(c.status)}${Number(c.balance_due || 0) > 0 ? ` <span class="badge badge-expired" style="font-size:.7rem;margin-left:.3rem;">Due ₹${Number(c.balance_due).toLocaleString('en-IN')}</span>` : ''}</td>
        <td><div class="actions">
          <button class="btn btn-primary btn-sm" data-view="${c.id}">View</button>
          <button class="btn btn-ghost btn-sm" data-progress="${c.id}" data-name="${esc(c.full_name)}">Progress</button>
          <button class="btn btn-ghost btn-sm" data-edit="${c.id}">Edit</button>
          <button class="btn btn-ghost btn-sm" data-del="${c.id}" style="color:#ff9aa2;">Delete</button>
        </div></td>
      </tr>`).join('');
  }

  async function openModal(customer) {
    if (!packages.length) {
      try { await loadPackages(); } catch { /* message shown on save */ }
    }
    document.getElementById('customerFormMsg').className = 'msg';
    document.getElementById('customerFormMsg').textContent = '';
    const form = document.getElementById('customerForm');
    form.reset();
    capturedPhotoBlob = null;
    document.getElementById('capturedPhotoPreview').style.display = 'none';
    document.getElementById('capturedPhotoPreview').src = '';
    document.getElementById('webcamVideo').style.display = 'none';
    document.getElementById('webcamCanvas').style.display = 'none';
    document.getElementById('webcamStatus').textContent = '';
    document.getElementById('customerModalTitle').textContent = customer ? 'Edit Customer' : 'Add Customer';
    form.elements.id.value = customer ? customer.id : '';

    if (customer) {
      form.elements.fullName.value = customer.full_name;
      form.elements.age.value = customer.age;
      form.elements.gender.value = customer.gender;
      form.elements.phone.value = customer.phone;
      form.elements.email.value = customer.email;
      form.elements.packageId.value = customer.package_id;
      form.elements.startDate.value = String(customer.start_date).slice(0, 10);
      form.elements.amountPaid.value = customer.amount_paid;
      if (customer.photo_path) {
        const img = document.getElementById('capturedPhotoPreview');
        img.src = customer.photo_path;
        img.style.display = 'block';
      }
    } else {
      form.elements.startDate.value = new Date().toISOString().slice(0, 10);
    }

    const wrap = document.getElementById('trainerSelectWrap');
    const trainerSel = document.getElementById('customerTrainer');
    if (currentRole === 'owner') {
      wrap.style.display = 'block';
      try {
        const data = await API.get('/api/owner/trainers');
        const trainers = (data.trainers || []).filter(t => t.status === 'approved');
        trainerSel.innerHTML = trainers.map(t => `<option value="${t.id}">${esc(t.name)} (${esc(t.employee_id)})</option>`).join('');
        if (customer && customer.trainer_id) trainerSel.value = String(customer.trainer_id);
      } catch (e) { trainerSel.innerHTML = '<option value="">No trainers</option>'; }
    } else {
      wrap.style.display = 'none';
      trainerSel.innerHTML = '';
    }

    document.getElementById('customerModal').classList.remove('hidden');
  }

  function closeModal() { stopWebcam(); document.getElementById('customerModal').classList.add('hidden'); }

  async function saveCustomer(e) {
    e.preventDefault();
    const f = e.target.elements;
    const fd = new FormData();
    fd.append('fullName', f.fullName.value.trim());
    fd.append('age', f.age.value);
    fd.append('gender', f.gender.value);
    fd.append('phone', f.phone.value.trim());
    fd.append('email', f.email.value.trim());
    fd.append('packageId', f.packageId.value);
    fd.append('startDate', f.startDate.value || new Date().toISOString().slice(0, 10));
    fd.append('amountPaid', f.amountPaid.value || '0');
    if (currentRole === 'owner' && f.trainerId && f.trainerId.value) fd.append('trainerId', f.trainerId.value);
    if (capturedPhotoBlob) fd.append('photo', capturedPhotoBlob, 'captured.jpg');
    else if (f.photo && f.photo.files && f.photo.files[0]) fd.append('photo', f.photo.files[0]);

    const id = f.id.value;
    try {
      if (id) await API.request('/api/customers/' + id, { method: 'PUT', body: fd });
      else await API.request('/api/customers', { method: 'POST', body: fd });
      window.UI.toast(id ? 'Customer updated' : 'Customer added');
      closeModal();
      await loadCustomers();
      if (currentRole === 'owner') await loadOwnerCustomers();
    } catch (err) { window.UI.setMsg('customerFormMsg', err.message, 'error'); }
  }

  async function onTableClick(e) {
    const view = e.target.closest('[data-view]');
    const edit = e.target.closest('[data-edit]');
    const del = e.target.closest('[data-del]');
    const progress = e.target.closest('[data-progress]');
    if (view) {
      const c = customers.find(x => String(x.id) === view.dataset.view);
      if (c) openDetails(c);
      return;
    }
    if (progress) {
      openProgress(progress.dataset.progress, progress.dataset.name);
      return;
    }
    if (edit) {
      const c = customers.find(x => String(x.id) === edit.dataset.edit);
      if (c) openModal(c);
    }
    if (del) {
      const id = del.dataset.del;
      if (!confirm('Delete this customer record?')) return;
      try { await API.del('/api/customers/' + id); window.UI.toast('Customer deleted'); await loadCustomers(); }
      catch (err) { window.UI.toast(err.message, true); }
    }
  }

  function daysLeftLabel(endDate) {
    const end = new Date(String(endDate).slice(0, 10) + 'T00:00:00');
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const diff = Math.round((end - startOfToday) / 86400000);
    if (diff > 0) return `${diff} day${diff === 1 ? '' : 's'} left`;
    if (diff === 0) return 'Expires today';
    return `Expired ${Math.abs(diff)} day${Math.abs(diff) === 1 ? '' : 's'} ago`;
  }

  function detailItem(label, valueHtml) {
    return `<div><span class="details-label">${esc(label)}</span><span class="details-value">${valueHtml}</span></div>`;
  }

  function openDetails(c) {
    if (!c) return;
    const body = document.getElementById('customerDetailsBody');
    document.getElementById('customerDetailsTitle').textContent = c.full_name || 'Client Details';
    const phone = c.phone ? `<a href="tel:${esc(c.phone)}">${esc(c.phone)}</a>` : '-';
    const email = c.email ? `<a href="mailto:${esc(c.email)}">${esc(c.email)}</a>` : '-';
    const trainer = c.trainer_name || (currentRole === 'trainer' ? 'You' : '-');
    const photo = c.photo_path
      ? `<img class="details-photo" src="${esc(c.photo_path)}" alt="Client photo">`
      : '<div class="details-photo-empty">No photo</div>';
    const balanceDue = Number(c.balance_due || 0);
    const balanceHtml = balanceDue > 0
      ? `<span style="color:#ff9aa2;font-weight:700;">Balance due: ₹${balanceDue.toLocaleString('en-IN')}</span>`
      : '<span style="color:#d9f99d;">No balance due</span>';
    const amountPaidHtml = `₹${Number(c.amount_paid || 0).toLocaleString('en-IN')}`;
    const actionButtons = currentRole === 'owner'
      ? `<div class="form-actions" style="margin-top:1rem;display:flex;gap:.5rem;flex-wrap:wrap;">
           <button type="button" class="btn btn-primary btn-sm" onclick="quickPayment(${c.id})">Record Payment</button>
           <button type="button" class="btn btn-ghost btn-sm" onclick="quickRenewal(${c.id})">Renew Membership</button>
         </div>`
      : '';
    body.innerHTML = `
      <div class="details-top">
        ${photo}
        <div>
          <div class="details-value" style="font-size:1.2rem;font-weight:600;margin-bottom:.4rem;">${esc(c.full_name)}</div>
          <div>${badge(c.status)} ${balanceHtml}</div>
          <p class="muted" style="margin-top:.55rem;font-size:.85rem;">${esc(daysLeftLabel(c.end_date))}</p>
        </div>
      </div>
      <div class="details-grid">
        ${detailItem('Phone', phone)}
        ${detailItem('Email', email)}
        ${detailItem('Age', c.age ? esc(String(c.age)) : '-')}
        ${detailItem('Gender', c.gender ? esc(c.gender) : '-')}
        ${detailItem('Package', c.package_name ? esc(c.package_name) : '-')}
        ${detailItem('Trainer', esc(trainer))}
        ${detailItem('Start Date', esc(String(c.start_date).slice(0, 10)))}
        ${detailItem('End Date', esc(String(c.end_date).slice(0, 10)))}
        ${detailItem('Amount Paid', amountPaidHtml)}
        ${detailItem('Balance Due', balanceDue > 0 ? `₹${balanceDue.toLocaleString('en-IN')}` : '₹0')}
        ${detailItem('Status', esc(c.status))}
      </div>
      ${actionButtons}`;
    document.getElementById('customerDetailsModal').classList.remove('hidden');
  }

  window.quickPayment = async (id) => {
    const amount = prompt('Enter payment amount (₹):');
    if (!amount || isNaN(Number(amount)) || Number(amount) <= 0) return;
    try {
      await API.post(`/api/owner/customers/${id}/payment`, { amount: Number(amount), paymentType: 'Other', notes: 'Payment from client details' });
      window.UI.toast('Payment recorded');
      document.getElementById('customerDetailsModal').classList.add('hidden');
      await loadOwnerCustomers();
      await loadStatsSafe();
    } catch (err) { window.UI.toast(err.message, true); }
  };

  window.quickRenewal = async (id) => {
    const pkgId = prompt('Enter package ID for renewal:');
    if (!pkgId || isNaN(Number(pkgId))) return;
    const amount = prompt('Enter amount paid (₹):');
    if (!amount || isNaN(Number(amount))) return;
    try {
      await API.post(`/api/owner/customers/${id}/renewal`, { packageId: Number(pkgId), amountPaid: Number(amount), paymentType: 'Renewal' });
      window.UI.toast('Membership renewed');
      document.getElementById('customerDetailsModal').classList.add('hidden');
      await loadOwnerCustomers();
      await loadStatsSafe();
    } catch (err) { window.UI.toast(err.message, true); }
  };

  function closeDetails() {
    document.getElementById('customerDetailsModal').classList.add('hidden');
    document.getElementById('customerDetailsBody').innerHTML = '';
  }

  // Webcam
  let webcamStream = null;
  async function startWebcam() {
    try {
      webcamStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      const video = document.getElementById('webcamVideo');
      video.srcObject = webcamStream;
      video.style.display = 'block';
      document.getElementById('webcamStatus').textContent = 'Camera started. Click Capture.';
    } catch (err) { document.getElementById('webcamStatus').textContent = 'Camera not available: ' + err.message; }
  }
  function stopWebcam() {
    if (webcamStream) { webcamStream.getTracks().forEach(t => t.stop()); webcamStream = null; }
    const video = document.getElementById('webcamVideo');
    video.srcObject = null; video.style.display = 'none';
    document.getElementById('webcamCanvas').style.display = 'none';
  }
  function capturePhoto() {
    const video = document.getElementById('webcamVideo');
    const canvas = document.getElementById('webcamCanvas');
    if (!video.srcObject) { document.getElementById('webcamStatus').textContent = 'Start camera first.'; return; }
    canvas.width = video.videoWidth || 220; canvas.height = video.videoHeight || 160;
    canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.style.display = 'block';
    canvas.toBlob((blob) => {
      capturedPhotoBlob = blob;
      const preview = document.getElementById('capturedPhotoPreview');
      preview.src = URL.createObjectURL(blob);
      preview.style.display = 'block';
      document.getElementById('webcamStatus').textContent = 'Photo captured.';
    }, 'image/jpeg');
  }

  // Progress photos and body measurements
  let progressCustomerId = null;

  function renderProgress(entries) {
    const list = document.getElementById('progressList');
    if (!entries.length) {
      list.innerHTML = '<p class="muted">No progress entries yet. Add the first one above.</p>';
      return;
    }
    const fields = [
      ['Weight', 'weight_kg', 'kg'],
      ['Body fat', 'body_fat_pct', '%'],
      ['Chest', 'chest_cm', 'cm'],
      ['Waist', 'waist_cm', 'cm'],
      ['Hips', 'hips_cm', 'cm'],
      ['Arms', 'arms_cm', 'cm'],
      ['Thighs', 'thighs_cm', 'cm']
    ];
    list.innerHTML = entries.map((entry) => {
      const metrics = fields
        .filter(([, key]) => entry[key] !== null && entry[key] !== undefined && entry[key] !== '')
        .map(([label, key, unit]) => `<span><strong>${Number(entry[key]).toLocaleString('en-IN')}</strong> ${unit} <em>${label}</em></span>`)
        .join('');
      return `<article class="progress-entry">
        <div class="progress-entry-head">
          <div><strong>${esc(String(entry.entry_date).slice(0, 10))}</strong><span class="muted"> recorded by ${esc(entry.recorded_by_role)}</span></div>
          <button class="btn btn-ghost btn-sm" data-progress-del="${entry.id}" style="color:#ff9aa2;">Delete</button>
        </div>
        ${metrics ? `<div class="progress-metrics">${metrics}</div>` : ''}
        ${entry.notes ? `<p class="progress-notes">${esc(entry.notes)}</p>` : ''}
        ${entry.photo_path ? `<a class="progress-photo-link" href="${esc(entry.photo_path)}" target="_blank" rel="noopener"><img class="progress-photo" src="${esc(entry.photo_path)}" alt="Progress photo"></a>` : ''}
      </article>`;
    }).join('');
  }

  async function loadProgress() {
    const list = document.getElementById('progressList');
    if (!progressCustomerId) return;
    list.innerHTML = '<p class="muted">Loading progress...</p>';
    try {
      const data = await API.get(`/api/customers/${progressCustomerId}/progress`);
      renderProgress(data.entries || []);
    } catch (err) {
      list.innerHTML = `<p class="muted">${esc(err.message)}</p>`;
    }
  }

  async function openProgress(id, name) {
    progressCustomerId = Number(id);
    const form = document.getElementById('progressForm');
    form.reset();
    form.elements.customerId.value = id;
    form.elements.entryDate.value = new Date().toISOString().slice(0, 10);
    document.getElementById('progressModalTitle').textContent = name ? `${name} - Progress` : 'Client Progress';
    window.UI.setMsg('progressMsg', '', '');
    document.getElementById('progressModal').classList.remove('hidden');
    await loadProgress();
  }

  function closeProgress() {
    document.getElementById('progressModal').classList.add('hidden');
    document.getElementById('progressForm').reset();
    progressCustomerId = null;
  }

  async function saveProgress(e) {
    e.preventDefault();
    if (!progressCustomerId) return;
    const form = e.target;
    const fd = new FormData(form);
    fd.delete('customerId');
    try {
      await API.request(`/api/customers/${progressCustomerId}/progress`, { method: 'POST', body: fd });
      form.reset();
      form.elements.customerId.value = String(progressCustomerId);
      form.elements.entryDate.value = new Date().toISOString().slice(0, 10);
      window.UI.setMsg('progressMsg', 'Progress saved.', 'success');
      window.UI.toast('Progress saved');
      await loadProgress();
    } catch (err) {
      window.UI.setMsg('progressMsg', err.message, 'error');
    }
  }

  function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }

  async function loadOwnerCustomers() {
    const q = document.getElementById('ownerCustomerSearch').value.trim();
    const status = document.getElementById('ownerStatusFilter').value;
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (status) params.set('status', status);
    const data = await API.get('/api/owner/customers?' + params.toString());
    const rows = data.customers || [];
    ownerCustomers = rows;
    const tbody = document.getElementById('ownerCustomerTableBody');
    if (!rows.length) { tbody.innerHTML = '<tr><td colspan="8" style="text-align:center;color:#9aa7b7;padding:2rem;">No clients found.</td></tr>'; return; }
    tbody.innerHTML = rows.map(c => `
      <tr>
        <td>${c.photo_path ? `<img src="${esc(c.photo_path)}" alt="photo" class="avatar-sm">` : '<span style="color:#9aa7b7">-</span>'}</td>
        <td>${esc(c.full_name)}</td><td>${esc(c.trainer_name || '-')}</td><td>${esc(c.phone)}</td><td>${esc(c.package_name)}</td>
        <td>${esc(String(c.end_date).slice(0,10))}</td>
        <td>${badge(c.status)}${Number(c.balance_due || 0) > 0 ? ` <span class="badge badge-expired" style="font-size:.7rem;margin-left:.3rem;">Due ₹${Number(c.balance_due).toLocaleString('en-IN')}</span>` : ''}</td>
        <td><div class="actions">
          <button class="btn btn-primary btn-sm" data-owner-view="${c.id}">View</button>
          <button class="btn btn-ghost btn-sm" data-owner-pay="${c.id}" data-name="${esc(c.full_name)}" data-due="${Number(c.balance_due || 0)}">Pay</button>
          <button class="btn btn-ghost btn-sm" data-owner-renew="${c.id}" data-name="${esc(c.full_name)}">Renew</button>
          <button class="btn btn-ghost btn-sm" data-owner-progress="${c.id}" data-name="${esc(c.full_name)}">Progress</button>
          <button class="btn btn-ghost btn-sm" data-owner-edit="${c.id}">Edit</button>
          <button class="btn btn-ghost btn-sm" data-owner-del="${c.id}" style="color:#ff9aa2;">Delete</button>
        </div></td>
      </tr>`).join('');
  }

  function init() {
    document.getElementById('addCustomerBtn').addEventListener('click', () => openModal(null));
    const ownerAdd = document.getElementById('ownerAddCustomerBtn');
    if (ownerAdd) ownerAdd.addEventListener('click', () => openModal(null));
    document.getElementById('closeCustomerModal').addEventListener('click', closeModal);
    document.getElementById('cancelCustomerModal').addEventListener('click', closeModal);
    document.getElementById('customerForm').addEventListener('submit', saveCustomer);
    document.getElementById('customerTableBody').addEventListener('click', onTableClick);
    document.getElementById('ownerCustomerTableBody').addEventListener('click', async (e) => {
      const view = e.target.closest('[data-owner-view]');
      const pay = e.target.closest('[data-owner-pay]');
      const renew = e.target.closest('[data-owner-renew]');
      const del = e.target.closest('[data-owner-del]');
      const edit = e.target.closest('[data-owner-edit]');
      const progress = e.target.closest('[data-owner-progress]');
      if (view) {
        const c = ownerCustomers.find(x => String(x.id) === view.dataset.ownerView);
        if (c) openDetails(c);
        return;
      }
      if (pay) {
        const c = ownerCustomers.find(x => String(x.id) === pay.dataset.ownerPay);
        if (c) {
          const amount = prompt(`Enter payment amount for ${c.name} (balance due: ₹${pay.dataset.due}):`);
          if (!amount || isNaN(Number(amount)) || Number(amount) <= 0) return;
          try {
            await API.post(`/api/owner/customers/${c.id}/payment`, { amount: Number(amount), paymentType: 'Other', notes: 'Partial payment via dashboard' });
            window.UI.toast('Payment recorded');
            await loadOwnerCustomers();
            await loadStatsSafe();
          } catch (err) { window.UI.toast(err.message, true); }
        }
        return;
      }
      if (renew) {
        const c = ownerCustomers.find(x => String(x.id) === renew.dataset.ownerRenew);
        if (c) {
          const pkgId = prompt(`Enter package ID for renewal for ${c.name}:`);
          if (!pkgId || isNaN(Number(pkgId))) return;
          const amount = prompt(`Enter amount paid (₹):`);
          if (!amount || isNaN(Number(amount))) return;
          try {
            await API.post(`/api/owner/customers/${c.id}/renewal`, { packageId: Number(pkgId), amountPaid: Number(amount), paymentType: 'Renewal' });
            window.UI.toast('Membership renewed');
            await loadOwnerCustomers();
            await loadStatsSafe();
          } catch (err) { window.UI.toast(err.message, true); }
        }
        return;
      }
      if (del) {
        openProgress(progress.dataset.ownerProgress, progress.dataset.name);
        return;
      }
      if (del) {
        if (!confirm('Delete this client?')) return;
        try { await API.del('/api/owner/customers/' + del.dataset.ownerDel); window.UI.toast('Client deleted'); await loadOwnerCustomers(); await loadStatsSafe(); }
        catch (err) { window.UI.toast(err.message, true); }
      }
      if (edit) {
        try {
          const data = await API.get('/api/owner/customers');
          const c = (data.customers||[]).find(x => String(x.id) === edit.dataset.ownerEdit);
          if (c) openModal(c);
        } catch (err) { window.UI.toast(err.message, true); }
      }
    });
    document.getElementById('customerSearch').addEventListener('input', debounce(loadCustomers, 300));
    document.getElementById('statusFilter').addEventListener('change', loadCustomers);
    document.getElementById('startWebcam').addEventListener('click', startWebcam);
    document.getElementById('stopWebcam').addEventListener('click', stopWebcam);
    document.getElementById('capturePhoto').addEventListener('click', capturePhoto);
    document.getElementById('closeProgressModal').addEventListener('click', closeProgress);
    document.getElementById('cancelProgressBtn').addEventListener('click', closeProgress);
    document.getElementById('closeCustomerDetails').addEventListener('click', closeDetails);
    document.getElementById('closeCustomerDetailsBtn').addEventListener('click', closeDetails);
    document.getElementById('progressForm').addEventListener('submit', saveProgress);
    document.getElementById('progressList').addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-progress-del]');
      if (!btn || !progressCustomerId) return;
      if (!confirm('Delete this progress entry?')) return;
      try {
        await API.del(`/api/customers/${progressCustomerId}/progress/${btn.dataset.progressDel}`);
        window.UI.toast('Progress entry deleted');
        await loadProgress();
      } catch (err) { window.UI.toast(err.message, true); }
    });
    document.getElementById('customerPackage').addEventListener('change', (e) => {
      const opt = e.target.selectedOptions[0];
      if (opt && opt.dataset.price && !document.getElementById('customerForm').elements.id.value) {
        document.getElementById('customerForm').elements.amountPaid.value = opt.dataset.price;
      }
    });
  }

  async function loadStatsSafe() { try { if (window.Owner && API.getUser()?.role === 'owner') await window.Owner.load(); } catch {} }

  async function load() { await loadPackages(); await loadCustomers(); }

  window.Trainer = { init, load, loadPackages, setRole: (r) => { currentRole = r; }, loadOwnerCustomers, openModal };
})();
