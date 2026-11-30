// One hobby: totals, edit, log time, history, delete.
(async function () {
  const { api, esc, show, fmtMin, fmtDate, STATUS } = window.HH;
  const user = await HH.init();
  if (!user) { location.replace('login.html'); return; }
  if (user.role === 'admin') { location.replace('admin.html'); return; }
  const hobbyId = new URLSearchParams(location.search).get('id');
  const box = document.getElementById('content');
  const alertBox = document.getElementById('alert');
  const today = (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })();
  const { categories } = await api('/categories');

  async function load(message) {
    let data;
    try { data = await api(`/hobbies/${encodeURIComponent(hobbyId)}`); } catch (error) {
      box.innerHTML = `<div class="card"><h1>Hobby not found</h1><p class="lead">${esc(error.message)}</p><a class="btn" href="hobbies.html">Back to my hobbies</a></div>`;
      return;
    }
    const h = data.hobby;
    document.title = `${h.name} | HobbyHub`;
    const pct = h.weekly_goal ? Math.min(100, Math.round((h.week_minutes / h.weekly_goal) * 100)) : null;
    const cats = categories.some((c) => c.id === h.category_id) ? categories : [{ id: h.category_id, name: h.category }, ...categories];
    box.innerHTML = `
      <div class="head-row"><div>
        <div class="tags" style="margin-bottom:8px"><span class="tag ${h.status}">${esc(STATUS[h.status])}</span><span class="tag cat">${esc(h.category)}</span></div>
        <h1>${esc(h.name)}</h1><p class="lead" style="margin-bottom:0">${esc(h.description || 'No description yet.')}</p></div>
        <div class="row-actions"><button class="btn btn-ghost" id="edit-toggle" type="button">Edit</button><button class="btn btn-danger" id="delete" type="button">Delete</button></div></div>
      <div class="stats">
        <div class="stat"><strong>${fmtMin(h.total_minutes)}</strong><span>Total time</span></div>
        <div class="stat"><strong>${h.sessions}</strong><span>Sessions</span></div>
        <div class="stat"><strong>${fmtMin(h.week_minutes)}</strong><span>This week</span>
          ${pct === null ? '' : `<div class="progress"><i class="${pct >= 100 ? 'full' : ''}" style="width:${pct}%"></i></div><div class="hint">Goal: ${fmtMin(h.weekly_goal)} per week</div>`}</div>
        <div class="stat"><strong>${h.last_date ? esc(fmtDate(h.last_date)) : '–'}</strong><span>Last session</span></div>
      </div>
      <form class="card" id="edit-form" novalidate hidden style="margin-bottom:18px">
        <h2>Edit hobby</h2>
        <div class="form-row">
          <label class="field"><span>Name *</span><input name="name" maxlength="100" value="${esc(h.name)}" required></label>
          <label class="field"><span>Category *</span><select name="category_id">${cats.map((c) => `<option value="${c.id}"${c.id === h.category_id ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>
        </div>
        <div class="form-row">
          <label class="field"><span>Status</span><select name="status">${Object.entries(STATUS).map(([k, v]) => `<option value="${k}"${k === h.status ? ' selected' : ''}>${v}</option>`).join('')}</select></label>
          <label class="field"><span>Weekly goal (hours)</span><input name="goal" type="number" min="0" max="168" step="0.5" value="${h.weekly_goal ? h.weekly_goal / 60 : ''}"></label>
        </div>
        <label class="field"><span>Description</span><textarea name="description" maxlength="500">${esc(h.description)}</textarea></label>
        <div class="row-actions"><button class="btn" type="submit">Save changes</button><button class="btn btn-ghost" type="button" id="edit-cancel">Cancel</button></div>
      </form>
      <div class="grid-2">
        <section class="card"><h2>Log time</h2>
          <div id="log-alert" class="alert" role="alert"></div>
          <form id="log-form" novalidate>
            <div class="form-row">
              <label class="field"><span>Date</span><input name="date" type="date" value="${today}" max="${today}" required></label>
              <label class="field"><span>Minutes</span><input name="minutes" type="number" min="1" max="1440" placeholder="45" required></label>
            </div>
            <label class="field"><span>Notes (optional)</span><input name="notes" maxlength="500" placeholder="What did you do?"></label>
            <button class="btn btn-full" type="submit">Add entry</button>
          </form></section>
        <section class="card"><h2>History</h2>
          ${data.activities.length ? `<div class="table-wrap" style="max-height:340px;overflow:auto"><table><thead><tr><th>Date</th><th>Time</th><th>Notes</th><th></th></tr></thead><tbody>
            ${data.activities.map((a) => `<tr><td>${esc(fmtDate(a.date))}</td><td>${fmtMin(a.minutes)}</td><td>${esc(a.notes)}</td>
              <td><button class="btn btn-ghost btn-small" data-del="${a.id}" type="button">Delete</button></td></tr>`).join('')}</tbody></table></div>`
    : '<p class="muted">No entries yet. Log your first session on the left.</p>'}
        </section>
      </div>`;
    if (message) show(alertBox, message, 'ok');

    const editForm = document.getElementById('edit-form');
    document.getElementById('edit-toggle').addEventListener('click', () => { editForm.hidden = !editForm.hidden; });
    document.getElementById('edit-cancel').addEventListener('click', () => { editForm.hidden = true; });
    editForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      show(alertBox, '');
      try {
        await api(`/hobbies/${h.id}`, { method: 'PUT', body: {
          name: editForm.name.value, category_id: editForm.category_id.value, status: editForm.status.value,
          weekly_goal: editForm.goal.value === '' ? 0 : Math.round(Number(editForm.goal.value) * 60), description: editForm.description.value } });
        await load('Changes saved.');
      } catch (error) { show(alertBox, error.message); }
    });

    document.getElementById('log-form').addEventListener('submit', async (event) => {
      event.preventDefault();
      const f = event.target; const la = document.getElementById('log-alert');
      show(la, '');
      try {
        await api(`/hobbies/${h.id}/activities`, { method: 'POST', body: { date: f.date.value, minutes: f.minutes.value, notes: f.notes.value } });
        await load('Entry added.');
      } catch (error) { show(la, error.message); }
    });

    box.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async () => {
      if (!window.confirm('Delete this entry?')) return;
      try { await api(`/activities/${b.dataset.del}`, { method: 'DELETE' }); await load('Entry deleted.'); } catch (error) { show(alertBox, error.message); }
    }));

    document.getElementById('delete').addEventListener('click', async () => {
      if (!window.confirm(`Delete "${h.name}" and all its entries? This cannot be undone.`)) return;
      try { await api(`/hobbies/${h.id}`, { method: 'DELETE' }); location.href = 'hobbies.html'; } catch (error) { show(alertBox, error.message); }
    });
  }
  load();
})();
