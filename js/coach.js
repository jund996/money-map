// 예산 코치: pace, month-end forecast and suggested budgets from past spending. Pure functions, no DOM.
import { periodOf, periodRange, shiftMonth, parseYmd, addDays } from './util.js';

export const LEVELS = [
  { k: 'hard', label: '바짝 절약', cut: 0.2, desc: '변동 지출을 평소보다 20% 줄여요' },
  { k: 'firm', label: '조금 절약', cut: 0.1, desc: '변동 지출을 평소보다 10% 줄여요' },
  { k: 'normal', label: '평소대로', cut: 0, desc: '평소 쓰던 만큼으로 잡아요' },
  { k: 'easy', label: '넉넉하게', cut: -0.1, desc: '평소보다 10% 넉넉하게 잡아요' },
];
export const levelOf = (k) => LEVELS.find((l) => l.k === k) || LEVELS[2];

const ymKey = (y, m) => `${y}-${String(m).padStart(2, '0')}`;
const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  if (!s.length) return 0;
  const h = s.length >> 1;
  return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2;
};
const days = (a, b) => Math.round((parseYmd(b) - parseYmd(a)) / 86400000) + 1;

/** Expense per ledger month: Map 'YYYY-MM' -> { total, cats: Map(categoryId -> amount) }. */
export function monthlyExpense(tx, startDay = 1) {
  const out = new Map();
  for (const e of tx) {
    if (e.type !== 'expense') continue;
    const p = periodOf(e.date, startDay);
    const k = ymKey(p.year, p.month);
    let b = out.get(k);
    if (!b) out.set(k, (b = { total: 0, cats: new Map() }));
    const c = e.categoryId || 'none';
    b.total += e.amount;
    b.cats.set(c, (b.cats.get(c) || 0) + e.amount);
  }
  return out;
}

/** The n ledger months before (year, month), oldest first, as 'YYYY-MM' keys. */
export function monthsBefore(year, month, n) {
  const out = [];
  for (let i = n; i >= 1; i--) { const p = shiftMonth(year, month, -i); out.push(ymKey(p.year, p.month)); }
  return out;
}

const catAmt = (mx, k, c) => mx.get(k)?.cats.get(c) || 0;
const totAmt = (mx, k) => mx.get(k)?.total || 0;

/**
 * Typical spending before (year, month): median of the last 12 months per category and in total,
 * which categories look fixed (paid nearly every month at about the same amount),
 * and how this calendar month compared with its own surroundings a year ago.
 */
export function history(mx, year, month) {
  // Usual amounts come from the last 12 months; fixed costs are judged on the last 6, so recent changes count.
  const last12 = monthsBefore(year, month, 12).filter((k) => mx.has(k));
  const last6 = monthsBefore(year, month, 6).filter((k) => mx.has(k));
  const cats = new Set();
  for (const k of last12) for (const c of mx.get(k).cats.keys()) cats.add(c);
  const usual = new Map();
  const autoFixed = new Set();
  for (const c of cats) {
    usual.set(c, median(last12.map((k) => catAmt(mx, k, c))));
    const vals = last6.map((k) => catAmt(mx, k, c));
    const med = median(vals);
    const paid = vals.filter((v) => v > 0);
    if (last6.length >= 4 && paid.length >= last6.length - 1 && med > 0
      && (Math.max(...paid) - Math.min(...paid)) / med <= 0.3) autoFixed.add(c);
  }
  // Seasonality: the same month last year against the 6 months before it.
  const ly = ymKey(year - 1, month);
  const lyBefore = monthsBefore(year - 1, month, 6).filter((k) => mx.has(k));
  const season = (get) => {
    if (!mx.has(ly) || lyBefore.length < 4) return 1;
    const base = median(lyBefore.map(get));
    const v = get(ly);
    if (base <= 0 || v <= 0) return 1;
    const raw = Math.min(1.5, Math.max(0.8, v / base));
    return 1 + (raw - 1) * 0.5; // only lean halfway toward last year
  };
  const seasonCat = new Map([...cats].map((c) => [c, season((k) => catAmt(mx, k, c))]));
  const seasonTotal = season((k) => totAmt(mx, k));
  return { months: last12, usual, usualTotal: median(last12.map((k) => totAmt(mx, k))), autoFixed, seasonCat, seasonTotal };
}

const roundBudget = (v) => (v >= 100000 ? Math.round(v / 10000) * 10000 : Math.round(v / 1000) * 1000);

/** Suggested budgets for a level. Big categories get their own line; the rest share one line. */
export function suggest(h, level, fixed) {
  const cut = levelOf(level).cut;
  const ranked = [...h.usual].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  const sumAll = ranked.reduce((s, [, v]) => s + v, 0);
  const rows = [];
  let covered = 0;
  for (const [c, v] of ranked) {
    const isFixed = fixed.has(c);
    if (!isFixed && (rows.length >= 12 || covered >= sumAll * 0.9 || v < 30000)) continue;
    covered += v;
    const s = h.seasonCat.get(c) || 1;
    const base = v * s;
    rows.push({ categoryId: c, usual: v, season: s, fixed: isFixed, amount: roundBudget(isFixed ? base : base * (1 - cut)) });
  }
  const rowsUsual = rows.reduce((s, r) => s + r.usual, 0);
  const restUsual = Math.max(0, h.usualTotal - rowsUsual);
  const rest = roundBudget(restUsual * h.seasonTotal * (1 - cut));
  const total = roundBudget(rows.reduce((s, r) => s + r.amount, 0) + rest);
  return { rows, restUsual, rest, total };
}

/**
 * Where this month stands against its budgets.
 * Fixed categories are expected to reach their budget anyway; flexible spending is projected
 * from this month's pace, leaning on the usual pace early in the month.
 */
export function pace({ mx, h, year, month, startDay, today, budgets, fixed, tx }) {
  const r = periodRange(year, month, startDay);
  const k = ymKey(year, month);
  const totalDays = days(r.start, r.end);
  const current = today >= r.start && today <= r.end;
  const past = today > r.end;
  const elapsed = current ? days(r.start, today) : past ? totalDays : 0;
  const left = totalDays - elapsed; // days after today
  const w = elapsed / totalDays;
  const spentCat = (c) => catAmt(mx, k, c);
  const spentTotal = totAmt(mx, k);

  const project = (spent, usual, isFixed, limit) => {
    if (!current) return spent;
    if (isFixed) return Math.max(spent, limit ?? usual);
    const rate = w * (spent / Math.max(1, elapsed)) + (1 - w) * (usual / totalDays);
    return spent + rate * left;
  };
  const status = (spent, forecast, limit) => {
    if (!limit) return null;
    if (spent > limit) return 'over';
    if (!current) return past ? 'ok' : null;
    const q = forecast / limit;
    return q <= 0.9 ? 'calm' : q <= 1 ? 'track' : q <= 1.1 ? 'warn' : 'risk';
  };

  const totalB = budgets.find((b) => !b.categoryId)?.amount || 0;
  const catRows = budgets.filter((b) => b.categoryId).map((b) => {
    const c = b.categoryId;
    const isFixed = fixed.has(c);
    const spent = spentCat(c);
    const forecast = project(spent, h.usual.get(c) || 0, isFixed, b.amount);
    const expected = isFixed ? null : b.amount * w;
    return { categoryId: c, limit: b.amount, spent, forecast, fixed: isFixed, expected, status: status(spent, forecast, b.amount),
      usedPct: b.amount ? spent / b.amount : 0 };
  });

  // Total: fixed categories at their budget, everything else by pace.
  let fixedSpent = 0, fixedLimit = 0, fixedUsual = 0;
  for (const c of fixed) {
    const s = spentCat(c);
    const lim = budgets.find((b) => b.categoryId === c)?.amount ?? (h.usual.get(c) || 0);
    fixedSpent += s; fixedLimit += Math.max(lim, s); fixedUsual += h.usual.get(c) || 0;
  }
  const flexSpent = spentTotal - fixedSpent;
  const flexUsual = Math.max(0, h.usualTotal - fixedUsual);
  const forecast = current ? fixedLimit + project(flexSpent, flexUsual, false) : spentTotal;
  const fixedToCome = Math.max(0, fixedLimit - fixedSpent);
  const todaySpent = current ? tx.filter((e) => e.type === 'expense' && e.date === today && !fixed.has(e.categoryId || 'none')).reduce((s, e) => s + e.amount, 0) : 0;
  const flexRoom = totalB - spentTotal - fixedToCome + todaySpent; // what flexible spending may still use, today included
  const todayLimit = current ? Math.max(0, flexRoom / (left + 1)) : 0;
  const expected = totalB ? Math.min(totalB, fixedSpent + Math.max(0, totalB - fixedLimit) * w) : 0;

  // Last month at the same point, and days with no flexible spending.
  const prev = shiftMonth(year, month, -1);
  const pr = periodRange(prev.year, prev.month, startDay);
  const prevCut = addDays(pr.start, Math.max(0, elapsed - 1));
  let prevSame = 0;
  const spendDays = new Set();
  for (const e of tx) {
    if (e.type !== 'expense') continue;
    if (e.date >= pr.start && e.date <= prevCut) prevSame += e.amount;
    if (e.date >= r.start && e.date <= today && !fixed.has(e.categoryId || 'none')) spendDays.add(e.date);
  }
  const noSpend = current || past ? Math.max(0, elapsed - spendDays.size) : 0;

  return {
    range: r, current, past, elapsed, totalDays, left, w,
    total: totalB ? { limit: totalB, spent: spentTotal, forecast, expected, status: status(spentTotal, forecast, totalB), todayLimit, todaySpent } : null,
    cats: catRows, prevSame: elapsed ? prevSame : null, noSpend,
  };
}

/** Months in a row, ending last month, that stayed within the budget planned for them. */
export function streak(mx, plans, year, month) {
  let n = 0;
  for (let i = 1; i <= 36; i++) {
    const p = shiftMonth(year, month, -i);
    const k = ymKey(p.year, p.month);
    const plan = plans?.[k];
    if (!plan) break;
    if (totAmt(mx, k) <= plan.total) n++; else break;
  }
  return n;
}

export { ymKey };
