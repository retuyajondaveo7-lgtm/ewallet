# Green Wallet (browser-only e-wallet, no real money)
Open `index.html` in Chrome, Edge or Firefox. Internet is needed only for the address lists on the Verify page.
Logins (password Password123, PIN 1234): maria and juan (Verified), ana (Unverified).
New accounts: details, then email code (shown on screen in demo mode), then PIN, then a 90-day notice.
Data is kept in this browser's localStorage; clear site data to reset.
Files: `js/api.js` (rules and data), `js/ui.js` (helpers), `js/views.js` (screens), `js/app.js` (routing).

Notes: pending bank cash-outs complete after 1 minute. To verify `ana`, use birthdate 1995-05-05 and her name as shown.
New PINs cannot be repeated or sequential digits (1111, 1234). Five wrong passwords or PINs lock the account for 15 minutes.

Added: pay bills, buy load, money requests, saved contacts, notifications (bell icon), wallet limits by tier
(Unverified ₱10,000, Verified ₱100,000 with ₱100,000 monthly incoming), modelled on GCash. Edit the numbers in `CAPS` and `INCOMING` in `js/api.js`.
