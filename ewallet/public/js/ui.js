export const $ = (s, root = document) => root.querySelector(s);
export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const peso = (c) => `₱${(c / 100).toLocaleString('en-PH', { minimumFractionDigits: 2 })}`;
export const toCentavos = (v) => /^\d{1,7}(\.\d{1,2})?$/.test(v) ? Math.round(Number(v) * 100) : 0;
export const field = (label, name, attrs = '') => `<label>${label}<input name="${name}" ${attrs}></label>`;
export const rows = (pairs) => `<dl>${pairs.map(([k, v]) => `<dt>${k}</dt><dd class="money">${esc(v)}</dd>`).join('')}</dl>`;
export const formHtml = (inner, action) => `<form novalidate>${inner}<p class="error" role="alert"></p><button>${action}</button></form>`;

/** Runs a submit handler once at a time, with a loading label and inline errors. */
export function onSubmit(form, handler) {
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
export function modal(html) {
  const d = $('#modal');
  d.close();
  d.innerHTML = `${html}<p><button type="button" class="quiet" data-close>Close</button></p>`;
  $('[data-close]', d).onclick = () => d.close();
  d.showModal();
  return d;
}
