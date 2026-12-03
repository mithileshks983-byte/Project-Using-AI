(function () {
  let verificationToken = null;
  function showMsg(text, type = 'error') { window.UI.setMsg('authMsg', text, type); }
  function clearMsg() { const el=document.getElementById('authMsg'); el.className='msg'; el.textContent=''; }
  function hideAllAuthForms() {
    ['trainerLoginForm','trainerVerifyForm','trainerRegisterForm','ownerLoginForm','customerLoginForm','forgotForm'].forEach(id=>document.getElementById(id).classList.add('hidden'));
  }
  function switchRole(role) {
    document.querySelectorAll('.role-tab').forEach(b => b.classList.toggle('active', b.dataset.role === role));
    hideAllAuthForms(); clearMsg();
    if (role === 'trainer') document.getElementById('trainerLoginForm').classList.remove('hidden');
    if (role === 'owner') document.getElementById('ownerLoginForm').classList.remove('hidden');
    if (role === 'customer') document.getElementById('customerLoginForm').classList.remove('hidden');
  }
  async function handleTrainerLogin(e) {
    e.preventDefault(); clearMsg();
    const fd = new FormData(e.target);
    try {
      const data = await API.post('/api/auth/trainer/login', { employeeId: fd.get('employeeId').trim(), password: fd.get('password') });
      if (data.token && data.user) {
        API.setSession(data.token, data.user);
        window.UI.toast('Welcome, trainer!');
        window.App.enterDashboard();
        return;
      }
      verificationToken = data.verificationToken;
      hideAllAuthForms(); document.getElementById('trainerVerifyForm').classList.remove('hidden');
      showMsg(data.message || 'Verification required', 'success');
    } catch (err) { showMsg(err.message); }
  }
  async function handleTrainerVerify(e) {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      const data = await API.post('/api/auth/trainer/verify', { verificationToken, code: fd.get('code').trim() });
      API.setSession(data.token, data.user); window.UI.toast('Trainer verified. Welcome!'); window.App.enterDashboard();
    } catch (err) { showMsg(err.message); }
  }
  async function handleTrainerRegister(e) {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      const data = await API.post('/api/auth/trainer/register', { employeeId: fd.get('employeeId').trim(), name: fd.get('name').trim(), email: fd.get('email').trim(), phone: fd.get('phone').trim(), password: fd.get('password') });
      showMsg(data.message, 'success'); e.target.reset();
      setTimeout(() => { hideAllAuthForms(); document.getElementById('trainerLoginForm').classList.remove('hidden'); }, 1200);
    } catch (err) { showMsg(err.message); }
  }
  async function handleOwnerLogin(e) {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      const data = await API.post('/api/auth/owner/login', { email: fd.get('email').trim(), password: fd.get('password') });
      API.setSession(data.token, data.user); window.UI.toast('Welcome, owner!'); window.App.enterDashboard();
    } catch (err) { showMsg(err.message); }
  }
  async function handleCustomerLogin(e) {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      const data = await API.post('/api/auth/customer/login', { identifier: fd.get('identifier').trim(), password: fd.get('password') });
      API.setSession(data.token, data.user); window.UI.toast('Welcome!'); window.App.enterDashboard();
    } catch (err) { showMsg(err.message); }
  }
  function openForgot(userType) {
    hideAllAuthForms(); clearMsg();
    document.getElementById('forgotUserType').value = userType;
    const label = document.getElementById('forgotIdentifierLabel');
    label.childNodes[0].textContent = userType === 'trainer' ? 'Employee ID or Email ' : 'Email or Phone ';
    document.getElementById('forgotForm').reset();
    document.getElementById('forgotUserType').value = userType;
    document.getElementById('forgotForm').classList.remove('hidden');
  }
  async function sendResetCode() {
    const f = document.getElementById('forgotForm');
    const userType = f.userType.value;
    const identifier = f.identifier.value.trim();
    if (!identifier) return showMsg('Enter your account email/phone/employee ID first');
    try {
      const data = await API.post('/api/auth/forgot-password', { userType, identifier });
      showMsg(data.message, 'success');
    } catch (err) { showMsg(err.message); }
  }
  async function handleReset(e) {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      const data = await API.post('/api/auth/reset-password', { userType: fd.get('userType'), identifier: fd.get('identifier').trim(), code: fd.get('code').trim(), newPassword: fd.get('newPassword') });
      showMsg(data.message, 'success');
      setTimeout(()=>switchRole(fd.get('userType')), 1200);
    } catch (err) { showMsg(err.message); }
  }
  function init() {
    document.querySelectorAll('.role-tab').forEach(btn => btn.addEventListener('click', () => switchRole(btn.dataset.role)));
    document.getElementById('trainerLoginForm').addEventListener('submit', handleTrainerLogin);
    document.getElementById('trainerVerifyForm').addEventListener('submit', handleTrainerVerify);
    document.getElementById('trainerRegisterForm').addEventListener('submit', handleTrainerRegister);
    document.getElementById('ownerLoginForm').addEventListener('submit', handleOwnerLogin);
    document.getElementById('customerLoginForm').addEventListener('submit', handleCustomerLogin);
    document.getElementById('forgotForm').addEventListener('submit', handleReset);
    document.getElementById('sendResetCodeBtn').addEventListener('click', sendResetCode);
    document.getElementById('backToLoginBtn').addEventListener('click', () => switchRole(document.getElementById('forgotUserType').value || 'trainer'));
    document.querySelectorAll('[data-forgot]').forEach(a => a.addEventListener('click', (e)=>{ e.preventDefault(); openForgot(a.dataset.forgot); }));
    document.getElementById('showRegister').addEventListener('click', (e) => { e.preventDefault(); hideAllAuthForms(); document.getElementById('trainerRegisterForm').classList.remove('hidden'); clearMsg(); });
    document.getElementById('showTrainerLogin').addEventListener('click', (e) => { e.preventDefault(); hideAllAuthForms(); document.getElementById('trainerLoginForm').classList.remove('hidden'); });
    document.getElementById('backToTrainerLogin').addEventListener('click', () => { hideAllAuthForms(); document.getElementById('trainerLoginForm').classList.remove('hidden'); verificationToken = null; clearMsg(); });
  }
  window.Auth = { init, switchRole };
})();
