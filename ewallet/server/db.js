import { DatabaseSync } from 'node:sqlite';
export const db = new DatabaseSync(process.env.DB_FILE || 'wallet.db');
db.exec(`
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, email TEXT UNIQUE, handle TEXT UNIQUE, wallet_id TEXT UNIQUE,
  name TEXT, mobile TEXT DEFAULT '', password TEXT, pin TEXT, status TEXT DEFAULT 'Unverified',
  balance INTEGER NOT NULL DEFAULT 0 CHECK(balance >= 0), pin_fails INTEGER DEFAULT 0, locked_until INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, user_id INTEGER REFERENCES users(id), expires INTEGER);
CREATE TABLE IF NOT EXISTS transactions(id INTEGER PRIMARY KEY, ref TEXT, user_id INTEGER REFERENCES users(id),
  type TEXT, counterparty TEXT, amount INTEGER, fee INTEGER, status TEXT, note TEXT, created INTEGER,
  idem TEXT, UNIQUE(user_id, idem));
CREATE TRIGGER IF NOT EXISTS ledger_no_delete BEFORE DELETE ON transactions BEGIN SELECT RAISE(ABORT,'immutable'); END;
CREATE TRIGGER IF NOT EXISTS ledger_no_update BEFORE UPDATE ON transactions WHEN OLD.status <> 'Pending' BEGIN SELECT RAISE(ABORT,'immutable'); END;
`);
export function atomic(fn) {
  db.exec('BEGIN IMMEDIATE');
  try { const out = fn(); db.exec('COMMIT'); return out; }
  catch (e) { db.exec('ROLLBACK'); throw e; }
}
