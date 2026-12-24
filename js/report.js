// 월간 리포트: one calendar month at a glance — spending, income, net worth and investment results.
// Pure functions, no DOM.
import { inRange, totals, categoryBreakdown } from './calc.js';
import { netSeries } from './networth.js';
import { countedIds } from './invest.js';

const pad = (n) => String(n).padStart(2, '0');
const lastDay = (y, m) => new Date(y, m, 0).getDate();
export const monthEnd = (ym) => { const [y, m] = ym.split('-').map(Number); return `${ym}-${pad(lastDay(y, m))}`; };
export function shiftYm(ym, d) {
  const [y, m] = ym.split('-').map(Number);
  const i = y * 12 + (m - 1) + d;
  return `${Math.floor(i / 12)}-${pad((i % 12) + 1)}`;
}
/** The month a report is ready for on `today`: always the month before. */
export const reportMonth = (today) => shiftYm(today.slice(0, 7), -1);

/** The value recorded on the last day on or before `date` in a { day: { id: v } } record, for the given ids. */
function at(hist, date, ids) {
  let best = null;
  for (const k of Object.keys(hist || {})) if (k <= date && (!best || k > best)) best = k;
  if (!best) return null;
  return { day: best, value: Object.entries(hist[best]).reduce((s, [id, v]) => s + (!ids || ids.has(id) ? Number(v) || 0 : 0), 0) };
}

/**
 * Investment change over a month (one's own accounts only): value and 평가손익 at the start and the end.
 * Before the first record nothing is known, so the start is then the first recorded day inside the month.
 * Returns null when nothing was recorded by the month's end.
 */
export function investMonth(invest, ym) {
  if (!invest) return null;
  const ids = countedIds(invest, false);
  const startDay = `${shiftYm(ym, -1)}-${pad(lastDay(...shiftYm(ym, -1).split('-').map(Number)))}`;
  const end = at(invest.history, monthEnd(ym), ids);
  if (!end) return null;
  let start = at(invest.history, startDay, ids);
  let partial = false;
  if (!start) {
    const first = Object.keys(invest.history || {}).filter((k) => k >= `${ym}-01` && k <= monthEnd(ym)).sort()[0];
    if (!first) return null;
    start = at(invest.history, first, ids);
    partial = true;
  }
  const plEnd = at(invest.plHist, end.day, ids);
  const plStart = at(invest.plHist, start.day, ids);
  return {
    from: start.day, to: end.day, partial,
    start: start.value, end: end.value, change: end.value - start.value,
    pl: plEnd && plStart && plStart.day >= start.day ? { start: plStart.value, end: plEnd.value, change: plEnd.value - plStart.value } : null,
  };
}

/**
 * Everything the report shows for month `ym` ('YYYY-MM').
 * cats: the biggest spending categories with last month's amount beside them.
 */
export function monthReport({ tx, assets, invest, ym, today }) {
  const range = (k) => inRange(tx, `${k}-01`, monthEnd(k));
  const cur = range(ym), prev = range(shiftYm(ym, -1));
  const t = totals(cur), tp = totals(prev);
  const before3 = [1, 2, 3].map((i) => totals(range(shiftYm(ym, -i))).expense);
  const known = before3.filter((v, i) => v > 0 || range(shiftYm(ym, -(i + 1))).length);
  const avg3 = known.length ? Math.round(known.reduce((s, v) => s + v, 0) / known.length) : null;
  const prevByCat = new Map(categoryBreakdown(prev, 'expense').rows.map((r) => [r.categoryId, r.amount]));
  const cats = categoryBreakdown(cur, 'expense').rows.map((r) => ({ ...r, prev: prevByCat.get(r.categoryId) || 0 }));
  // Net worth at the end of this month and the month before (the same series as the 순자산 추이 card).
  const n = Math.max(2, monthsBetween(ym, today.slice(0, 7)) + 2);
  const series = netSeries(tx, assets, today, n, invest, false);
  const endP = series.find((p) => p.key === ym), startP = series.find((p) => p.key === shiftYm(ym, -1));
  return {
    ym,
    income: t.income, expense: t.expense, saved: t.income - t.expense,
    prevExpense: tp.expense, prevIncome: tp.income, avg3,
    count: cur.filter((e) => e.type === 'expense').length,
    cats,
    net: endP && startP ? { start: startP.net, end: endP.net, change: endP.net - startP.net, investIn: endP.invest > 0 && !(startP.invest > 0) } : null,
    invest: investMonth(invest, ym),
  };
}

function monthsBetween(a, b) {
  const [ay, am] = a.split('-').map(Number), [by, bm] = b.split('-').map(Number);
  return (by - ay) * 12 + (bm - am);
}
