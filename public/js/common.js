// Shared by every page: API helper, header and footer.
// All links and requests are RELATIVE, so the site works at "/" and also under a prefix such as "/hobbies/".
(function () {
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  async function api(path, options = {}) {
    const res = await fetch('api' + path, {
      method: options.method || 'GET',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' },
      body: options.body ? JSON.stringify(options.body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(data.message || 'Something went wrong. Please try again.'), { status: res.status });
    return data;
  }

  function show(el, message, type) {
    el.textContent = message || '';
    el.className = 'alert' + (message ? ' show ' + (type || 'error') : '');
  }

  const fmtMin = (m) => {
    m = Math.round(m || 0);
    if (m < 60) return `${m}m`;
    const h = Math.floor(m / 60); const r = m % 60;
    return r ? `${h}h ${r}m` : `${h}h`;
  };
  const fmtDate = (s) => {
    const [y, m, d] = String(s).slice(0, 10).split('-').map(Number);
    return new Date(y, m - 1, d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  };
  const weekday = (s) => {
    const [y, m, d] = s.split('-').map(Number);
    return new Date(y, m - 1, d).toLocaleDateString('en-GB', { weekday: 'short' });
  };
  const STATUS = { active: 'Active', paused: 'Paused', wishlist: 'Want to try', done: 'Done' };

  async function currentUser() {
    try { return (await api('/me')).user; } catch (_e) { return null; }
  }

  const here = location.pathname.split('/').pop() || 'index.html';
  const link = (href, text) => `<a href="${href}"${here === href ? ' class="here"' : ''}>${text}</a>`;

  const header = `
    <header class="site-header"><div class="container nav-wrap">
      <a class="brand" href="index.html" aria-label="HobbyHub home"><span class="brand-mark">✦</span><span>Hobby<b>Hub</b></span></a>
      <input type="checkbox" id="menu-toggle" class="menu-toggle" aria-label="Toggle navigation">
      <label for="menu-toggle" class="menu-button"><span></span><span></span><span></span></label>
      <nav class="nav-links"><span class="nav-auth" id="nav-auth"></span></nav>
    </div></header>`;
  const footer = `<footer class="footer"><div class="container">© ${new Date().getFullYear()} HobbyHub. Make time for what you love.</div></footer>`;

  async function init() {
    const top = document.getElementById('site-header');
    const bottom = document.getElementById('site-footer');
    if (top) top.innerHTML = header;
    if (bottom) bottom.innerHTML = footer;
    const user = await currentUser();
    const slot = document.getElementById('nav-auth');
    if (slot) {
      if (user) {
        slot.innerHTML = `${user.role === 'admin' ? link('admin.html', 'Admin') : `${link('dashboard.html', 'Dashboard')}${link('hobbies.html', 'My hobbies')}`}
          <span class="nav-user">${esc(user.full_name.split(' ')[0])}</span><button class="text-btn" id="logout" type="button">Log out</button>`;
        document.getElementById('logout').addEventListener('click', async () => { await api('/logout', { method: 'POST' }); location.href = 'index.html'; });
      } else {
        slot.innerHTML = `${link('login.html', 'Log in')}<a class="btn btn-small" href="register.html">Sign up</a>`;
      }
    }
    return user;
  }

  window.HH = { api, esc, show, fmtMin, fmtDate, weekday, STATUS, init };
})();
