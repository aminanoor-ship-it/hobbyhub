// Dashboard: totals, 7-day chart, weekly goals, top hobbies, recent entries and a quick "log time" form.
(async function () {
  const { api, esc, show, fmtMin, fmtDate, weekday, STATUS } = window.HH;
  const user = await HH.init();
  if (!user) { location.replace('login.html'); return; }
  if (user.role === 'admin') { location.replace('admin.html'); return; }
  document.getElementById('hello').textContent = `Hello, ${user.full_name.split(' ')[0]}`;
  const box = document.getElementById('content');
  const alertBox = document.getElementById('alert');

  async function load(message) {
    const [d, { hobbies }] = await Promise.all([api('/dashboard'), api('/hobbies')]);
    if (!hobbies.length) {
      box.innerHTML = '<div class="card empty"><h2>Add your first hobby</h2><p style="margin-bottom:16px">Start by adding something you enjoy, then log the time you spend on it.</p><a class="btn" href="hobbies.html">Add a hobby</a></div>';
      return;
    }
    const max = Math.max(60, ...d.last7.map((x) => x.minutes));
    const loggable = hobbies.filter((h) => h.status === 'active' || h.status === 'paused');
    box.innerHTML = `
      <div class="stats">
        <div class="stat"><strong>${fmtMin(d.week_minutes)}</strong><span>This week</span></div>
        <div class="stat"><strong>${fmtMin(d.month_minutes)}</strong><span>Last 30 days</span></div>
        <div class="stat"><strong>${d.streak} day${d.streak === 1 ? '' : 's'}</strong><span>Current streak</span></div>
        <div class="stat"><strong>${d.counts.active}</strong><span>Active hobbies</span></div>
      </div>
      <div class="grid-2">
        <section class="card"><h2>Last 7 days</h2>
          <div class="chart">${d.last7.map((x, i) => `<div class="col"><span class="val">${x.minutes ? fmtMin(x.minutes) : ''}</span>
            <div class="bar${i === 6 ? ' today' : ''}" style="height:${Math.round((x.minutes / max) * 120)}px" title="${esc(fmtDate(x.date))}: ${fmtMin(x.minutes)}"></div><small>${esc(weekday(x.date))}</small></div>`).join('')}</div>
        </section>
        <section class="card"><h2>Log time</h2>
          <div id="log-alert" class="alert" role="alert"></div>
          ${loggable.length ? `<form id="log-form" novalidate>
            <label class="field"><span>Hobby</span><select name="hobby">${loggable.map((h) => `<option value="${h.id}">${esc(h.name)}</option>`).join('')}</select></label>
            <div class="form-row">
              <label class="field"><span>Date</span><input name="date" type="date" value="${d.today}" max="${d.today}" required></label>
              <label class="field"><span>Minutes</span><input name="minutes" type="number" min="1" max="1440" placeholder="45" required></label>
            </div>
            <label class="field"><span>Notes (optional)</span><input name="notes" maxlength="500" placeholder="What did you do?"></label>
            <button class="btn btn-full" type="submit">Add entry</button></form>`
    : '<p class="muted">Set a hobby to Active to log time on it.</p>'}
        </section>
      </div>
      <div class="grid-2">
        <section class="card"><h2>Weekly goals</h2>
          ${d.goals.length ? d.goals.map((g) => {
    const pct = Math.min(100, Math.round((g.minutes / g.goal) * 100));
    return `<div class="goal"><div class="goal-top"><a href="hobby.html?id=${g.id}"><b>${esc(g.name)}</b></a><span>${fmtMin(g.minutes)} of ${fmtMin(g.goal)}</span></div>
              <div class="progress"><i class="${pct >= 100 ? 'full' : ''}" style="width:${pct}%"></i></div></div>`;
  }).join('') : '<p class="muted">No goals yet. Open a hobby and set hours per week to see progress here.</p>'}
        </section>
        <section class="card"><h2>Most time (30 days)</h2>
          ${d.top.length ? d.top.map((t) => `<div class="list-line"><a href="hobby.html?id=${t.id}"><b>${esc(t.name)}</b></a><span>${fmtMin(t.minutes)}</span></div>`).join('') : '<p class="muted">Nothing logged in the last 30 days.</p>'}
        </section>
      </div>
      <section class="card"><h2>Recent entries</h2>
        ${d.recent.length ? d.recent.map((r) => `<div class="list-line"><span><a href="hobby.html?id=${r.hobby_id}"><b>${esc(r.hobby)}</b></a>${r.notes ? ` <span class="muted">· ${esc(r.notes)}</span>` : ''}</span><span>${fmtMin(r.minutes)} <span class="muted">· ${esc(fmtDate(r.date))}</span></span></div>`).join('') : '<p class="muted">No entries yet. Add your first one above.</p>'}
      </section>`;
    if (message) show(alertBox, message, 'ok');

    const form = document.getElementById('log-form');
    if (form) form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const la = document.getElementById('log-alert');
      show(la, '');
      try {
        await api(`/hobbies/${form.hobby.value}/activities`, { method: 'POST', body: { date: form.date.value, minutes: form.minutes.value, notes: form.notes.value } });
        await load('Entry added.');
      } catch (error) { show(la, error.message); }
    });
  }
  load().catch((error) => show(alertBox, error.message));
})();
