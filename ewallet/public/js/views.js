import { api } from './api.js';
import { $, esc, peso, toCentavos, field, rows, formHtml, onSubmit, modal } from './ui.js';

const signed = (t) => {
  if (t.type === 'Receive') return `+${peso(t.amount)}`;
  return t.type === 'Cash In' ? `+${peso(t.amount - t.fee)}` : `−${peso(t.amount + t.fee)}`;
};
const receipt = (t) => modal(`<h2>Receipt</h2>${rows([['Reference', t.ref], ['Date', new Date(t.created).toLocaleString()], ['Type', t.type], ['Counterparty', t.counterparty], ['Amount', peso(t.amount)], ['Fee', peso(t.type === 'Receive' ? 0 : t.fee)], ['Net', signed(t)], ['Status', t.status], ['Note', t.note || 'None']])}`);

function ledger(el, list) {
  el.innerHTML = list.length ? list.map((t, i) => `<li><button data-i="${i}"><span>${t.type}: ${esc(t.counterparty)}<br><small>${new Date(t.created).toLocaleString()}, ${t.status}</small></span><span class="money">${signed(t)}</span></button></li>`).join('') : '<li>No transactions found. Cash in to get started, or change your filters.</li>';
  el.onclick = (e) => { const b = e.target.closest('button'); if (b) receipt(list[b.dataset.i]); };
}

export function home(app, { user, transactions }) {
  app.innerHTML = `<section class="balance">Available balance<strong class="money">${peso(user.balance)}</strong>${user.wallet_id}</section>
  <div class="actions"><a class="button" href="#/send">Send money</a><a class="button" href="#/cashin">Cash in</a><a class="button" href="#/cashout">Cash out</a><a class="button" href="#/receive">Request or receive</a></div>
  <h2>Recent activity</h2><ul class="ledger"></ul><a href="#/history">View all transactions</a>`;
  ledger($('.ledger', app), transactions.slice(0, 5));
}

export function history(app, { transactions }) {
  const select = (label, name, options) => `<label>${label}<select name="${name}"><option value="">All</option>${options.map((o) => `<option>${o}</option>`).join('')}</select></label>`;
  app.innerHTML = `<h1>History</h1><form>${field('Search', 'q', 'type="search"')}${select('Type', 'type', ['Cash In', 'Send', 'Receive', 'Cash Out'])}${select('Status', 'status', ['Completed', 'Pending', 'Failed'])}${field('Date', 'date', 'type="date"')}</form><ul class="ledger"></ul>`;
  const form = $('form', app);
  const draw = () => {
    const f = Object.fromEntries(new FormData(form));
    ledger($('.ledger', app), transactions.filter((t) => (!f.type || t.type === f.type) && (!f.status || t.status === f.status)
      && (!f.date || new Date(t.created).toLocaleDateString('en-CA') === f.date)
      && `${t.ref} ${t.counterparty} ${t.note}`.toLowerCase().includes(f.q.toLowerCase())));
  };
  form.oninput = draw;
  form.onsubmit = (e) => e.preventDefault();
  draw();
}

/** Shared flow for send, cash in and cash out: enter, review, PIN, receipt. */
export function money(kind, app, { user, channels }, params, refresh) {
  const title = { send: 'Send money', cashin: 'Cash in', cashout: 'Cash out' }[kind];
  const target = kind === 'send'
    ? field('Recipient (wallet ID, email or handle)', 'to', `value="${esc(params.get('to'))}"`) + field('Note (optional)', 'note', 'maxlength="100"')
    : `<label>Channel<select name="channel">${Object.entries(channels[kind]).map(([k, [n, fee]]) => `<option value="${k}">${n}, fee ${peso(fee)}</option>`).join('')}</select></label>`;
  app.innerHTML = `<h1>${title}</h1><p>Balance: <span class="money">${peso(user.balance)}</span></p>${formHtml(target + field('Amount (PHP)', 'amount', `inputmode="decimal" value="${esc(params.get('amount'))}"`), 'Review')}`;
  onSubmit($('form', app), async (data) => {
    const amount = toCentavos(data.amount);
    if (!amount) throw new Error('Enter an amount above zero, with up to 2 decimals.');
    const fee = kind === 'send' ? 0 : channels[kind][data.channel][1];
    if (kind !== 'cashin' && amount + fee > user.balance) throw new Error('Insufficient balance.');
    let who;
    if (kind === 'send') {
      const r = await api(`recipient?q=${encodeURIComponent(data.to)}`);
      who = `${r.name} (@${r.handle}), ${r.wallet_id}, ${r.status}`;
      data.to = r.wallet_id;
    } else who = channels[kind][data.channel][0];
    const key = crypto.randomUUID(); // reused if this review is retried
    const d = modal(`<h2>Review</h2>${rows([[kind === 'send' ? 'Recipient' : 'Channel', who], ['Amount', peso(amount)], ['Fee', peso(fee)], kind === 'cashin' ? ['You receive', peso(amount - fee)] : ['Total deducted', peso(amount + fee)]])}${formHtml(field('Transaction PIN', 'pin', 'type="password" inputmode="numeric" maxlength="6" autocomplete="off"'), 'Confirm')}`);
    onSubmit($('form', d), async ({ pin }) => {
      const { ref } = await api(kind, { ...data, pin, key });
      d.close();
      const fresh = await refresh();
      history_replace();
      home(app, fresh);
      receipt(fresh.transactions.find((t) => t.ref === ref));
    });
  });
}
const history_replace = () => window.history.replaceState(null, '', '#/home');

export function receive(app, { user }) {
  app.innerHTML = `<h1>Request or receive</h1>${rows([['Name', user.name], ['Handle', `@${user.handle}`], ['Wallet ID', user.wallet_id]])}${formHtml(field('Amount to request (optional)', 'amount', 'inputmode="decimal"'), 'Create payment link')}<div class="panel" id="out"></div>`;
  onSubmit($('form', app), async ({ amount }) => {
    if (amount && !toCentavos(amount)) throw new Error('Enter a valid amount.');
    const link = `${location.origin}/#/send?to=${user.handle}&amount=${amount}`;
    $('#out', app).innerHTML = `${field('Shareable payment link', 'link', `readonly value="${esc(link)}"`)}<p>Select and copy this link to send it.</p>`;
  });
}

export function profile(app, { user, limits }, refresh) {
  const initials = user.name.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
  app.innerHTML = `<h1>Profile (${esc(initials)})</h1>${rows([['Status', user.status], ['Email', user.email], ['Per transaction', peso(limits.perTx)], ['Daily send and cash out', peso(limits.daily)]])}${formHtml(field('Display name', 'name', `value="${esc(user.name)}"`) + field('Mobile number', 'mobile', `type="tel" value="${esc(user.mobile)}"`), 'Save changes')}`;
  onSubmit($('form', app), async (data) => { await api('profile', data); await refresh(); $('.error', app).textContent = 'Saved.'; });
}

export function authView(app, mode, done) {
  const isNew = mode === 'register';
  const inputs = isNew
    ? field('Full name', 'name') + field('Email', 'email', 'type="email"') + field('Handle', 'handle') + field('Password (8+ characters)', 'password', 'type="password"') + field('Transaction PIN (4-6 digits)', 'pin', 'type="password" inputmode="numeric" maxlength="6"')
    : field('Email or handle', 'login') + field('Password', 'password', 'type="password"');
  app.innerHTML = `<h1>${isNew ? 'Create account' : 'Log in'}</h1>${formHtml(inputs, isNew ? 'Create account' : 'Log in')}<p><button type="button" class="quiet" id="swap">${isNew ? 'I have an account' : 'Create an account'}</button></p>`;
  onSubmit($('form', app), async (data) => { await api(mode, data); await done(); });
  $('#swap', app).onclick = () => authView(app, isNew ? 'login' : 'register', done);
}
