// "My hobbies": list, search, filter and add.
(async function () {
  const { api, esc, show, fmtMin, fmtDate, STATUS } = window.HH;
  const user = await HH.init();
  if (!user) { location.replace('login.html'); return; }
  if (user.role === 'admin') { location.replace('admin.html'); return; }
  const list = document.getElementById('list');
  const alertBox = document.getElementById('alert');
  const form = document.getElementById('hobby-form');
  const q = document.getElementById('q');
  const filter = document.getElementById('filter');
  let hobbies = [];

  const { categories } = await api('/categories');
  document.getElementById('category').innerHTML = categories.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join('');

  function render() {
    const term = q.value.trim().toLowerCase();
    const shown = hobbies.filter((h) => (!filter.value || h.status === filter.value) && (!term || h.name.toLowerCase().includes(term) || h.category.toLowerCase().includes(term)));
    if (!hobbies.length) { list.innerHTML = '<div class="card empty" style="grid-column:1/-1">No hobbies yet. Click <b>+ Add hobby</b> to start.</div>'; return; }
    if (!shown.length) { list.innerHTML = '<div class="card empty" style="grid-column:1/-1">No hobbies match.</div>'; return; }
    list.innerHTML = shown.map((h) => {
      const pct = h.weekly_goal ? Math.min(100, Math.round((h.week_minutes / h.weekly_goal) * 100)) : null;
      return `<a class="hobby-card" href="hobby.html?id=${h.id}">
        <div class="tags"><span class="tag ${h.status}">${esc(STATUS[h.status])}</span><span class="tag cat">${esc(h.category)}</span></div>
        <h3>${esc(h.name)}</h3>
        <p>${esc(h.description || 'No description yet.')}</p>
        <div class="meta"><span><b>${fmtMin(h.total_minutes)}</b> total</span><span><b>${h.sessions}</b> session${h.sessions === 1 ? '' : 's'}</span>
          <span>${h.last_date ? `last ${esc(fmtDate(h.last_date))}` : 'not started'}</span></div>
        ${pct === null ? '' : `<div class="progress" title="This week: ${fmtMin(h.week_minutes)} of ${fmtMin(h.weekly_goal)}"><i class="${pct >= 100 ? 'full' : ''}" style="width:${pct}%"></i></div>`}
      </a>`;
    }).join('');
  }

  async function load() { hobbies = (await api('/hobbies')).hobbies; render(); }

  const toggle = (open) => { form.hidden = !open; if (open) form.name.focus(); };
  document.getElementById('toggle-form').addEventListener('click', () => toggle(form.hidden));
  document.getElementById('cancel').addEventListener('click', () => { form.reset(); toggle(false); });
  q.addEventListener('input', render);
  filter.addEventListener('change', render);

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    show(alertBox, '');
    const goal = form.goal.value === '' ? 0 : Math.round(Number(form.goal.value) * 60);
    try {
      await api('/hobbies', { method: 'POST', body: { name: form.name.value, category_id: form.category_id.value, status: form.status.value, weekly_goal: goal, description: form.description.value } });
      form.reset(); toggle(false);
      await load();
      show(alertBox, 'Hobby added.', 'ok');
    } catch (error) { show(alertBox, error.message); }
  });

  load().catch((error) => show(alertBox, error.message));
})();
