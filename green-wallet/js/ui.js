const $ = (s, root = document) => root.querySelector(s);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const peso = (c) => `₱${(c / 100).toLocaleString('en-PH', { minimumFractionDigits: 2 })}`;
const toCentavos = (v) => /^\d{1,7}(\.\d{1,2})?$/.test(v) ? Math.round(Number(v) * 100) : 0;
const field = (label, name, attrs = '') => `<label>${label}<input name="${name}" ${attrs}></label>`;
const rows = (pairs) => `<dl>${pairs.map(([k, v]) => `<dt>${k}</dt><dd class="money">${esc(v)}</dd>`).join('')}</dl>`;
const formHtml = (inner, action) => `<form novalidate>${inner}<p class="error" role="alert"></p><button>${action}</button></form>`;

/** Runs a submit handler once at a time, with a loading label and inline errors. */
function onSubmit(form, handler) {
  let busy = false;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (busy) return;
    const button = $('button:not([type="button"])', form), label = button.textContent;
    busy = button.disabled = true;
    button.textContent = 'Processing…';
    $('.error', form).textContent = '';
    try { await handler(Object.fromEntries(new FormData(form))); }
    catch (err) { $('.error', form).textContent = err.message; }
    finally { busy = button.disabled = false; button.textContent = label; }
  });
}
function modal(html) {
  const d = $('#modal');
  d.close();
  d.innerHTML = `${html}<p><button type="button" class="quiet" data-close>Close</button></p>`;
  $('[data-close]', d).onclick = () => d.close();
  d.showModal();
  return d;
}

document.addEventListener('click', async (e) => {
  const copy = e.target.closest('[data-copy]'), pick = e.target.closest('[data-to]');
  if (pick) $('[name="to"]').value = pick.dataset.to;
  if (!copy) return;
  try { await navigator.clipboard.writeText(copy.dataset.copy); copy.textContent = 'Copied'; }
  catch { copy.textContent = 'Select the text and copy it manually'; }
});

const logo = (n = 32) => `<svg width="${n}" height="${n}" viewBox="0 0 48 48" aria-hidden="true" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="gwl" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#3ddc84"/><stop offset="1" stop-color="#0b4f29"/></linearGradient></defs><rect width="48" height="48" rx="12" fill="url(#gwl)"/><path d="M24 15C24 9 28 6 35 6c0 6-4 9-11 9z" fill="#f2b63d"/><rect x="9" y="17" width="30" height="22" rx="5" fill="#fff"/><rect x="26" y="24" width="13" height="8" rx="4" fill="#d9f3e2"/><circle cx="31" cy="28" r="2.2" fill="#14803f"/></svg>`;
