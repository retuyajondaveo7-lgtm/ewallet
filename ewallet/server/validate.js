export class AppError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}
export const check = (ok, message, status) => { if (!ok) throw new AppError(message, status); };
export const text = (v, label, max = 60, min = 1) => {
  const s = typeof v === 'string' ? v.trim() : '';
  check(s.length >= min && s.length <= max, `${label} must be ${min}-${max} characters.`);
  return s;
};
/** "1,234.50" is rejected; "1234.50" becomes 123450 centavos. */
export const centavos = (v) => {
  const m = /^(\d{1,7})(?:\.(\d{1,2}))?$/.exec(String(v ?? '').trim());
  check(m, 'Enter a valid amount with up to 2 decimals.');
  const n = Number(m[1]) * 100 + Number((m[2] || '').padEnd(2, '0'));
  check(n > 0, 'Amount must be more than zero.');
  return n;
};
