// 트렌드: monthly spending by group over 12 months, with the change on the same month a year before.
// Pure functions, no DOM.
import { periodOf, shiftMonth } from './util.js';

const ymKey = (y, m) => `${y}-${String(m).padStart(2, '0')}`;

/**
 * Spending per month and key over the 12 months ending at (year, month), and the 12 before them.
 * keyOf(entry) -> a group id. Returns { months: ['YYYY-MM' x12], series: Map key -> { vals, prev, yoy } , total: same }.
 * yoy[i] is null where the month a year before has nothing or is before the first record (`first`, 'YYYY-MM').
 */
export function trendSeries(tx, { year, month, startDay = 1, keyOf, first = null }) {
  const months = [];
  for (let i = 11; i >= 0; i--) { const q = shiftMonth(year, month, -i); months.push(ymKey(q.year, q.month)); }
  const prevMonths = months.map((k) => ymKey(Number(k.slice(0, 4)) - 1, Number(k.slice(5))));
  const at = new Map(months.map((k, i) => [k, i]));
  const atPrev = new Map(prevMonths.map((k, i) => [k, i]));
  const series = new Map();
  const blank = () => ({ vals: Array(12).fill(0), prev: Array(12).fill(0) });
  const total = blank();
  for (const e of tx) {
    if (e.type !== 'expense') continue;
    const p = periodOf(e.date, startDay);
    const k = ymKey(p.year, p.month);
    const i = at.get(k), j = atPrev.get(k);
    if (i == null && j == null) continue;
    const g = keyOf(e);
    if (!series.has(g)) series.set(g, blank());
    const s = series.get(g);
    if (i != null) { s.vals[i] += e.amount; total.vals[i] += e.amount; }
    if (j != null) { s.prev[j] += e.amount; total.prev[j] += e.amount; }
  }
  const yoyOf = (s) => s.vals.map((v, i) => (s.prev[i] > 0 && (!first || prevMonths[i] >= first) ? (v - s.prev[i]) / s.prev[i] : null));
  for (const s of series.values()) s.yoy = yoyOf(s);
  total.yoy = yoyOf(total);
  return { months, series, total };
}
