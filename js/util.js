// Small shared helpers: ids, money and date formatting, period math.

export function uid() {
  if (globalThis.crypto && crypto.randomUUID) return crypto.randomUUID();
  return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}

const nf = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 0 });

/** 1234567.4 -> "1,234,567" (rounded to whole won) */
export function won(n) {
  const v = Math.round(Number(n) || 0);
  return nf.format(v === 0 ? 0 : v); // avoid "-0"
}

/** Parse "12,300" / "12300원" / "1.2만" -> number, or NaN */
export function parseAmount(s) {
  if (typeof s === 'number') return s;
  if (!s) return NaN;
  let t = String(s).replace(/[\s,원₩]/g, '');
  let mult = 1;
  if (/만$/.test(t)) { mult = 10000; t = t.slice(0, -1); }
  else if (/천$/.test(t)) { mult = 1000; t = t.slice(0, -1); }
  const v = parseFloat(t);
  return Number.isFinite(v) ? v * mult : NaN;
}

export const pad2 = (n) => String(n).padStart(2, '0');

/** Date -> "YYYY-MM-DD" in local time */
export function ymd(d) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function todayYmd() { return ymd(new Date()); }

export function parseYmd(s) {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(s, n) {
  const d = parseYmd(s);
  d.setDate(d.getDate() + n);
  return ymd(d);
}

export function daysInMonth(y, m /* 1-12 */) {
  return new Date(y, m, 0).getDate();
}

/**
 * The ledger period labelled (year, month) when the month starts on `startDay`.
 * startDay 1 -> calendar month. startDay 25 -> 25th of the previous month .. 24th of this month.
 * Returns { start: 'YYYY-MM-DD', end: 'YYYY-MM-DD' } (end inclusive).
 */
export function periodRange(year, month, startDay = 1) {
  if (startDay <= 1) {
    return { start: `${year}-${pad2(month)}-01`, end: `${year}-${pad2(month)}-${pad2(daysInMonth(year, month))}` };
  }
  let py = year, pm = month - 1;
  if (pm === 0) { pm = 12; py -= 1; }
  const sd = Math.min(startDay, daysInMonth(py, pm));
  const start = `${py}-${pad2(pm)}-${pad2(sd)}`;
  const nextStart = `${year}-${pad2(month)}-${pad2(Math.min(startDay, daysInMonth(year, month)))}`;
  return { start, end: addDays(nextStart, -1) };
}

/** Which ledger period (year, month) contains date s. */
export function periodOf(s, startDay = 1) {
  const [y, m, d] = s.split('-').map(Number);
  if (startDay <= 1 || d < Math.min(startDay, daysInMonth(y, m))) return { year: y, month: m };
  return m === 12 ? { year: y + 1, month: 1 } : { year: y, month: m + 1 };
}

export function shiftMonth(year, month, delta) {
  const idx = year * 12 + (month - 1) + delta;
  return { year: Math.floor(idx / 12), month: (idx % 12) + 1 };
}

const WD = ['일', '월', '화', '수', '목', '금', '토'];
export function weekday(s) { return WD[parseYmd(s).getDay()]; }

export function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function sum(arr, f = (x) => x) {
  let t = 0;
  for (const x of arr) t += f(x);
  return t;
}
