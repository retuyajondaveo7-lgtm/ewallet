
const app = $('#app'), nav = $('#nav');
$('.brand').innerHTML = `${logo(30)} Green Wallet`;
const refresh = () => api('me');
const guard = (p) => p.catch((e) => { app.innerHTML = `<p class="error" role="alert">${esc(e.message)}</p>`; });

async function render() {
  $('#modal').close();
  const [page, query] = location.hash.slice(2).split('?');
  let state;
  try {
    if (page === 'logout') {
      await api('logout', {});
      location.hash = '';
      return;
    }
    state = await refresh();
  } catch (e) {
    nav.innerHTML = '';
    if (e.status === 401) return authView(app, 'login', render);
    app.innerHTML = `<p class="error" role="alert">${esc(e.message)}</p><button>Try again</button>`;
    $('button', app).onclick = render;
    return;
  }
  nav.innerHTML = `<a href="#/home">Home</a><a href="#/history">History</a><a href="#/requests">Requests</a><a href="#/contacts">Contacts</a><a href="#/notifications" aria-label="Notifications, ${state.unread} unread">🔔${state.unread ? ` <span class="badge">${state.unread}</span>` : ''}</a><a href="#/logout">Log out</a><a href="#/profile" class="avatar" aria-label="Profile">${esc((state.user.first[0] || '') + (state.user.last[0] || ''))}</a>`;
  if (['send', 'cashin', 'cashout', 'bill', 'load'].includes(page)) money(page, app, state, new URLSearchParams(query), refresh);
  else if (page === 'verify') verifyView(app, state);
  else if (page === 'notifications') guard(notificationsView(app));
  else if (page === 'requests') guard(requestsView(app));
  else if (page === 'contacts') contactsView(app, state, refresh);
  else if (page === 'profile') profile(app, state, refresh);
  else if (page === 'history') historyView(app, state);
  else if (page === 'receive') receive(app, state);
  else home(app, state);
  $('h1', app)?.setAttribute('tabindex', '-1');
  $('h1', app)?.focus();
  if (state.user.status === 'Unverified' && page !== 'verify' && !sessionStorage.getItem('gw_welcome')) {
    sessionStorage.setItem('gw_welcome', '1');
    modal('<h2>Unverified account</h2><p>Unverified account will only be valid for use for 90 days. Verify your account to access all features.</p><p><a class="button" href="#/verify">Verify account</a></p>');
  }
}
addEventListener('hashchange', render);
render();
