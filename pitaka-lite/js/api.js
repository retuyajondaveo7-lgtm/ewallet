// Browser-only "backend": same routes as the server version, data kept in localStorage.
const KEY = 'pitaka_db_v1';
const LIMITS = { perTx: 5000000, daily: 10000000 };
const CHANNELS = {
  cashin: { bank: ['Linked bank', 0], card: ['Debit card', 2500], otc: ['Partner counter', 1500], fail: ['Offline bank (test failure)', 0] },
  cashout: { bank: ['Bank transfer', 1500], counter: ['Partner counter', 2000] },
};
const fail = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
const must = (ok, message, status) => ok || fail(message, status);
const load = () => JSON.parse(localStorage.getItem(KEY) || '{"users":[],"txs":[],"session":null}');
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
async function createUser(db, b) {
  const email = text(b.email, 'Email', 100).toLowerCase(), handle = text(b.handle, 'Handle', 20, 3).toLowerCase();
  must(/^\S+@\S+\.\S+$/.test(email), 'Enter a valid email.');
  must(/^[a-z0-9_]+$/.test(handle), 'Handle: letters, numbers and _ only.');
  const name = text(b.name, 'Full name'), password = text(b.password, 'Password', 72, 8);
  must(/^\d{4,6}$/.test(b.pin), 'PIN must be 4 to 6 digits.');
  must(!db.users.some((u) => u.email === email || u.handle === handle), 'Email or handle is already taken.', 409);
  const user = { id: Date.now() + db.users.length, email, handle, name, mobile: '', status: 'Unverified', balance: 0, fails: 0, lockedUntil: 0,
    wallet_id: `PW${1e9 + Math.floor(Math.random() * 9e9)}`, password: await hashSecret(password), pin: await hashSecret(b.pin) };
  db.users.push(user);
  return user;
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
  return db.txs.filter((t) => t.userId === id && ['Send', 'Cash Out'].includes(t.type) && t.status !== 'Failed' && t.created >= start)
    .reduce((sum, t) => sum + t.amount, 0);
}
/** All checks run before any balance changes, then the ledger is only ever appended to. */
function transact(db, me, kind, b) {
  const key = String(b.key ?? '');
  must(/^[\w-]{10,50}$/.test(key), 'Missing request key.');
  const amount = centavos(b.amount), type = { send: 'Send', cashin: 'Cash In', cashout: 'Cash Out' }[kind];
  const prior = db.txs.find((t) => t.userId === me.id && t.idem === key);
  if (prior) { must(prior.type === type && prior.amount === amount, 'Request key already used.', 409); return prior.ref; }
  must(amount <= LIMITS.perTx, 'Amount is over the ₱50,000 per-transaction limit.');
  const t = { ref: `TX-${crypto.randomUUID().slice(0, 13).toUpperCase()}`, type, amount, fee: 0, status: 'Completed', note: String(b.note ?? '').slice(0, 100), created: Date.now() };
  let to;
  if (kind === 'send') {
    to = findRecipient(db, me, b.to);
    t.counterparty = `${to.name} (@${to.handle})`;
  } else {
    must(Object.hasOwn(CHANNELS[kind], b.channel), 'Choose a channel.');
    [t.counterparty, t.fee] = CHANNELS[kind][b.channel];
  }
  if (kind === 'cashin') {
    must(amount > t.fee, 'Amount must be more than the fee.');
    if (b.channel === 'fail') t.status = 'Failed'; else me.balance += amount - t.fee;
  } else {
    must(amount + t.fee <= me.balance, 'Insufficient balance.');
    must(spentToday(db, me.id) + amount <= LIMITS.daily, 'This would pass your ₱100,000 daily limit.');
    me.balance -= amount + t.fee;
    if (kind === 'cashout' && b.channel === 'bank') t.status = 'Pending';
  }
  db.txs.push({ ...t, userId: me.id, idem: key });
  if (to) { to.balance += amount; db.txs.push({ ...t, userId: to.id, type: 'Receive', counterparty: `${me.name} (@${me.handle})`, idem: null }); }
  return t.ref;
}
async function seed() {
  const db = load();
  if (db.users.length) return;
  const maria = await createUser(db, { handle: 'maria', name: 'Maria Santos', email: 'maria@demo.test', password: 'Password123', pin: '1234' });
  await createUser(db, { handle: 'juan', name: 'Juan Dela Cruz', email: 'juan@demo.test', password: 'Password123', pin: '1234' });
  db.users.forEach((u) => { u.status = 'Verified'; });
  transact(db, maria, 'cashin', { key: 'seed-cashin-1', amount: '5000', channel: 'bank' });
  transact(db, maria, 'send', { key: 'seed-send-001', amount: '250', to: 'juan', note: 'Lunch' });
  save(db);
}
const ready = seed();
const startSession = (db, user) => { db.session = { userId: user.id, expires: Date.now() + 3600000 }; save(db); };

async function api(path, body) {
  await ready;
  const [route, qs] = path.split('?');
  const db = load(), b = body || {};
  if (route === 'register') { startSession(db, await createUser(db, b)); return {}; }
  if (route === 'login') {
    const id = String(b.login ?? '').trim().toLowerCase();
    const user = db.users.find((u) => u.email === id || u.handle === id);
    must(user && await same(b.password, user.password), 'Wrong email/handle or password.', 401);
    startSession(db, user);
    return {};
  }
  const me = db.session && db.session.expires > Date.now() && db.users.find((u) => u.id === db.session.userId);
  must(me, 'Please log in.', 401);
  switch (route) {
    case 'logout': db.session = null; save(db); return {};
    case 'me': {
      const { email, handle, wallet_id, name, mobile, status, balance } = me;
      const transactions = db.txs.filter((t) => t.userId === me.id).reverse()
        .map(({ ref, type, counterparty, amount, fee, status, note, created }) => ({ ref, type, counterparty, amount, fee, status, note, created }));
      return { user: { email, handle, wallet_id, name, mobile, status, balance }, transactions, limits: LIMITS, channels: CHANNELS };
    }
    case 'recipient': { const r = findRecipient(db, me, new URLSearchParams(qs).get('q')); return { name: r.name, handle: r.handle, wallet_id: r.wallet_id, status: r.status }; }
    case 'profile': {
      const mobile = String(b.mobile ?? '').trim();
      must(/^(\+?\d{7,15})?$/.test(mobile), 'Enter a valid mobile number.');
      me.name = text(b.name, 'Display name'); me.mobile = mobile; save(db);
      return {};
    }
    case 'send': case 'cashin': case 'cashout': {
      await verifyPin(db, me, b.pin);
      const ref = transact(db, me, route, b);
      save(db);
      return { ref };
    }
    default: return fail('Not found.', 404);
  }
}
