// Admin dashboard: overview, categories, users.
(async function () {
  const { api, esc, show, fmtMin, fmtDate } = window.HH;
  const user = await HH.init();
  if (!user || user.role !== 'admin') { location.replace('login.html'); return; }
  const panel = document.getElementById('panel');
  const alertBox = document.getElementById('alert');
  const say = (m) => show(alertBox, m, 'ok');
  const fail = (e) => show(alertBox, e.message);

  const views = {
    async overview() {
      const s = await api('/admin/stats');
      panel.innerHTML = `<div class="stats">
        <div class="stat"><strong>${s.users}</strong><span>Users</span></div>
        <div class="stat"><strong>${s.blocked}</strong><span>Blocked</span></div>
        <div class="stat"><strong>${s.hobbies}</strong><span>Hobbies</span></div>
        <div class="stat"><strong>${s.activities}</strong><span>Entries logged</span></div>
        <div class="stat"><strong>${fmtMin(s.minutes)}</strong><span>Time logged</span></div>
        <div class="stat"><strong>${s.categories}</strong><span>Categories</span></div></div>
        <p class="muted">Use <b>Categories</b> to control the list users pick from, and <b>Users</b> to block people who break the rules. Users' hobby details stay private.</p>`;
    },

    async categories() {
      const { categories } = await api('/admin/categories');
      panel.innerHTML = `
        <form class="card" id="cat-form" novalidate style="margin-bottom:20px"><h2>Add a category</h2>
          <div class="row-actions"><div style="flex:1;min-width:200px"><input name="name" maxlength="60" placeholder="e.g. Photography" aria-label="Category name" required></div><button class="btn" type="submit">Add</button></div></form>
        <div class="table-wrap"><table><thead><tr><th>Category</th><th>Hobbies</th><th>Status</th><th></th></tr></thead><tbody>
          ${categories.map((c) => `<tr><td><b>${esc(c.name)}</b></td><td>${c.hobby_count}</td>
            <td><span class="tag ${c.active ? '' : 'hidden'}">${c.active ? 'available' : 'hidden'}</span></td>
            <td><div class="actions"><button class="btn btn-ghost btn-small" data-act="rename" data-id="${c.id}" data-name="${esc(c.name)}" type="button">Rename</button>
              <button class="btn btn-ghost btn-small" data-act="${c.active ? 'hide' : 'unhide'}" data-id="${c.id}" type="button">${c.active ? 'Hide' : 'Show'}</button></div></td></tr>`).join('')}
        </tbody></table></div>`;
      document.getElementById('cat-form').addEventListener('submit', async (event) => {
        event.preventDefault();
        try { await api('/admin/categories', { method: 'POST', body: { name: event.target.name.value } }); say('Category added.'); await views.categories(); } catch (error) { fail(error); }
      });
    },

    async users() {
      const { users } = await api('/admin/users');
      panel.innerHTML = `<div class="table-wrap"><table><thead><tr><th>Name</th><th>Email</th><th>Joined</th><th>Hobbies</th><th>Status</th><th></th></tr></thead><tbody>
        ${users.map((x) => `<tr><td>${esc(x.full_name)}${x.role === 'admin' ? ' <span class="tag">admin</span>' : ''}</td><td>${esc(x.email)}</td>
          <td>${esc(fmtDate(x.created_at))}</td><td>${x.hobby_count}</td>
          <td>${x.blocked ? '<span class="tag blocked">blocked</span>' : '<span class="tag">active</span>'}</td>
          <td>${x.role === 'admin' ? '' : `<button class="btn ${x.blocked ? 'btn-ghost' : 'btn-danger'} btn-small" data-act="${x.blocked ? 'unblock' : 'block'}" data-id="${x.id}" type="button">${x.blocked ? 'Unblock' : 'Block'}</button>`}</td></tr>`).join('')}
      </tbody></table></div>`;
    },
  };

  async function open(tab) {
    document.querySelectorAll('.tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
    try { await views[tab](); } catch (error) { fail(error); }
  }
  document.querySelector('.tabs').addEventListener('click', (e) => { const b = e.target.closest('.tab'); if (b) { show(alertBox, ''); open(b.dataset.tab); } });

  panel.addEventListener('click', async (event) => {
    const b = event.target.closest('[data-act]');
    if (!b) return;
    const { act, id } = b.dataset;
    try {
      if (act === 'rename') {
        const name = window.prompt('New category name:', b.dataset.name);
        if (name === null) return;
        await api(`/admin/categories/${id}`, { method: 'PUT', body: { name } });
        say('Category renamed.'); await views.categories();
      } else if (act === 'hide' || act === 'unhide') {
        await api(`/admin/categories/${id}/active`, { method: 'POST', body: { active: act === 'unhide' } });
        say(act === 'hide' ? 'Category hidden from new hobbies.' : 'Category is available again.'); await views.categories();
      } else if (act === 'block' || act === 'unblock') {
        if (act === 'block' && !window.confirm('Block this user? They will be signed out and cannot log in.')) return;
        await api(`/admin/users/${id}/block`, { method: 'POST', body: { blocked: act === 'block' } });
        say(act === 'block' ? 'User blocked.' : 'User unblocked.'); await views.users();
      }
    } catch (error) { fail(error); }
  });

  open('overview');
})();
