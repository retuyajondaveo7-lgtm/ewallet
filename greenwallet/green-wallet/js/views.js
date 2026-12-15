
const signed = (t) => {
  if (t.type === 'Receive') return `+${peso(t.amount)}`;
  return t.type === 'Cash In' ? `+${peso(t.amount - t.fee)}` : `−${peso(t.amount + t.fee)}`;
};
const receipt = (t) => modal(`<h2>Receipt</h2>${rows([['Reference', t.ref], ['Date', new Date(t.created).toLocaleString()], ['Type', t.type], ['Counterparty', t.counterparty], ['Amount', peso(t.amount)], ['Fee', peso(t.type === 'Receive' ? 0 : t.fee)], ['Net', signed(t)], ['Status', t.status], ['Note', t.note || 'None']])}<button type="button" class="quiet" data-copy="${esc(t.ref)}">Copy reference</button>`);

function ledger(el, list) {
  el.innerHTML = list.length ? list.map((t, i) => `<li><button data-i="${i}"><span class="ico ${isIn(t) ? 'in' : 'out'}" aria-hidden="true">${isIn(t) ? '↓' : '↑'}</span><span class="grow"><strong>${t.type}</strong>, ${esc(t.counterparty)}<br><small>${new Date(t.created).toLocaleString()} <span class="badge ${t.status}">${t.status}</span></small></span><span class="money ${isIn(t) ? 'plus' : 'minus'}">${signed(t)}</span></button></li>`).join('') : '<li>No transactions found. Cash in to get started, or change your filters.</li>';
  el.onclick = (e) => { const b = e.target.closest('button'); if (b) receipt(list[b.dataset.i]); };
}

const isIn = (t) => t.type === 'Cash In' || t.type === 'Receive';
function monthTotals(tx) {
  const d = new Date(), start = new Date(d.getFullYear(), d.getMonth(), 1).getTime();
  let inn = 0, out = 0;
  tx.filter((t) => t.created >= start && t.status !== 'Failed').forEach((t) => {
    if (isIn(t)) inn += t.type === 'Cash In' ? t.amount - t.fee : t.amount; else out += t.amount + t.fee;
  });
  return { inn, out };
}
function home(app, state) {
  const { user, transactions } = state, hidden = localStorage.getItem('gw_hide') === '1', m = monthTotals(transactions);
  const max = Math.max(m.inn, m.out, 1), pct = (n) => Math.round(n / max * 100);
  app.innerHTML = `<section class="balance"><div class="top"><span>Hi, ${esc(user.first || user.name)} <span class="badge">${user.status}</span></span><button class="eye" aria-label="${hidden ? 'Show' : 'Hide'} balance">${hidden ? 'Show' : 'Hide'}</button></div>Available balance<strong class="money">${hidden ? '₱ ••••••' : peso(user.balance)}</strong><span class="wid">${user.wallet_id}</span> <button class="copy" data-copy="${user.wallet_id}" aria-label="Copy wallet ID">Copy ID</button></section>
  <div class="actions"><a class="button" href="#/send"><span aria-hidden="true">↗</span>Send</a><a class="button" href="#/cashin"><span aria-hidden="true">＋</span>Cash in</a><a class="button" href="#/cashout"><span aria-hidden="true">↙</span>Cash out</a><a class="button" href="#/receive"><span aria-hidden="true">▦</span>Receive</a><a class="button" href="#/bill"><span aria-hidden="true">▤</span>Pay bills</a><a class="button" href="#/load"><span aria-hidden="true">☎</span>Buy load</a><a class="button" href="#/requests"><span aria-hidden="true">⇄</span>Request</a><a class="button" href="#/contacts"><span aria-hidden="true">☺</span>Contacts</a></div>
  <section class="card"><h2>This month</h2>Money in <strong class="money plus">${peso(m.inn)}</strong><div class="bar" aria-hidden="true"><i style="width:${pct(m.inn)}%;background:linear-gradient(90deg,#3ddc84,#178a44)"></i></div>Money out <strong class="money minus">${peso(m.out)}</strong><div class="bar" aria-hidden="true"><i style="width:${pct(m.out)}%;background:linear-gradient(90deg,#f0907f,#c0392b)"></i></div></section>
  <h2>Recent activity</h2><ul class="ledger"></ul><a href="#/history">View all transactions</a>`;
  $('.eye', app).onclick = () => { localStorage.setItem('gw_hide', hidden ? '0' : '1'); home(app, state); };
  ledger($('.ledger', app), transactions.slice(0, 5));
}

function historyView(app, { transactions }) {
  const select = (label, name, options) => `<label>${label}<select name="${name}"><option value="">All</option>${options.map((o) => `<option>${o}</option>`).join('')}</select></label>`;
  app.innerHTML = `<h1>History</h1><form>${field('Search', 'q', 'type="search"')}${select('Type', 'type', ['Cash In', 'Send', 'Receive', 'Cash Out', 'Pay Bill', 'Buy Load'])}${select('Status', 'status', ['Completed', 'Pending', 'Failed'])}${field('Date', 'date', 'type="date"')}</form><button type="button" class="quiet" id="csv">Export all as CSV</button><ul class="ledger"></ul>`;
  const form = $('form', app);
  const draw = () => {
    const f = Object.fromEntries(new FormData(form));
    ledger($('.ledger', app), transactions.filter((t) => (!f.type || t.type === f.type) && (!f.status || t.status === f.status)
      && (!f.date || new Date(t.created).toLocaleDateString('en-CA') === f.date)
      && `${t.ref} ${t.counterparty} ${t.note}`.toLowerCase().includes(f.q.toLowerCase())));
  };
  form.oninput = draw;
  form.onsubmit = (e) => e.preventDefault();
  $('#csv', app).onclick = () => exportCsv(transactions);
  draw();
}

/** Shared flow for send, cash in and cash out: enter, review, PIN, receipt. */
function money(kind, app, { user, channels, transactions, contacts, catalog }, params, refresh) {
  const title = { send: 'Send money', cashin: 'Cash in', cashout: 'Cash out', bill: 'Pay bills', load: 'Buy load' }[kind];
  const target = kind === 'bill' ? billFields(catalog) : kind === 'load' ? loadFields(catalog) : kind === 'send'
    ? field('Recipient (wallet ID, email, handle or pasted QR code)', 'to', `value="${esc(params.get('to'))}"`) + chips(transactions, contacts) + `<input type="hidden" name="req" value="${esc(params.get('req'))}">` + field('Note (optional)', 'note', 'maxlength="100"')
    : `<label>Channel<select name="channel">${Object.entries(channels[kind]).map(([k, [n, fee]]) => `<option value="${k}">${n}, fee ${peso(fee)}</option>`).join('')}</select></label>`;
  app.innerHTML = `<h1>${title}</h1><p>Balance: <span class="money">${peso(user.balance)}</span></p>${formHtml(target + (kind === 'load' ? '' : field('Amount (PHP)', 'amount', `inputmode="decimal" value="${esc(params.get('amount'))}"`)), 'Review')}`;
  onSubmit($('form', app), async (data) => {
    data.amount = String(data.amount).replace(/[₱,\s]/g, '');
    if (kind === 'send') Object.assign(data, parsePay(data));
    const amount = toCentavos(data.amount);
    if (!amount) throw new Error('Enter an amount above zero, with up to 2 decimals.');
    const fee = ['send', 'bill', 'load'].includes(kind) ? 0 : channels[kind][data.channel][1];
    if (kind !== 'cashin' && amount + fee > user.balance) throw new Error('Insufficient balance.');
    let who;
    if (kind === 'send') {
      const r = await api(`recipient?q=${encodeURIComponent(data.to)}`);
      who = `${r.name} (@${r.handle}), ${r.wallet_id}, ${r.status}`;
      data.to = r.wallet_id;
    } else who = kind === 'bill' ? `${data.biller}, account ${data.account}` : kind === 'load' ? `${data.telco} ${data.mobile}` : channels[kind][data.channel][0];
    const key = crypto.randomUUID(); // reused if this review is retried
    const d = modal(`<h2>Review</h2>${rows([[kind === 'send' ? 'Recipient' : kind === 'cashin' || kind === 'cashout' ? 'Channel' : 'Pay to', who], ['Amount', peso(amount)], ['Fee', peso(fee)], kind === 'cashin' ? ['You receive', peso(amount - fee)] : ['Total deducted', peso(amount + fee)]])}${formHtml(field('Transaction PIN', 'pin', 'type="password" inputmode="numeric" maxlength="6" autocomplete="off"'), 'Confirm')}`);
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

const payCode = (u, amount) => `greenwallet://pay?to=${u.wallet_id}${amount ? `&amount=${amount}` : ''}`;
function parsePay(data) {
  const m = /^greenwallet:\/\/pay\?(.+)$/.exec(String(data.to ?? '').trim());
  if (!m) return {};
  const q = new URLSearchParams(m[1]);
  return { to: q.get('to') ?? '', ...(data.amount ? {} : { amount: q.get('amount') ?? '' }) };
}
const chips = (tx, contacts = []) => {
  const saved = contacts.map((c) => [c.handle, c.nick]);
  const recent = [...new Set(tx.filter((t) => t.type === 'Send').map((t) => /\(@(\w+)\)/.exec(t.counterparty)?.[1]).filter(Boolean))].filter((h) => !saved.some((s) => s[0] === h)).map((h) => [h, `@${h}`]);
  const all = [...saved, ...recent].slice(0, 6);
  return all.length ? `<div class="chips"><small>Contacts and recent:</small>${all.map(([h, label]) => `<button type="button" class="chip" data-to="${esc(h)}">${esc(label)}</button>`).join('')}</div>` : '';
};
function exportCsv(list) {
  const q = (v) => { const s = String(v ?? ''); return `"${(/^[=+\-@\t\r]/.test(s) ? "'" + s : s).replace(/"/g, '""')}"`; };
  const lines = [['Reference', 'Date', 'Type', 'Counterparty', 'Amount', 'Fee', 'Status', 'Note'], ...list.map((t) => [t.ref, new Date(t.created).toISOString(), t.type, t.counterparty, (t.amount / 100).toFixed(2), (t.fee / 100).toFixed(2), t.status, t.note])];
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([lines.map((r) => r.map(q).join(',')).join('\n')], { type: 'text/csv' }));
  a.download = 'green-wallet-transactions.csv';
  a.click();
}
function receive(app, { user }) {
  app.innerHTML = `<h1>Request or receive</h1><div class="qrcard"><div id="qr" role="img" aria-label="QR code for your wallet"></div><strong>${esc(user.name)}</strong><span>@${esc(user.handle)}, ${user.wallet_id}</span></div>${formHtml(field('Amount to request (optional)', 'amount', 'inputmode="decimal"'), 'Update QR code')}<div class="panel" id="out"></div>`;
  const draw = (amount) => {
    const code = payCode(user, amount), qr = qrcode(0, 'M');
    qr.addData(code);
    qr.make();
    $('#qr', app).innerHTML = qr.createSvgTag({ cellSize: 6, margin: 2, scalable: true });
    const link = `${location.href.split('#')[0]}#/send?to=${user.handle}${amount ? `&amount=${amount}` : ''}`;
    $('#out', app).innerHTML = `${field('Payment code (the QR holds this)', 'code', `readonly value="${esc(code)}"`)}<button type="button" class="quiet" data-copy="${esc(code)}">Copy code</button><button type="button" class="quiet" data-copy="${esc(link)}">Copy payment link</button><small>To pay from a QR, scan it with a phone camera, copy the code and paste it into the Send recipient box.</small>`;
  };
  draw('');
  onSubmit($('form', app), async ({ amount }) => {
    if (amount.trim() && !toCentavos(amount.trim())) throw new Error('Enter a valid amount.');
    draw(amount.trim());
  });
}

function profile(app, { user, limits, usage }, refresh) {
  const initials = user.name.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
  app.innerHTML = `<h1>Profile (${esc(initials)})</h1>${user.status === 'Verified' ? '' : '<p><a class="button" href="#/verify">Verify account</a></p>'}${rows([...statusRows(user, usage), ['Email', user.email], ['Wallet limit', peso(limits.wallet)], ['Per transaction', peso(limits.perTx)], ['Daily send and cash out', peso(limits.daily)]])}${formHtml(field('Display name', 'name', `value="${esc(user.name)}"`) + field('Mobile number', 'mobile', `type="tel" value="${esc(user.mobile)}"`), 'Save changes')}<h2>Change PIN</h2>${formHtml(field('Current PIN', 'old', PIN) + field('New PIN', 'pin', PIN) + field('Confirm new PIN', 'pin2', PIN), 'Change PIN')}`;
  onSubmit($('form', app), async (data) => { await api('profile', data); await refresh(); $('.error', app).textContent = 'Saved.'; });
  const pf = app.querySelectorAll('form')[1];
  onSubmit(pf, async (d) => { await api('change-pin', d); pf.reset(); $('.error', pf).textContent = 'PIN changed.'; });
}

const EXTS = ['', 'Jr', 'Sr', 'II', 'III', 'IV'];
const IDS = ['Passport', "Driver's License", 'UMID', 'PhilSys ID', 'Postal ID', 'PRC ID'];
const PIN = 'type="password" inputmode="numeric" maxlength="6" autocomplete="off"';
const PSGC = 'https://psgc.gitlab.io/api';
let signupEmail = '';
const today = () => new Date().toLocaleDateString('en-CA');

const nameFields = (p = '', v = {}) => field('First name', p + 'first', `value="${esc(v.first)}"`) + field('Last name', p + 'last', `value="${esc(v.last)}"`)
  + field('Middle initial', p + 'mi', `maxlength="1" value="${esc(v.mi)}"`)
  + `<label>Name extension<select name="${p}ext">${EXTS.map((x) => `<option value="${x}"${x === v.ext ? ' selected' : ''}>${x || 'None'}</option>`).join('')}</select></label>`;
const personFields = (p, v = {}) => nameFields(p, v) + field('Birthdate', p + 'birthdate', `type="date" max="${today()}" value="${esc(v.birthdate)}"`)
  + `<label>Valid ID type<select name="${p}idType">${IDS.map((x) => `<option>${x}</option>`).join('')}</select></label>` + field('Upload valid ID', p + 'idFile', 'type="file" accept="image/*,.pdf"')
  + field('Country', p + 'country', 'value="Philippines" readonly')
  + [['province', 'Province'], ['city', 'City or municipality'], ['barangay', 'Barangay']].map(([k, l]) => `<label>${l}<select name="${p}${k}" disabled><option value="">Select ${l.toLowerCase()}</option></select></label>`).join('')
  + field('House number and street name', p + 'street');

async function getList(path) {
  try { const r = await fetch(`${PSGC}/${path}.json`); if (!r.ok) throw 0; return (await r.json()).sort((a, b) => a.name.localeCompare(b.name)); }
  catch { throw new Error('Could not load the address list. Check your internet connection.'); }
}
/** Province, then city/municipality, then barangay: each list loads from the choice above it. */
async function wireAddress(root, p) {
  const sel = (k) => $(`[name="${p}${k}"]`, root);
  const reset = (k) => { sel(k).innerHTML = '<option value="">Select…</option>'; sel(k).disabled = true; };
  const fill = async (k, path, extra = []) => {
    sel(k).innerHTML = '<option>Loading…</option>';
    try {
      const list = [...extra, ...await getList(path)];
      sel(k).innerHTML = '<option value="">Select…</option>' + list.map((x) => `<option value="${esc(x.name)}" data-code="${x.code}">${esc(x.name)}</option>`).join('');
      sel(k).disabled = false;
    } catch (e) { sel(k).innerHTML = `<option value="">${esc(e.message)}</option>`; }
  };
  const code = (k) => sel(k).selectedOptions[0]?.dataset.code;
  sel('province').onchange = () => {
    reset('city'); reset('barangay');
    const c = code('province');
    if (c) fill('city', c === 'NCR' ? 'regions/130000000/cities-municipalities' : `provinces/${c}/cities-municipalities`);
  };
  sel('city').onchange = () => { reset('barangay'); const c = code('city'); if (c) fill('barangay', `cities-municipalities/${c}/barangays`); };
  fill('province', 'provinces', [{ name: 'Metro Manila (NCR)', code: 'NCR' }]);
}

function authView(app, mode, done) {
  const login = mode === 'login';
  app.innerHTML = `<div class="hero">${logo(64)}<strong>Green Wallet</strong><span>Simple, safe digital payments</span></div><h1>${login ? 'Log in' : 'Create account'}</h1>` + (login
    ? formHtml(field('Email or handle', 'login') + field('Password', 'password', 'type="password"'), 'Log in')
    : formHtml(nameFields() + field('Birthdate', 'birthdate', `type="date" max="${today()}"`) + field('Email', 'email', 'type="email"') + field('Handle', 'handle') + field('Password (8+ characters, letters and numbers)', 'password', 'type="password"') + '<label><input type="checkbox" name="terms"> I agree to the Terms and Conditions and Privacy Policy.</label>', 'Create account'))
    + `<p><button type="button" class="quiet" id="swap">${login ? 'Create an account' : 'I have an account'}</button></p>`;
  if (login) onSubmit($('form', app), async (d) => { await api('login', d); await done(); });
  else {
    $('[name="birthdate"]', app).onchange = (e) => { $('.error', app).textContent = ageOf(e.target.value) < 16 ? 'User has to be 16+' : ''; };
    onSubmit($('form', app), async (d) => { const r = await api('signup-start', d); signupEmail = r.email; codeView(app, r.code, done); });
  }
  $('#swap', app).onclick = () => authView(app, login ? 'register' : 'login', done);
}
function codeView(app, demoCode, done) {
  app.innerHTML = `<h1>Verify your email</h1><p>Enter the 6-digit code sent to ${esc(signupEmail)}.</p><p class="demo">Demo mode: no real email is sent. Your code is <strong class="money">${demoCode}</strong>.</p>${formHtml(field('6-digit code', 'code', 'inputmode="numeric" maxlength="6" autocomplete="one-time-code"'), 'Verify email')}<p><button type="button" class="quiet" id="resend">Resend code</button></p>`;
  $('#resend', app).onclick = async () => {
    try { const r = await api('signup-resend', { email: signupEmail }); $('strong.money', app).textContent = r.code; $('.error', app).textContent = 'A new code was sent.'; }
    catch (e) { $('.error', app).textContent = e.message; }
  };
  onSubmit($('form', app), async (d) => { await api('signup-code', { email: signupEmail, code: d.code }); pinView(app, done); });
}
function pinView(app, done) {
  app.innerHTML = `<h1>Create your transaction PIN</h1><p>You will enter this 4 to 6 digit PIN to confirm transfers and cash-outs.</p>${formHtml(field('PIN', 'pin', PIN) + field('Confirm PIN', 'pin2', PIN), 'Finish')}`;
  onSubmit($('form', app), async (d) => { await api('signup-pin', { email: signupEmail, ...d }); await done(); });
}

function verifyView(app, { user }) {
  if (user.status === 'Verified') { app.innerHTML = '<h1>Verify account</h1><p>Your account is already verified.</p><a class="button" href="#/home">Back to home</a>'; return; }
  app.innerHTML = `<h1>Verify account</h1>${formHtml(personFields('', user)
    + `<div id="guardian" hidden><h2>Parent or guardian consent</h2><p>You are 16 or 17, so a parent or guardian must fill in their details, upload their valid ID and give consent.</p>${personFields('g_')}<label><input type="checkbox" name="consent"> I consent, and I agree to the Terms and Conditions.</label></div>`, 'Submit for verification')}`;
  const form = $('form', app);
  let guardianWired = false;
  wireAddress(app, '');
  form.elements.birthdate.onchange = (e) => {
    const age = ageOf(e.target.value), minor = age >= 16 && age < 18;
    $('#guardian', app).hidden = !minor;
    $('.error', form).textContent = age < 16 ? 'User has to be 16+' : '';
    if (minor && !guardianWired) { guardianWired = true; wireAddress(app, 'g_'); }
  };
  onSubmit(form, async (d) => {
    d.idFile = d.idFile?.name; d.g_idFile = d.g_idFile?.name;
    await api('verify', d);
    app.innerHTML = '<h1>Verifying your identity…</h1><p>Checking your ID, details and age. Please wait.</p>';
    await new Promise((r) => setTimeout(r, 2500));
    location.hash = '#/home';
  });
}
const statusRows = (u, use) => u.status === 'Verified' ? [['Status', 'Verified']]
  : [['Status', `Unverified, ${Math.max(0, 90 - Math.floor((Date.now() - u.createdAt) / 864e5))} days left`], ['Transactions today', `${use.day} of 5`], ['Transactions this month', `${use.month} of 25`], ['Moved this month', `${peso(use.money)} of ₱10,000.00`]];

const billFields = (c) => `<label>Biller<select name="biller">${c.billers.map((o) => `<option>${esc(o)}</option>`).join('')}</select></label>` + field('Account number', 'account', 'autocomplete="off"');
const loadFields = (c) => `<label>Network<select name="telco">${c.telcos.map((o) => `<option>${esc(o)}</option>`).join('')}</select></label>` + field('Mobile number', 'mobile', 'inputmode="numeric" maxlength="11" placeholder="09XXXXXXXXX"')
  + `<label>Load amount<select name="amount">${c.load.map((a) => `<option value="${a}">₱${a}</option>`).join('')}</select></label>`;

async function notificationsView(app) {
  const { notes } = await api('notes');
  app.innerHTML = `<h1>Notifications</h1><ul class="ledger">${notes.length ? notes.map((n) => `<li class="note${n.read ? '' : ' unread'}">${esc(n.text)}<br><small>${new Date(n.created).toLocaleString()}</small></li>`).join('') : '<li>No notifications yet.</li>'}</ul>`;
}
function contactsView(app, state, refresh) {
  const list = state.contacts;
  app.innerHTML = `<h1>Contacts</h1><ul class="ledger">${list.length ? list.map((c) => `<li class="note"><strong>${esc(c.nick)}</strong> @${esc(c.handle)}<br><a href="#/send?to=${esc(c.handle)}">Send money</a> <button type="button" class="quiet" data-del="${esc(c.handle)}" aria-label="Remove ${esc(c.nick)}">Remove</button></li>`).join('') : '<li>No saved contacts yet.</li>'}</ul>${formHtml(field('Wallet ID, email or handle', 'to') + field('Nickname (optional)', 'nick', 'maxlength="20"'), 'Save contact')}`;
  app.querySelectorAll('[data-del]').forEach((b) => { b.onclick = async () => { await api('contact-del', { handle: b.dataset.del }); contactsView(app, await refresh(), refresh); }; });
  onSubmit($('form', app), async (d) => { await api('contact-add', d); contactsView(app, await refresh(), refresh); });
}
async function requestsView(app) {
  const { incoming, outgoing } = await api('requests');
  const li = (r, mine) => `<li class="note"><strong>${esc(r.name)}</strong> (@${esc(r.handle)}) <span class="money">${peso(r.amount)}</span> <span class="badge ${r.status}">${r.status}</span><br><small>${esc(r.note)}</small>${!mine && r.status === 'Pending' ? `<br><a class="button" href="#/send?to=${esc(r.handle)}&amount=${r.amount / 100}&req=${r.id}">Pay</a> <button type="button" class="quiet" data-decline="${r.id}">Decline</button>` : ''}</li>`;
  app.innerHTML = `<h1>Requests</h1>${formHtml(field('Request from (wallet ID, email or handle)', 'to') + field('Amount (PHP)', 'amount', 'inputmode="decimal"') + field('Note (optional)', 'note', 'maxlength="100"'), 'Send request')}<h2>Requests for you</h2><ul class="ledger">${incoming.map((r) => li(r, false)).join('') || '<li>None.</li>'}</ul><h2>Your requests</h2><ul class="ledger">${outgoing.map((r) => li(r, true)).join('') || '<li>None.</li>'}</ul>`;
  onSubmit($('form', app), async (d) => { d.amount = d.amount.replace(/[₱,\s]/g, ''); await api('request', d); requestsView(app); });
  app.querySelectorAll('[data-decline]').forEach((b) => { b.onclick = async () => { await api('request-decline', { id: b.dataset.decline }); requestsView(app); }; });
}
