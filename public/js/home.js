// Landing page: signed-in people go straight to their dashboard.
(async function () {
  const user = await HH.init();
  if (user) location.replace(user.role === 'admin' ? 'admin.html' : 'dashboard.html');
})();
