import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { db } from './db.js';
import * as auth from './auth.js';
import * as wallet from './wallet.js';
import { AppError, check, text } from './validate.js';
import { seed } from './seed.js';

const FILES = { '/': 'index.html', '/styles.css': 'styles.css', '/js/app.js': 'js/app.js', '/js/api.js': 'js/api.js', '/js/ui.js': 'js/ui.js', '/js/views.js': 'js/views.js' };
const MIME = { html: 'text/html', css: 'text/css', js: 'text/javascript' };
const cookie = (token, age) => `sid=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${age}${process.env.NODE_ENV === 'production' ? '; Secure' : ''}`;
const profile = ({ email, handle, wallet_id, name, mobile, status, balance }) => ({ email, handle, wallet_id, name, mobile, status, balance });

async function readJson(req) {
  check(req.headers['content-type'] === 'application/json', 'JSON required.', 415);
  let raw = '';
  for await (const chunk of req) { raw += chunk; check(raw.length < 5000, 'Request too large.', 413); }
  try { return JSON.parse(raw) ?? {}; } catch { throw new AppError('Invalid JSON.'); }
}
async function api(req, res, url) {
  const token = /(?:^|; )sid=([a-f0-9]+)/.exec(req.headers.cookie)?.[1] ?? '';
  const route = `${req.method} ${url.pathname.slice(5)}`;
  const body = req.method === 'POST' ? await readJson(req) : {};
  if (route === 'POST register' || route === 'POST login') {
    const id = route === 'POST register' ? auth.register(body) : auth.login(body);
    res.setHeader('Set-Cookie', cookie(auth.startSession(id), 3600));
    return {};
  }
  const user = auth.sessionUser(token);
  switch (route) {
    case 'POST logout': auth.endSession(token); res.setHeader('Set-Cookie', cookie('', 0)); return {};
    case 'GET me': return { user: profile(user), transactions: wallet.history(user.id), limits: wallet.LIMITS, channels: wallet.CHANNELS };
    case 'GET recipient': { const { id, ...r } = wallet.findRecipient(user, url.searchParams.get('q')); return r; }
    case 'POST profile': {
      const mobile = String(body.mobile ?? '').trim();
      check(/^(\+?\d{7,15})?$/.test(mobile), 'Enter a valid mobile number.');
      db.prepare('UPDATE users SET name=?, mobile=? WHERE id=?').run(text(body.name, 'Display name'), mobile, user.id);
      return {};
    }
    case 'POST send': case 'POST cashin': case 'POST cashout':
      auth.verifyPin(user, body.pin);
      return { ref: wallet.transact(user.id, route.slice(5), body) };
    default: throw new AppError('Not found.', 404);
  }
}
seed();
createServer(async (req, res) => {
  res.setHeader('Content-Security-Policy', "default-src 'self'");
  res.setHeader('X-Content-Type-Options', 'nosniff');
  const reply = (status, data, type = 'application/json') => res.writeHead(status, { 'Content-Type': `${type}; charset=utf-8` }).end(data);
  try {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname.startsWith('/api/')) return reply(200, JSON.stringify(await api(req, res, url)));
    const file = FILES[url.pathname];
    if (!file) return reply(404, 'Not found', 'text/plain');
    reply(200, await readFile(new URL(`../public/${file}`, import.meta.url)), MIME[file.split('.').pop()]);
  } catch (e) {
    if (!(e instanceof AppError)) console.error(e);
    reply(e.status ?? 500, JSON.stringify({ error: e instanceof AppError ? e.message : 'Server error. Please try again.' }));
  }
}).listen(process.env.PORT || 3000, () => console.log(`http://localhost:${process.env.PORT || 3000}`));
