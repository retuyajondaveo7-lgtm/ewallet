import { randomBytes, scryptSync, timingSafeEqual, createHash, randomInt } from 'node:crypto';
import { db } from './db.js';
import { check, text } from './validate.js';

const hash = (secret, salt = randomBytes(16).toString('hex')) => `${salt}:${scryptSync(secret, salt, 32).toString('hex')}`;
const matches = (secret, stored) => timingSafeEqual(Buffer.from(hash(String(secret), stored.split(':')[0])), Buffer.from(stored));
const digest = (t) => createHash('sha256').update(t).digest('hex');

export function register(body) {
  const email = text(body.email, 'Email', 100).toLowerCase();
  const handle = text(body.handle, 'Handle', 20, 3).toLowerCase();
  const name = text(body.name, 'Full name');
  check(/^\S+@\S+\.\S+$/.test(email), 'Enter a valid email.');
  check(/^[a-z0-9_]+$/.test(handle), 'Handle: letters, numbers and _ only.');
  const password = text(body.password, 'Password', 72, 8);
  check(/^\d{4,6}$/.test(body.pin), 'PIN must be 4 to 6 digits.');
  check(!db.prepare('SELECT 1 FROM users WHERE email=? OR handle=?').get(email, handle), 'Email or handle is already taken.', 409);
  const walletId = `PW${randomInt(1e9, 1e10)}`;
  return db.prepare('INSERT INTO users(email,handle,wallet_id,name,password,pin) VALUES(?,?,?,?,?,?)')
    .run(email, handle, walletId, name, hash(password), hash(body.pin)).lastInsertRowid;
}
export function login({ login, password }) {
  const id = String(login ?? '').trim().toLowerCase();
  const user = db.prepare('SELECT * FROM users WHERE email=? OR handle=?').get(id, id);
  check(user && matches(password, user.password), 'Wrong email/handle or password.', 401);
  return user.id;
}
export function startSession(userId) {
  const token = randomBytes(32).toString('hex');
  db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(digest(token), userId, Date.now() + 3600_000);
  return token;
}
export const endSession = (token) => db.prepare('DELETE FROM sessions WHERE token=?').run(digest(token));
export function sessionUser(token) {
  const user = db.prepare('SELECT u.* FROM users u JOIN sessions s ON s.user_id=u.id WHERE s.token=? AND s.expires>?').get(digest(token), Date.now());
  check(user, 'Please log in.', 401);
  return user;
}
export function verifyPin(user, pin) {
  check(user.locked_until < Date.now(), 'Too many wrong PINs. Try again in 15 minutes.', 429);
  if (matches(pin, user.pin)) return db.prepare('UPDATE users SET pin_fails=0 WHERE id=?').run(user.id);
  const fails = user.pin_fails + 1;
  db.prepare('UPDATE users SET pin_fails=?, locked_until=? WHERE id=?').run(fails % 5, fails >= 5 ? Date.now() + 900_000 : 0, user.id);
  check(false, 'Wrong PIN.', 403);
}
