# Pitaka e-wallet (simulation, no real money)

## Setup
Requires Node.js 24+. No `npm install` needed.
`npm start`, then open http://localhost:3000. To reset data, stop the server and delete `wallet.db`.

## Test accounts
| Handle | Password | PIN |
|---|---|---|
| maria | Password123 | 1234 |
| juan | Password123 | 1234 |

## Demo walkthrough
1. Log in as maria; check balance and recent activity.
2. Send ₱100 to `juan`: review, PIN, receipt.
3. Try 0, -5, abc and 999999 to show the guards.
4. Cash in by card (fee), then with "Offline bank" (Failed).
5. Cash out to bank (Pending).
6. Filter History and open a receipt.
7. Create a payment link, log out, open it, log in as juan.

## Structure
- `server/index.js` routes, `auth.js`, `wallet.js` (money rules), `validate.js`, `db.js`, `seed.js`
- `public/js/api.js` data access, `ui.js` helpers, `views.js` screens, `app.js` routing and state

## Schema
- `users`: identity, hashed password and PIN, status, balance, PIN lockout
- `sessions`: hashed token, user, expiry
- `transactions`: ledger (ref, user, type, counterparty, amount, fee, status, note, time, idempotency key)
- Limits are constants in `wallet.js`: ₱50,000 per transaction, ₱100,000 daily.

## Safety design
Integer centavos; atomic SQL transactions; idempotency keys against double submits; scrypt hashing; HttpOnly SameSite cookies; output escaping and CSP; triggers block deleting entries or editing final ones.

## Known limits
No QR image (shareable link instead), no reversal or pending-settlement flow, no real verification, no login rate limit, no automated tests.
