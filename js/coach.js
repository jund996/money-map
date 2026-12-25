// 예산 코치: pace, month-end forecast and suggested budgets from past spending. Pure functions, no DOM.
import { periodOf, periodRange, shiftMonth, parseYmd, addDays } from './util.js';
import { STEADY_WORDS, normText, samePayment } from './real.js';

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
 * Expected spending for (year, month), built from three things:
 * 1. the recent level: the average month over the last 12 months, with one-off spikes capped
 *    at 3x the median month, so a single big purchase doesn't lift everything;
 * 2. the season: how this calendar month compared with its own year, a year ago and two years ago
 *    (last year counts twice as much), so a December is read against past Decembers. The ratio is
 *    kept between 0.5x and 2x, and a one-off in that month counts as at most 3x a usual month;
 * 3. trust: the season is applied at 80% with two years of history and 60% with one, leaning the rest
 *    on the recent level.
 * Fixed costs (paid nearly every month at about the same amount in the last 6 months) use their
 * recent median instead, since contracts change.
 */
export function history(mx, year, month, until = null) {
  // until: months at or after this key (the month in progress) are left out, so a budget for next month isn't built from a half month.
  const ok = (k) => mx.has(k) && (!until || k < until);
  const last12 = monthsBefore(year, month, 12).filter(ok);
  const last6 = monthsBefore(year, month, 6).filter(ok);
  // Each past year: the same month and the 12 months that end with it.
  const years = [1, 2].map((d) => {
    const k = ymKey(year - d, month);
    const win = [...monthsBefore(year - d, month, 11), k].filter(ok);
    return ok(k) && win.length >= 6 ? { k, win, weight: d === 1 ? 2 : 1 } : null;
  }).filter(Boolean);
  const trust = years.length >= 2 ? 0.8 : years.length ? 0.6 : 0;

  const levelOver = (keys, get) => {
    if (!keys.length) return 0;
    const vals = keys.map(get);
    const med = median(vals);
    const capped = med > 0 ? vals.map((v) => Math.min(v, med * 3)) : vals;
    return capped.reduce((a, b) => a + b, 0) / keys.length;
  };
  const estimate = (get) => {
    const level = levelOver(last12, get);
    let num = 0, den = 0;
    for (const y of years) {
      const wv = y.win.map(get);
      const base = levelOver(y.win, get);
      if (base <= 0) continue;
      const wm = median(wv);
      const v = wm > 0 ? Math.min(get(y.k), wm * 3) : get(y.k); // a one-off in that month counts as at most 3x
      num += Math.min(2, Math.max(0.5, v / base)) * y.weight; den += y.weight;
    }
    const season = den ? num / den : 1;
    const value = den ? level * (1 - trust) + level * season * trust : level;
    return { level, season, value, years: years.map((y) => get(y.k)) };
  };

  const cats = new Set();
  for (const k of [...last12, ...years.map((y) => y.k)]) for (const c of mx.get(k).cats.keys()) cats.add(c);
  const usual = new Map(), recent = new Map(), detail = new Map();
  const autoFixed = new Set();
  for (const c of cats) {
    const get = (k) => catAmt(mx, k, c);
    const e = estimate(get);
    usual.set(c, e.value);
    detail.set(c, e);
    const r = last6.map(get);
    const med = median(r);
    recent.set(c, med);
    const paid = r.filter((v) => v > 0);
    if (last6.length >= 4 && paid.length >= last6.length - 1 && med > 0
      && (Math.max(...paid) - Math.min(...paid)) / med <= 0.3) autoFixed.add(c);
  }
  // The month as a whole is the sum of its categories, so one category's spike can't swing everything.
  let value = 0, level = 0;
  for (const e of detail.values()) { value += e.value; level += e.level; }
  return { months: last12, years: years.map((y) => y.k), usual, recent, detail, autoFixed,
    usualTotal: value, totalDetail: { value, level, season: level > 0 ? value / level : 1 } };
}

/** The amount a category is planned from: its recent amount if fixed, otherwise its usual one. */
export const baseOf = (h, c, fixed) => (fixed.has(c) ? h.recent.get(c) || 0 : h.usual.get(c) || 0);

export const roundBudget = (v) => (v >= 100000 ? Math.round(v / 10000) * 10000 : Math.round(v / 1000) * 1000);

/** Suggested budgets for a level. Big categories get their own line; the rest share one line. */
export function suggest(h, level, fixed, extra = new Map()) {
  const cut = levelOf(level).cut;
  // extra: a regular payment that started lately (an installment): the category's month is at least that much,
  // and that part is not cut.
  // When the payment is bigger than the category's usual month, it is new and comes on top of the usual;
  // otherwise the usual month already has it.
  const add = (c) => { const e = extra.get(c) || 0; return !fixed.has(c) && e > baseOf(h, c, fixed) ? e : 0; };
  const base = (c) => baseOf(h, c, fixed) + add(c);
  const ranked = [...new Set([...h.usual.keys(), ...extra.keys()])].map((c) => [c, base(c)]).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  const sumAll = ranked.reduce((s, [, v]) => s + v, 0);
  // The whole month: the usual total, with fixed costs swapped for their recent amounts.
  let monthBase = h.usualTotal;
  for (const c of fixed) monthBase += (h.recent.get(c) || 0) - (h.usual.get(c) || 0);
  for (const c of extra.keys()) monthBase += add(c);
  monthBase = Math.max(0, monthBase);
  const rows = [];
  let covered = 0;
  for (const [c, v] of ranked) {
    const isFixed = fixed.has(c);
    const steady = isFixed ? 0 : Math.min(v, extra.get(c) || 0);
    if (!isFixed && !steady && (rows.length >= 12 || covered >= sumAll * 0.9 || v < 30000)) continue;
    covered += v;
    rows.push({ categoryId: c, usual: v, fixed: isFixed, steady, detail: h.detail.get(c),
      amount: roundBudget(isFixed ? v : steady + (v - steady) * (1 - cut)) });
  }
  const restUsual = Math.max(0, monthBase - rows.reduce((s, r) => s + r.usual, 0));
  const rest = roundBudget(restUsual * (1 - cut));
  const total = roundBudget(rows.reduce((s, r) => s + r.amount, 0) + rest);
  return { rows, restUsual, rest, total, monthBase };
}

/**
 * Where this month stands against its budgets.
 * Fixed categories are expected to reach their budget anyway; flexible spending is projected
 * from this month's pace, leaning on the usual pace early in the month.
 */
/**
 * Regular payments (an installment, a loan, rent: STEADY_WORDS in the content or memo, 50,000 or more)
 * that went out last month but not yet this month, in a category not already counted as fixed.
 * Only for the month in progress. Returns [{ categoryId, content, amount, day }].
 * `all`: every entry, for telling what already went out this month (the screen's own list may leave out
 * a big payment, or the payment may be a transfer); defaults to `tx`.
 * A payment this month counts as the same one when samePayment says so (another description from a
 * notification, another category, a fixed category); each one stands for one payment at most.
 */
export function steadyDue({ tx, all = tx, year, month, startDay, today, fixed = new Set(), catName = () => '' }) {
  const r = periodRange(year, month, startDay);
  if (today < r.start || today > r.end) return [];
  const prev = shiftMonth(year, month, -1);
  const pr = periodRange(prev.year, prev.month, startDay);
  const now = all.filter((e) => (e.type === 'expense' || e.type === 'transfer') && e.date >= r.start && e.date <= r.end);
  const last = tx.filter((e) => e.type === 'expense' && e.date >= pr.start && e.date <= pr.end && e.amount >= 50000
    && !fixed.has(e.categoryId || 'none') && STEADY_WORDS.test(`${e.content || ''} ${e.memo || ''}`));
  const used = new Set();
  const take = (e, test) => {
    const n = now.find((x) => !used.has(x.id) && test(x));
    if (n) used.add(n.id);
    return !!n;
  };
  const out = [];
  // Closest matches first: the same description, then by amount and category.
  const exact = (e) => (x) => normText(e.content).length >= 2 && normText(x.content) === normText(e.content);
  const pending = last.filter((e) => !take(e, exact(e)));
  for (const e of pending) {
    if (take(e, (x) => samePayment(e, x, { fixed, catName }))) continue;
    out.push({ categoryId: e.categoryId || 'none', content: e.content || '', amount: e.amount, day: Number(e.date.slice(8, 10)) });
  }
  return out;
}

/** Regular payments (STEADY_WORDS, 50,000 or more) in the month before (year, month), by category: Map c -> amount. */
export function steadyLast({ tx, year, month, startDay }) {
  const prev = shiftMonth(year, month, -1);
  const pr = periodRange(prev.year, prev.month, startDay);
  const out = new Map();
  for (const e of tx) {
    if (e.type !== 'expense' || e.date < pr.start || e.date > pr.end || e.amount < 50000) continue;
    if (!STEADY_WORDS.test(`${e.content || ''} ${e.memo || ''}`)) continue;
    const c = e.categoryId || 'none';
    out.set(c, (out.get(c) || 0) + e.amount);
  }
  return out;
}

export function pace({ mx, h, year, month, startDay, today, budgets, fixed, tx, due = [] }) {
  // A fixed category already counts at its budget (or its recent month), so a payment still to come in it is in there.
  due = due.filter((d) => !fixed.has(d.categoryId || 'none'));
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

  // The part of a category's usual month that a payment still to come stands for (so it is not counted twice).
  const dueUsual = (list) => {
    const byCat = new Map();
    for (const d of list) byCat.set(d.categoryId, (byCat.get(d.categoryId) || 0) + d.amount);
    let t = 0;
    for (const [c, v] of byCat) if (!fixed.has(c)) t += Math.min(v, h.usual.get(c) || 0);
    return t;
  };
  const totalB = budgets.find((b) => !b.categoryId)?.amount || 0;
  const catRows = budgets.filter((b) => b.categoryId).map((b) => {
    const c = b.categoryId;
    const isFixed = fixed.has(c);
    const spent = spentCat(c);
    const dueC = current ? due.filter((d) => d.categoryId === c).reduce((t, d) => t + d.amount, 0) : 0;
    // A regular payment still to come: count it in full, and take its share out of the usual pace.
    const forecast = isFixed ? project(spent, h.usual.get(c) || 0, true, b.amount)
      : project(spent, Math.max(0, (h.usual.get(c) || 0) - dueC), false) + dueC;
    const expected = isFixed ? null : b.amount * w;
    return { categoryId: c, limit: b.amount, spent, forecast, fixed: isFixed, expected, status: status(spent, forecast, b.amount),
      usedPct: b.amount ? spent / b.amount : 0 };
  });

  // 그 밖의 분류: everything no category budget covers, against what the total leaves over.
  let rest = null;
  if (totalB) {
    const has = new Set(catRows.map((x) => x.categoryId));
    const limit = Math.max(0, totalB - catRows.reduce((t, x) => t + x.limit, 0));
    const spent = Math.max(0, spentTotal - catRows.reduce((t, x) => t + x.spent, 0));
    let fxSpent = 0, fxForecast = 0, fxUsual = 0;
    for (const c of fixed) {
      if (has.has(c)) continue;
      const sc = spentCat(c);
      fxSpent += sc; fxForecast += Math.max(sc, h.recent.get(c) || 0); fxUsual += h.usual.get(c) || 0;
    }
    const usual = Math.max(0, h.usualTotal - catRows.reduce((t, x) => t + (h.usual.get(x.categoryId) || 0), 0) - fxUsual);
    const dueRest = due.filter((d) => !has.has(d.categoryId)).reduce((t, d) => t + d.amount, 0);
    const dueRestUsual = dueUsual(due.filter((d) => !has.has(d.categoryId)));
    const fc = current ? fxForecast + project(spent - fxSpent, Math.max(0, usual - dueRestUsual), false) + dueRest : spent;
    if (limit || spent) rest = { categoryId: null, rest: true, limit, spent, forecast: fc, fixed: false, expected: limit ? limit * w : null,
      status: status(spent, fc, limit), usedPct: limit ? spent / limit : 0 };
  }

  // Total: fixed categories at their budget, everything else by pace.
  let fixedSpent = 0, fixedLimit = 0, fixedUsual = 0;
  for (const c of fixed) {
    const s = spentCat(c);
    const lim = budgets.find((b) => b.categoryId === c)?.amount ?? (h.recent.get(c) || 0);
    fixedSpent += s; fixedLimit += Math.max(lim, s); fixedUsual += h.usual.get(c) || 0;
  }
  const flexSpent = spentTotal - fixedSpent;
  const flexUsual = Math.max(0, h.usualTotal - fixedUsual);
  const dueSum = current ? due.reduce((t, d) => t + d.amount, 0) : 0;
  const forecast = current ? fixedLimit + project(flexSpent, Math.max(0, flexUsual - dueUsual(due)), false) + dueSum : spentTotal;
  const fixedToCome = Math.max(0, fixedLimit - fixedSpent) + dueSum;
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
    total: totalB ? { limit: totalB, spent: spentTotal, forecast, expected, status: status(spentTotal, forecast, totalB), todayLimit, todaySpent, due: current ? due : [] } : null,
    cats: catRows, rest, prevSame: elapsed ? prevSame : null, noSpend,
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

/**
 * 점검: what is off this month and where cutting back would help most.
 * Every category is read against its usual month (fixed costs against their recent amount) and, where it has one,
 * its budget. p is the month's pace() result.
 */
export function checkup({ mx, h, p, year, month, tx, fixed, startDay, today }) {
  const k = ymKey(year, month);
  const r = p.range;
  const end = p.current ? today : r.end;
  const isExp = (e) => e.type === 'expense';
  const monthTx = p.current || p.past ? tx.filter((e) => isExp(e) && e.date >= r.start && e.date <= end) : [];
  const catOf = (e) => e.categoryId || 'none';
  const budgetOf = new Map(p.cats.map((c) => [c.categoryId, c]));
  const project = (spent, usual) => {
    if (!p.current) return spent;
    const rate = p.w * (spent / Math.max(1, p.elapsed)) + (1 - p.w) * (usual / p.totalDays);
    return spent + rate * p.left;
  };

  // How often each category is used: this month (projected to a full month) against the usual month.
  const months = new Set(h.months);
  const countPast = new Map(), countNow = new Map();
  for (const e of tx) {
    if (!isExp(e)) continue;
    const c = catOf(e);
    if (e.date >= r.start && e.date <= end) countNow.set(c, (countNow.get(c) || 0) + 1);
    else {
      const q = periodOf(e.date, startDay);
      if (months.has(ymKey(q.year, q.month))) countPast.set(c, (countPast.get(c) || 0) + 1);
    }
  }

  const cats = new Set([...h.usual.keys(), ...(mx.get(k)?.cats.keys() || [])]);
  const rows = [];
  for (const c of cats) {
    const isFixed = fixed.has(c);
    const usual = isFixed ? h.recent.get(c) || 0 : h.usual.get(c) || 0;
    const spent = catAmt(mx, k, c);
    const forecast = isFixed ? (p.current ? Math.max(spent, usual) : spent) : project(spent, usual);
    const b = budgetOf.get(c);
    const target = b ? b.limit : usual;
    const n = countNow.get(c) || 0;
    const avgCount = h.months.length ? (countPast.get(c) || 0) / h.months.length : 0;
    const countForecast = p.current ? (n / Math.max(1, p.elapsed)) * p.totalDays : n;
    rows.push({ categoryId: c, fixed: isFixed, usual, spent, forecast, limit: b?.limit ?? null, status: b?.status ?? null,
      target, excess: forecast - target, count: n, avgCount, countForecast });
  }

  // One purchase bigger than that category's whole usual month.
  const bigOnes = monthTx.filter((e) => !fixed.has(catOf(e)) && e.amount >= 200000 && e.amount >= (h.usual.get(catOf(e)) || 0))
    .sort((a, b) => b.amount - a.amount).slice(0, 3);

  const flex = rows.filter((x) => !x.fixed);
  const problems = [];
  for (const x of flex) {
    const big = bigOnes.filter((e) => catOf(e) === x.categoryId);
    if (x.limit != null && (x.status === 'over' || x.status === 'risk' || x.status === 'warn')) {
      problems.push({ kind: x.status === 'over' ? 'over' : 'pace', row: x, amount: x.status === 'over' ? x.spent - x.limit : x.forecast - x.limit, big });
    } else if (x.limit == null && x.excess >= Math.max(50000, x.usual * 0.3) && x.spent > 0) {
      problems.push({ kind: x.usual < 10000 ? 'new' : 'above', row: x, amount: x.excess, big });
    }
  }
  problems.sort((a, b) => b.amount - a.amount);
  const often = flex.filter((x) => x.avgCount >= 3 && x.countForecast >= x.avgCount * 1.3 && x.count >= 3)
    .sort((a, b) => b.countForecast / b.avgCount - a.countForecast / a.avgCount).slice(0, 3);

  // Where cutting back helps: first what is above its usual or budget, then the biggest everyday categories.
  const cuts = [];
  for (const pr of problems) {
    const x = pr.row;
    const canSave = p.current ? Math.min(x.excess, x.forecast - x.spent) : x.excess;
    if (canSave <= 0 && p.current) continue;
    cuts.push({ kind: 'back', row: x, save: Math.max(0, canSave), daily: p.current ? Math.max(0, x.target - x.spent) / (p.left + 1) : null });
  }
  const listed = new Set(cuts.map((c) => c.row.categoryId));
  for (const x of [...flex].sort((a, b) => b.usual - a.usual)) {
    if (cuts.length >= 5) break;
    if (listed.has(x.categoryId) || x.usual < 100000) continue;
    cuts.push({ kind: 'habit', row: x, save: x.usual * 0.1 });
  }

  const small = monthTx.filter((e) => !fixed.has(catOf(e)) && e.amount < 10000);
  const places = new Map();
  for (const e of monthTx) {
    if (fixed.has(catOf(e))) continue;
    const name = (e.content || '').trim();
    if (!name) continue;
    const v = places.get(name) || { name, categoryId: catOf(e), sum: 0, n: 0 };
    v.sum += e.amount; v.n++;
    places.set(name, v);
  }
  const fixedRows = rows.filter((x) => x.fixed && x.usual > 0).sort((a, b) => b.usual - a.usual);
  const fixedTotal = fixedRows.reduce((t, x) => t + x.usual, 0);
  const good = flex.filter((x) => x.usual >= 50000 && (p.current || p.past) && x.forecast <= x.usual * 0.85)
    .sort((a, b) => (b.usual - b.forecast) - (a.usual - a.forecast)).slice(0, 3);

  const forecastTotal = p.total ? p.total.forecast : rows.reduce((t, x) => t + x.forecast, 0);
  const usualTotal = rows.reduce((t, x) => t + x.usual, 0);
  return {
    forecastTotal, usualTotal, problems, often, cuts: cuts.slice(0, 5), bigOnes,
    small: { n: small.length, sum: small.reduce((t, e) => t + e.amount, 0) },
    places: [...places.values()].sort((a, b) => b.sum - a.sum).slice(0, 5),
    fixed: { rows: fixedRows.slice(0, 6), total: fixedTotal, share: usualTotal ? fixedTotal / usualTotal : 0 },
    good,
  };
}

const REFUND_WORDS = /환불|취소|반환|환급|캐시백|돌려/;
const NOT_REFUND = /연말정산/; // a tax refund isn't money back from a purchase

/**
 * 전체 지출 진단: the last 12 finished months as a whole, not category by category.
 * nowYear/nowMonth: the month in progress, which is left out. nameOf(categoryId) gives a category's name.
 * Returns null when there are fewer than 6 months of records.
 */
export function overview({ mx, tx, startDay = 1, nowYear, nowMonth, fixed = new Set(), nameOf = (c) => c }) {
  const keys = monthsBefore(nowYear, nowMonth, 12);
  const prevKeys = monthsBefore(nowYear, nowMonth, 24).slice(0, 12);
  const have = keys.filter((k) => mx.has(k));
  if (have.length < 6) return null;
  const inWin = new Set(keys);
  const keyOf = (d) => { const p = periodOf(d, startDay); return ymKey(p.year, p.month); };
  const totals = keys.map((k) => totAmt(mx, k));
  const total = totals.reduce((t, v) => t + v, 0);
  const avg = total / keys.length;
  const med = median(totals);
  const exp = tx.filter((e) => e.type === 'expense' && inWin.has(keyOf(e.date)));
  const inc = tx.filter((e) => e.type === 'income');

  // Big one-off entries (1M+, outside fixed costs).
  const big = exp.filter((e) => e.amount >= 1000000 && !fixed.has(e.categoryId || 'none'));
  const bigSum = big.reduce((t, e) => t + e.amount, 0);
  const bigCats = new Map();
  for (const e of big) { const c = e.categoryId || 'none'; bigCats.set(c, (bigCats.get(c) || 0) + e.amount); }

  // Money that came back: an expense followed within 120 days by income of exactly the same amount,
  // and income that reads as a refund (환불, 환급, 취소 and the like).
  const used = new Set();
  const pairs = [];
  for (const e of [...exp].sort((a, b) => b.amount - a.amount)) {
    if (e.amount < 100000) break;
    const back = inc.find((i) => !used.has(i) && i.amount === e.amount && i.date >= e.date && days(e.date, i.date) <= 120);
    if (back) { used.add(back); pairs.push({ expense: e, income: back }); }
  }
  const lo = keys[0], hi = keys[keys.length - 1];
  const refunds = inc.filter((i) => !used.has(i) && (() => { const k = keyOf(i.date); return k >= lo && k <= hi; })()
    && REFUND_WORDS.test(`${i.content || ''} ${i.memo || ''} ${nameOf(i.categoryId)}`) && !NOT_REFUND.test(`${i.content || ''} ${i.memo || ''}`));
  const pairSum = pairs.reduce((t, x) => t + x.expense.amount, 0);
  const refundSum = refunds.reduce((t, i) => t + i.amount, 0);

  // Categories over the year.
  const cats = new Map();
  for (const k of keys) for (const [c, v] of mx.get(k)?.cats || []) cats.set(c, (cats.get(c) || 0) + v);
  const catRows = [...cats].map(([categoryId, sum]) => ({ categoryId, sum, share: total ? sum / total : 0, fixed: fixed.has(categoryId) }))
    .sort((a, b) => b.sum - a.sum);
  const etc = catRows.filter((r) => r.categoryId === 'none' || /^기타/.test(nameOf(r.categoryId) || ''));
  const etcSum = etc.reduce((t, r) => t + r.sum, 0);
  const fixedSum = catRows.filter((r) => r.fixed).reduce((t, r) => t + r.sum, 0);

  // Against the year before.
  const prevHave = prevKeys.filter((k) => mx.has(k)).length;
  const prevTotal = prevKeys.reduce((t, k) => t + totAmt(mx, k), 0);
  let growth = null;
  if (prevHave >= 10 && prevTotal > 0) {
    const ups = [];
    for (const r of catRows) {
      const before = prevKeys.reduce((t, k) => t + catAmt(mx, k, r.categoryId), 0);
      ups.push({ categoryId: r.categoryId, before, after: r.sum, diff: r.sum - before });
    }
    growth = { prevTotal, rate: total / prevTotal - 1, ups: ups.filter((u) => u.diff > 0).sort((a, b) => b.diff - a.diff).slice(0, 3) };
  }

  const peak = keys.reduce((m, k) => (totAmt(mx, k) > totAmt(mx, m) ? k : m), keys[0]);
  return {
    keys, total, avg, median: med, peak: { key: peak, total: totAmt(mx, peak) },
    big: { n: big.length, sum: bigSum, share: total ? bigSum / total : 0, avgWithout: (total - bigSum) / keys.length,
      cats: [...bigCats].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([categoryId, sum]) => ({ categoryId, sum })) },
    back: { pairs: pairs.length, pairSum, refunds: refunds.length, refundSum, share: total ? (pairSum + refundSum) / total : 0 },
    etc: { sum: etcSum, share: total ? etcSum / total : 0 },
    fixed: { sum: fixedSum, share: total ? fixedSum / total : 0, monthly: fixedSum / keys.length },
    top: catRows.filter((r) => !r.fixed).slice(0, 3),
    growth,
  };
}
