
const app = $('#app'), nav = $('#nav');
const refresh = () => api('me');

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
  nav.innerHTML = '<a href="#/home">Home</a><a href="#/history">History</a><a href="#/profile">Profile</a><a href="#/logout">Log out</a>';
  if (['send', 'cashin', 'cashout'].includes(page)) money(page, app, state, new URLSearchParams(query), refresh);
  else if (page === 'profile') profile(app, state, refresh);
  else if (page === 'history') historyView(app, state);
  else if (page === 'receive') receive(app, state);
  else home(app, state);
}
addEventListener('hashchange', render);
render();
