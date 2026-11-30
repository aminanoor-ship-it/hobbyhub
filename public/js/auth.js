// Login and register pages.
(async function () {
  const { api, show } = window.HH;
  const user = await HH.init();
  if (user) { location.replace(user.role === 'admin' ? 'admin.html' : 'dashboard.html'); return; }

  const form = document.getElementById('auth-form');
  const alertBox = document.getElementById('auth-alert');
  const isRegister = form.dataset.mode === 'register';
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = form.querySelector('button[type=submit]');
    show(alertBox, '');
    if (isRegister && form.password.value !== form.confirm.value) { show(alertBox, 'The two passwords do not match.'); return; }
    button.disabled = true;
    try {
      const body = isRegister
        ? { full_name: form.full_name.value, email: form.email.value, password: form.password.value }
        : { email: form.email.value, password: form.password.value };
      const { user: me } = await api(isRegister ? '/register' : '/login', { method: 'POST', body });
      location.href = me.role === 'admin' ? 'admin.html' : 'dashboard.html';
    } catch (error) { show(alertBox, error.message); button.disabled = false; }
  });
})();
