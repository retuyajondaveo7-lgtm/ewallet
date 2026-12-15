// Browser-only "backend": same routes as the server version, data kept in localStorage.
const KEY = 'greenwallet_db_v1';
// Wallet size by tier, modelled on GCash Basic (₱10,000) and Fully Verified (₱100,000) wallets.
// Verified accounts also have a ₱100,000 monthly incoming limit. Real limits change, so keep them here.
const CAPS = { Unverified: 1000000, Verified: 10000000 }, INCOMING = 10000000;
const BILLERS = ['Meralco (electricity)', 'Maynilad (water)', 'Manila Water', 'PLDT Home (internet)', 'Converge (internet)', 'Globe Postpaid', 'Smart Postpaid', 'SSS', 'PhilHealth', 'Pag-IBIG'];
const TELCOS = ['Globe', 'Smart', 'TNT', 'GOMO', 'DITO'], LOAD = [10, 20, 50, 100, 200, 300, 500, 1000];
const fmt = (c) => `₱${(c / 100).toLocaleString('en-PH', { minimumFractionDigits: 2 })}`;
function notify(db, userId, text) { (db.notes ||= []).push({ userId, text, created: Date.now(), read: false }); }
function capCheck(db, u, add, self) {
  must(u.balance + add <= CAPS[u.status], self ? `This would put your balance over your ${fmt(CAPS[u.status])} wallet limit.` : 'This recipient cannot receive that amount right now.');
  const incoming = db.txs.filter((t) => t.userId === u.id && ['Cash In', 'Receive'].includes(t.type) && t.status !== 'Failed' && t.created >= monthStart()).reduce((n, t) => n + t.amount, 0);
  if (u.status === 'Verified') must(incoming + add <= INCOMING, self ? 'This would pass your ₱100,000 monthly incoming limit.' : 'This recipient cannot receive that amount right now.');
}
function settleRequest(db, me, b) {
  const r = (db.requests || []).find((x) => x.id === Number(b.req) && x.toId === me.id && x.status === 'Pending');
  if (!r || findRecipient(db, me, b.to).id !== r.fromId || centavos(b.amount) !== r.amount) return;
  r.status = 'Paid';
  notify(db, r.fromId, `${me.name} paid your request of ${fmt(r.amount)}.`);
}
const LIMITS = { perTx: 5000000, daily: 10000000 };
const CHANNELS = {
  cashin: { bank: ['Linked bank', 0], card: ['Debit card', 2500], otc: ['Partner counter', 1500], fail: ['Offline bank (test failure)', 0] },
  cashout: { bank: ['Bank transfer', 1500], counter: ['Partner counter', 2000] },
};
const fail = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
const must = (ok, message, status) => ok || fail(message, status);
const load = () => JSON.parse(localStorage.getItem(KEY) || '{"users":[],"txs":[],"session":null,"pending":{}}');
const save = (db) => localStorage.setItem(KEY, JSON.stringify(db));
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

async function hashSecret(secret, salt = hex(crypto.getRandomValues(new Uint8Array(16)))) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(salt), iterations: 100000 }, key, 256);
  return `${salt}:${hex(bits)}`;
}
const same = async (secret, stored) => (await hashSecret(String(secret), stored.split(':')[0])) === stored;
const text = (v, label, max = 60, min = 1) => {
  const s = typeof v === 'string' ? v.trim() : '';
  must(s.length >= min && s.length <= max, `${label} must be ${min}-${max} characters.`);
  return s;
};
/** "1234.50" becomes 123450 centavos; anything else is rejected. */
function centavos(v) {
  const m = /^(\d{1,7})(?:\.(\d{1,2}))?$/.exec(String(v ?? '').trim());
  must(m, 'Enter a valid amount with up to 2 decimals.');
  const n = Number(m[1]) * 100 + Number((m[2] || '').padEnd(2, '0'));
  must(n > 0, 'Amount must be more than zero.');
  return n;
}
const EXT = ['', 'Jr', 'Sr', 'II', 'III', 'IV'];
const newCode = () => String(100000 + crypto.getRandomValues(new Uint32Array(1))[0] % 900000);
const weakPin = (p) => /^(\d)\1+$/.test(p) || '0123456789'.includes(p) || '9876543210'.includes(p);
const BASIC = { perDay: 5, perMonth: 25, money: 1000000 };
const ageOf = (v) => { const [y, m, d] = String(v).split('-').map(Number), n = new Date(); return n.getFullYear() - y - (n.getMonth() + 1 < m || (n.getMonth() + 1 === m && n.getDate() < d) ? 1 : 0); };
function nameParts(b) {
  const mi = String(b.mi ?? '').trim(), ext = String(b.ext ?? '');
  must(/^[A-Za-z]?$/.test(mi), 'Middle initial must be one letter.');
  must(EXT.includes(ext), 'Choose a valid name extension.');
  return { first: text(b.first, 'First name', 40), last: text(b.last, 'Last name', 40), mi: mi.toUpperCase(), ext };
}
const fullName = (f) => [f.first, f.mi && `${f.mi}.`, f.last, f.ext].filter(Boolean).join(' ');
function birthdate(v) {
  must(/^\d{4}-\d{2}-\d{2}$/.test(v) && !isNaN(Date.parse(v)) && ageOf(v) >= 0 && ageOf(v) < 120, 'Enter a valid birthdate.');
  must(ageOf(v) >= 16, 'User has to be 16+');
  return v;
}
function buildUser(db, f, password, pin, status = 'Unverified') {
  const user = { id: Date.now() + db.users.length, ...f, name: fullName(f), mobile: '', status, balance: 0, fails: 0, lockedUntil: 0,
    createdAt: Date.now(), wallet_id: `GW${1e9 + Math.floor(Math.random() * 9e9)}`, password, pin };
  db.users.push(user);
  return user;
}
async function signupStart(db, b) {
  const f = { ...nameParts(b), birthdate: birthdate(b.birthdate), email: text(b.email, 'Email', 100).toLowerCase(), handle: text(b.handle, 'Handle', 20, 3).toLowerCase() };
  must(/^\S+@\S+\.\S+$/.test(f.email), 'Enter a valid email.');
  must(/^[a-z0-9_]+$/.test(f.handle), 'Handle: letters, numbers and _ only.');
  const password = text(b.password, 'Password', 72, 8);
  must(/[A-Za-z]/.test(password) && /\d/.test(password), 'Password needs both letters and numbers.');
  must(b.terms, 'Please agree to the Terms and Conditions.');
  must(!/^gw\d+$/.test(f.handle), 'That handle is reserved.');
  must(!db.users.some((u) => u.email === f.email || u.handle === f.handle), 'Email or handle is already taken.', 409);
  const code = newCode();
  db.pending[f.email] = { f, password: await hashSecret(password), code, expires: Date.now() + 600000, tries: 0, verified: false, sent: Date.now() };
  save(db);
  return { email: f.email, code }; // a real server would email the code instead of returning it
}
function signupCode(db, b) {
  const p = db.pending[String(b.email)];
  must(p && p.expires > Date.now(), 'Code expired. Please start again.');
  must(p.tries < 5, 'Too many attempts. Please start again.', 429);
  if (String(b.code).trim() !== p.code) { p.tries += 1; save(db); fail('That code is not correct.'); }
  p.verified = true;
  save(db);
}
async function signupPin(db, b) {
  const p = db.pending[String(b.email)];
  must(p && p.verified && p.expires > Date.now(), 'Please verify your email first.', 403);
  must(/^\d{4,6}$/.test(b.pin), 'PIN must be 4 to 6 digits.');
  must(!weakPin(b.pin), 'Choose a PIN that is not repeated or in sequence, like 1111 or 1234.');
  must(b.pin === b.pin2, 'PINs do not match.');
  const user = buildUser(db, p.f, p.password, await hashSecret(b.pin));
  delete db.pending[p.f.email];
  startSession(db, user);
}
function person(b, p = '') {
  const g = (k) => b[p + k];
  must(g('idFile'), `Upload ${p ? "the guardian's" : 'a'} valid ID.`);
  return { ...nameParts({ first: g('first'), last: g('last'), mi: g('mi'), ext: g('ext') }), birthdate: String(g('birthdate')), idType: text(g('idType'), 'ID type', 40), idFile: text(g('idFile'), 'ID file', 120),
    province: text(g('province'), 'Province', 80), city: text(g('city'), 'City or municipality', 80), barangay: text(g('barangay'), 'Barangay', 80), street: text(g('street'), 'House number and street', 120) };
}
const dayStart = () => { const o = 8 * 3600000; return Math.floor((Date.now() + o) / 86400000) * 86400000 - o; };
const monthStart = () => { const d = new Date(Date.now() + 8 * 3600000); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) - 8 * 3600000; };
function basicUsage(db, id) {
  const mine = db.txs.filter((t) => t.userId === id && t.status !== 'Failed');
  const own = (since) => mine.filter((t) => t.type !== 'Receive' && t.created >= since).length;
  return { day: own(dayStart()), month: own(monthStart()), money: mine.filter((t) => t.created >= monthStart()).reduce((n, t) => n + t.amount, 0) };
}
function findRecipient(db, me, query) {
  const q = String(query ?? '').trim().replace(/^@/, '').toLowerCase();
  const r = db.users.find((u) => u.wallet_id.toLowerCase() === q || u.email === q || u.handle === q);
  must(r, 'No wallet matches that ID, email or handle.', 404);
  must(r.id !== me.id, 'You cannot send money to yourself.');
  return r;
}
async function verifyPin(db, me, pin) {
  must(me.lockedUntil < Date.now(), 'Too many wrong PINs. Try again in 15 minutes.', 429);
  if (await same(pin, me.pin)) { me.fails = 0; return save(db); }
  me.fails += 1;
  if (me.fails >= 5) { me.fails = 0; me.lockedUntil = Date.now() + 900000; }
  save(db);
  fail('Wrong PIN.', 403);
}
function spentToday(db, id) {
  const off = 8 * 3600000, start = Math.floor((Date.now() + off) / 86400000) * 86400000 - off; // Asia/Manila
  return db.txs.filter((t) => t.userId === id && ['Send', 'Cash Out', 'Pay Bill', 'Buy Load'].includes(t.type) && t.status !== 'Failed' && t.created >= start)
    .reduce((sum, t) => sum + t.amount, 0);
}
/** All checks run before any balance changes, then the ledger is only ever appended to. */
function transact(db, me, kind, b) {
  const key = String(b.key ?? '');
  must(/^[\w-]{10,50}$/.test(key), 'Missing request key.');
  const amount = centavos(b.amount), type = { send: 'Send', cashin: 'Cash In', cashout: 'Cash Out', bill: 'Pay Bill', load: 'Buy Load' }[kind];
  const prior = db.txs.find((t) => t.userId === me.id && t.idem === key);
  if (prior) { must(prior.type === type && prior.amount === amount, 'Request key already used.', 409); return prior.ref; }
  must(amount <= LIMITS.perTx, 'Amount is over the ₱50,000 per-transaction limit.');
  if (me.status === 'Unverified') {
    must(Date.now() < me.createdAt + 90 * 86400000, 'Your unverified account has expired. Please verify your account.');
    const u = basicUsage(db, me.id);
    must(u.day < BASIC.perDay, 'Unverified accounts are limited to 5 transactions a day.');
    must(u.month < BASIC.perMonth, 'Unverified accounts are limited to 25 transactions a month.');
    must(u.money + amount <= BASIC.money, 'Unverified accounts can move up to ₱10,000 a month in total.');
  }
  const t = { ref: `TX-${crypto.randomUUID().slice(0, 13).toUpperCase()}`, type, amount, fee: 0, status: 'Completed', note: String(b.note ?? '').slice(0, 100), created: Date.now() };
  let to;
  if (kind === 'send') {
    to = findRecipient(db, me, b.to);
    t.counterparty = `${to.name} (@${to.handle})`;
    must(to.status !== 'Unverified' || basicUsage(db, to.id).money + amount <= BASIC.money, 'This recipient cannot receive that amount this month.');
    capCheck(db, to, amount, false);
  } else if (kind === 'bill') {
    must(BILLERS.includes(b.biller), 'Choose a biller.');
    must(/^[\w-]{4,20}$/.test(String(b.account)), 'Enter a valid account number (4-20 letters, digits or dashes).');
    t.counterparty = `${b.biller}, account ${b.account}`;
  } else if (kind === 'load') {
    must(TELCOS.includes(b.telco), 'Choose a network.');
    must(/^09\d{9}$/.test(String(b.mobile)), 'Enter an 11-digit mobile number starting with 09.');
    must(LOAD.includes(amount / 100), 'Choose a load amount.');
    t.counterparty = `${b.telco} ${b.mobile}`;
  } else {
    must(Object.hasOwn(CHANNELS[kind], b.channel), 'Choose a channel.');
    [t.counterparty, t.fee] = CHANNELS[kind][b.channel];
  }
  if (kind === 'cashin') {
    must(amount > t.fee, 'Amount must be more than the fee.');
    if (b.channel !== 'fail') capCheck(db, me, amount - t.fee, true);
    if (b.channel === 'fail') t.status = 'Failed'; else me.balance += amount - t.fee;
  } else {
    must(amount + t.fee <= me.balance, 'Insufficient balance.');
    must(spentToday(db, me.id) + amount <= LIMITS.daily, 'This would pass your ₱100,000 daily limit.');
    me.balance -= amount + t.fee;
    if (kind === 'cashout' && b.channel === 'bank') t.status = 'Pending';
  }
  db.txs.push({ ...t, userId: me.id, idem: key });
  if (to) { to.balance += amount; notify(db, to.id, `You received ${fmt(amount)} from ${me.name}.`); db.txs.push({ ...t, userId: to.id, type: 'Receive', counterparty: `${me.name} (@${me.handle})`, idem: null }); }
  return t.ref;
}
async function seed() {
  const db = load();
  if (db.users.length) return;
  const mk = async (handle, first, last, status) => buildUser(db, { first, last, mi: '', ext: '', birthdate: '1995-05-05', email: `${handle}@demo.test`, handle },
    await hashSecret('Password123'), await hashSecret('1234'), status);
  const maria = await mk('maria', 'Maria', 'Santos', 'Verified');
  await mk('juan', 'Juan', 'Dela Cruz', 'Verified');
  await mk('ana', 'Ana', 'Reyes', 'Unverified');
  transact(db, maria, 'cashin', { key: 'seed-cashin-1', amount: '5000', channel: 'bank' });
  transact(db, maria, 'send', { key: 'seed-send-001', amount: '250', to: 'juan', note: 'Lunch' });
  save(db);
}
const ready = seed();
const startSession = (db, user) => { sessionStorage.removeItem('gw_welcome'); db.session = { userId: user.id, expires: Date.now() + 3600000 }; save(db); };

/** Pending cash-outs complete after a minute: a status change on the same entry, never a deletion. */
function settle(db) {
  let n = 0;
  db.txs.forEach((t) => { if (t.status === 'Pending' && Date.now() - t.created > 60000) { t.status = 'Completed'; t.settled = Date.now(); n += 1; notify(db, t.userId, `Your cash out of ${fmt(t.amount)} is complete.`); } });
  return n;
}
async function run(path, body) {
  await ready;
  const [route, qs] = path.split('?');
  const db = load(), b = body || {};
  if (settle(db)) save(db);
  if (route === 'signup-start') return signupStart(db, b);
  if (route === 'signup-resend') {
    const p = db.pending[String(b.email)];
    must(p, 'Please start again.');
    must(Date.now() - p.sent > 30000, 'Please wait 30 seconds before asking for a new code.', 429);
    Object.assign(p, { code: newCode(), sent: Date.now(), tries: 0, expires: Date.now() + 600000 });
    save(db);
    return { code: p.code };
  }
  if (route === 'signup-code') { signupCode(db, b); return {}; }
  if (route === 'signup-pin') { await signupPin(db, b); return {}; }
  if (route === 'login') {
    const id = String(b.login ?? '').trim().toLowerCase();
    const user = db.users.find((u) => u.email === id || u.handle === id);
    must(!user || (user.loginLockedUntil || 0) < Date.now(), 'Too many failed logins. Try again in 15 minutes.', 429);
    if (!(user && await same(b.password, user.password))) {
      if (user) { user.loginFails = (user.loginFails || 0) + 1; if (user.loginFails >= 5) { user.loginFails = 0; user.loginLockedUntil = Date.now() + 900000; } save(db); }
      fail('Wrong email/handle or password.', 401);
    }
    user.loginFails = 0;
    startSession(db, user);
    return {};
  }
  const me = db.session && db.session.expires > Date.now() && db.users.find((u) => u.id === db.session.userId);
  must(me, 'Please log in.', 401);
  switch (route) {
    case 'logout': sessionStorage.removeItem('gw_welcome'); db.session = null; save(db); return {};
    case 'me': {
      const { email, handle, wallet_id, name, mobile, status, balance, createdAt, birthdate, first, last, mi, ext } = me;
      const transactions = db.txs.filter((t) => t.userId === me.id).reverse()
        .map(({ ref, type, counterparty, amount, fee, status, note, created }) => ({ ref, type, counterparty, amount, fee, status, note, created }));
      return { user: { email, handle, wallet_id, name, mobile, status, balance, createdAt, birthdate, first, last, mi, ext }, usage: basicUsage(db, me.id), transactions, limits: { ...LIMITS, wallet: CAPS[me.status] }, channels: CHANNELS, contacts: me.contacts || [], catalog: { billers: BILLERS, telcos: TELCOS, load: LOAD }, unread: (db.notes || []).filter((n) => n.userId === me.id && !n.read).length };
    }
    case 'recipient': { const r = findRecipient(db, me, new URLSearchParams(qs).get('q')); return { name: r.name, handle: r.handle, wallet_id: r.wallet_id, status: r.status }; }
    case 'profile': {
      const mobile = String(b.mobile ?? '').trim();
      must(/^(\+?\d{7,15})?$/.test(mobile), 'Enter a valid mobile number.');
      me.name = text(b.name, 'Display name'); me.mobile = mobile; save(db);
      return {};
    }
    case 'send': case 'cashin': case 'cashout': case 'bill': case 'load': {
      await verifyPin(db, me, b.pin);
      const ref = transact(db, me, route, b);
      if (route === 'send') settleRequest(db, me, b);
      save(db);
      return { ref };
    }
    case 'notes': {
      const list = (db.notes || []).filter((n) => n.userId === me.id), out = list.slice().reverse().slice(0, 50).map(({ text, created, read }) => ({ text, created, read }));
      list.forEach((n) => { n.read = true; });
      save(db);
      return { notes: out };
    }
    case 'contact-add': {
      const r = findRecipient(db, me, b.to);
      me.contacts ||= [];
      must(me.contacts.length < 20, 'You can save up to 20 contacts.');
      must(!me.contacts.some((c) => c.handle === r.handle), 'Already in your contacts.');
      me.contacts.push({ handle: r.handle, nick: text(b.nick || r.first, 'Nickname', 20) });
      save(db);
      return {};
    }
    case 'contact-del': me.contacts = (me.contacts || []).filter((c) => c.handle !== b.handle); save(db); return {};
    case 'request': {
      const r = findRecipient(db, me, b.to), amount = centavos(b.amount);
      must(amount <= LIMITS.perTx, 'Amount is over the ₱50,000 per-transaction limit.');
      (db.requests ||= []).push({ id: Date.now(), fromId: me.id, toId: r.id, amount, note: String(b.note ?? '').slice(0, 100), status: 'Pending', created: Date.now() });
      notify(db, r.id, `${me.name} requested ${fmt(amount)} from you.`);
      save(db);
      return {};
    }
    case 'requests': {
      const view = (x, other) => { const u = db.users.find((y) => y.id === other); return { id: x.id, name: u.name, handle: u.handle, amount: x.amount, note: x.note, status: x.status }; };
      const all = (db.requests || []).slice().reverse();
      return { incoming: all.filter((x) => x.toId === me.id).map((x) => view(x, x.fromId)), outgoing: all.filter((x) => x.fromId === me.id).map((x) => view(x, x.toId)) };
    }
    case 'request-decline': {
      const r = (db.requests || []).find((x) => x.id === Number(b.id) && x.toId === me.id && x.status === 'Pending');
      must(r, 'Request not found.', 404);
      r.status = 'Declined';
      notify(db, r.fromId, `${me.name} declined your request of ${fmt(r.amount)}.`);
      save(db);
      return {};
    }
    case 'change-pin':
      await verifyPin(db, me, b.old);
      must(/^\d{4,6}$/.test(b.pin), 'PIN must be 4 to 6 digits.');
  must(!weakPin(b.pin), 'Choose a PIN that is not repeated or in sequence, like 1111 or 1234.');
      must(b.pin === b.pin2, 'PINs do not match.');
      me.pin = await hashSecret(b.pin);
      save(db);
      return {};
    case 'verify': {
      must(me.status !== 'Verified', 'Your account is already verified.');
      const p = person(b), age = ageOf(birthdate(p.birthdate));
      must(p.birthdate === me.birthdate, 'Birthdate does not match the one used at sign-up.');
      must(p.first.toLowerCase() === me.first.toLowerCase() && p.last.toLowerCase() === me.last.toLowerCase(), 'First and last name must match your account.');
      if (age < 18) {
        must(b.consent, 'A parent or guardian must tick the consent box.');
        const g = person(b, 'g_');
        must(ageOf(birthdate(g.birthdate)) >= 18, 'The parent or guardian must be 18 or older.');
        me.guardian = g;
      }
      Object.assign(me, { status: 'Verified', verifiedAt: Date.now(), identity: p });
      notify(db, me.id, 'Your account is now verified. Higher limits are unlocked.');
      save(db);
      return { minor: age < 18 };
    }
    default: return fail('Not found.', 404);
  }
}

// One request at a time (and one tab at a time where Web Locks exist), so overlapping
// requests cannot overwrite each other's balance changes.
let queue = Promise.resolve();
function api(path, body) {
  const result = queue.then(() => (navigator.locks ? navigator.locks.request('gw-db', () => run(path, body)) : run(path, body)));
  queue = result.catch(() => {});
  return result;
}
