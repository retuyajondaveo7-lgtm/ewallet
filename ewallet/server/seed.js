import { db } from './db.js';
import { register } from './auth.js';
import { transact } from './wallet.js';

export function seed() {
  if (db.prepare('SELECT 1 FROM users').get()) return;
  const add = (handle, name) => register({ handle, name, email: `${handle}@demo.test`, password: 'Password123', pin: '1234' });
  const maria = add('maria', 'Maria Santos');
  add('juan', 'Juan Dela Cruz');
  db.prepare("UPDATE users SET status='Verified'").run();
  transact(maria, 'cashin', { key: 'seed-cashin-1', amount: '5000', channel: 'bank' });
  transact(maria, 'send', { key: 'seed-send-001', amount: '250', to: 'juan', note: 'Lunch' });
}
