(function () {
  let packages = [];
  let customers = [];

  function esc(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
  function badge(status) {
    const cls = status === 'Active' ? 'badge-active' : status === 'Expiring Soon' ? 'badge-soon' : 'badge-expired';
    return `<span class="badge ${cls}">${esc(status)}</span>`;
  }

  async function loadPackages() {
    if (packages.length) return packages;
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
        <td>${c.photo_path ? `<img src="${esc(c.photo_path)}" alt="photo" style="width:40px;height:40px;object-fit:cover;border-radius:8px;border:1px solid rgba(255,255,255,0.1)">` : '<span style="color:#9aa7b7">—</span>'}</td>
        <td>${esc(c.full_name)}</td><td>${esc(c.age)}</td><td>${esc(c.gender)}</td>
        <td>${esc(c.phone)}</td><td>${esc(c.email)}</td><td>${esc(c.package_name)}</td>
        <td>${esc(c.start_date)}</td><td>${esc(c.end_date)}</td><td>₹${Number(c.amount_paid).toLocaleString('en-IN')}</td>
        <td>${badge(c.status)}</td>
        <td><div class="actions">
          <button class="btn btn-ghost btn-sm" data-edit="${c.id}">Edit</button>
          <button class="btn btn-ghost btn-sm" data-del="${c.id}" style="color:#ff9aa2;">Delete</button>
        </div></td>
      </tr>`).join('');
  }

  function openModal(customer) {
    document.getElementById('customerFormMsg').className = 'msg';
    document.getElementById('customerFormMsg').textContent = '';
    const form = document.getElementById('customerForm');
    form.reset();
    document.getElementById('customerModalTitle').textContent = customer ? 'Edit Customer' : 'Add Customer';
    form.elements.id.value = customer ? customer.id : '';
    if (customer) {
      form.elements.fullName.value = customer.full_name;
      form.elements.age.value = customer.age;
      form.elements.gender.value = customer.gender;
      form.elements.phone.value = customer.phone;
      form.elements.email.value = customer.email;
      form.elements.packageId.value = customer.package_id;
      form.elements.startDate.value = String(customer.start_date).slice(0,10);
      form.elements.amountPaid.value = customer.amount_paid;
      form.elements.password.value = '';
    } else {
      form.elements.startDate.value = new Date().toISOString().slice(0,10);
    }
    document.getElementById('customerModal').classList.remove('hidden');
  }

  function closeModal() { document.getElementById('customerModal').classList.add('hidden'); }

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
    fd.append('startDate', f.startDate.value);
    fd.append('amountPaid', f.amountPaid.value);
    if (f.password.value) fd.append('password', f.password.value);
    if (f.photo && f.photo.files[0]) fd.append('photo', f.photo.files[0]);
    const id = f.id.value;
    try {
      if (id) await API.put('/api/customers/' + id, fd);
      else await API.post('/api/customers', fd);
      window.UI.toast(id ? 'Customer updated' : 'Customer added');
      closeModal();
      await loadCustomers();
    } catch (err) { window.UI.setMsg('customerFormMsg', err.message, 'error'); }
  }

  async function onTableClick(e) {
    const edit = e.target.closest('[data-edit]');
    const del = e.target.closest('[data-del]');
    if (edit) {
      const c = customers.find(x => String(x.id) === edit.dataset.edit);
      if (c) openModal(c);
    }
    if (del) {
      const id = del.dataset.del;
      if (!confirm('Delete this customer record? This will also remove related transactions.')) return;
      try { await API.del('/api/customers/' + id); window.UI.toast('Customer deleted'); await loadCustomers(); }
      catch (err) { window.UI.toast(err.message, true); }
    }
  }

  function init() {
    document.getElementById('addCustomerBtn').addEventListener('click', () => openModal(null));
    document.getElementById('closeCustomerModal').addEventListener('click', closeModal);
    document.getElementById('cancelCustomerModal').addEventListener('click', closeModal);
    document.getElementById('customerForm').addEventListener('submit', saveCustomer);
    document.getElementById('customerTableBody').addEventListener('click', onTableClick);
    document.getElementById('customerSearch').addEventListener('input', debounce(loadCustomers, 300));
    document.getElementById('statusFilter').addEventListener('change', loadCustomers);
    document.getElementById('customerPackage').addEventListener('change', (e) => {
      const opt = e.target.selectedOptions[0];
      if (opt && opt.dataset.price && !document.getElementById('customerForm').elements.id.value) {
        document.getElementById('customerForm').elements.amountPaid.value = opt.dataset.price;
      }
    });
  }

  function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }

  async function load() {
    await loadPackages();
    await loadCustomers();
  }

  window.Trainer = { init, load };
})();
