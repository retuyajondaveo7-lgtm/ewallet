import { randomUUID } from 'node:crypto';
import { db, atomic } from './db.js';
import { check, centavos } from './validate.js';

export const LIMITS = { perTx: 5_000_000, daily: 10_000_000 };
export const CHANNELS = {
  cashin: { bank: ['Linked bank', 0], card: ['Debit card', 2500], otc: ['Partner counter', 1500], fail: ['Offline bank (test failure)', 0] },
  cashout: { bank: ['Bank transfer', 1500], counter: ['Partner counter', 2000] },
};
export function findRecipient(me, query) {
  const q = String(query ?? '').trim().replace(/^@/, '');
  const r = db.prepare('SELECT id,name,handle,wallet_id,status FROM users WHERE wallet_id=? OR email=? OR handle=?')
    .get(q.toUpperCase(), q.toLowerCase(), q.toLowerCase());
  check(r, 'No wallet matches that ID, email or handle.', 404);
  check(r.id !== me.id, 'You cannot send money to yourself.');
  return r;
}
export const history = (userId) => db.prepare('SELECT ref,type,counterparty,amount,fee,status,note,created FROM transactions WHERE user_id=? ORDER BY id DESC').all(userId);

function spentToday(userId) {
  const offset = 8 * 3600_000; // Asia/Manila
  const start = Math.floor((Date.now() + offset) / 86400_000) * 86400_000 - offset;
  return db.prepare("SELECT COALESCE(SUM(amount),0) n FROM transactions WHERE user_id=? AND type IN ('Send','Cash Out') AND status<>'Failed' AND created>=?").get(userId, start).n;
}
function record(userId, t, idem = null) {
  db.prepare('INSERT INTO transactions(ref,user_id,type,counterparty,amount,fee,status,note,created,idem) VALUES(?,?,?,?,?,?,?,?,?,?)')
    .run(t.ref, userId, t.type, t.counterparty, t.amount, t.fee, t.status, t.note, Date.now(), idem);
}
const move = (userId, delta) => db.prepare('UPDATE users SET balance=balance+? WHERE id=?').run(delta, userId);

/** Single entry point for money movement. The idempotency key makes retries safe. */
export function transact(userId, kind, body) {
  const idem = String(body.key ?? '');
  check(/^[\w-]{10,50}$/.test(idem), 'Missing request key.');
  const amount = centavos(body.amount);
  const type = { send: 'Send', cashin: 'Cash In', cashout: 'Cash Out' }[kind];
  return atomic(() => {
    const prior = db.prepare('SELECT ref,type,amount FROM transactions WHERE user_id=? AND idem=?').get(userId, idem);
    if (prior) {
      check(prior.type === type && prior.amount === amount, 'Request key already used.', 409);
      return prior.ref;
    }
    const me = db.prepare('SELECT * FROM users WHERE id=?').get(userId);
    check(amount <= LIMITS.perTx, 'Amount is over the ₱50,000 per-transaction limit.');
    const t = { ref: `TX-${randomUUID().slice(0, 13).toUpperCase()}`, type, amount, fee: 0, status: 'Completed', note: String(body.note ?? '').slice(0, 100) };
    let recipient;
    if (kind === 'send') {
      recipient = findRecipient(me, body.to);
      t.counterparty = `${recipient.name} (@${recipient.handle})`;
    } else {
      check(Object.hasOwn(CHANNELS[kind], body.channel), 'Choose a channel.');
      [t.counterparty, t.fee] = CHANNELS[kind][body.channel];
    }
    if (kind === 'cashin') {
      check(amount > t.fee, 'Amount must be more than the fee.');
      if (body.channel === 'fail') t.status = 'Failed';
      else move(me.id, amount - t.fee);
    } else {
      check(amount + t.fee <= me.balance, 'Insufficient balance.');
      check(spentToday(me.id) + amount <= LIMITS.daily, 'This would pass your ₱100,000 daily limit.');
      move(me.id, -(amount + t.fee));
      if (kind === 'cashout' && body.channel === 'bank') t.status = 'Pending';
    }
    record(me.id, t, idem);
    if (recipient) {
      move(recipient.id, amount);
      record(recipient.id, { ...t, type: 'Receive', counterparty: `${me.name} (@${me.handle})` });
    }
    return t.ref;
  });
}
