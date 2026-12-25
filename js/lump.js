// 목돈 예산: a yearly budget for money that goes out now and then in big amounts (gifts, trips,
// furniture, one-off big spending), kept apart from the monthly budget. Pure functions, no DOM.

/** 'YYYY-MM' -> month index, and back. */
const idx = (k) => Number(k.slice(0, 4)) * 12 + Number(k.slice(5, 7)) - 1;
const key = (i) => `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;

/** Category names that are usually lump spending, to pick by default. */
export const LUMP_WORDS = /선물|경조|여행|전자기기|가전|가구|인테리어|세금|사치|항공|숙박|명절|축의|부의|이사/;

/**
 * The 12-month cycle that `nowK` falls in, counted from `start` ('YYYY-MM').
 * { from, to, months: keys, elapsed: months up to and including nowK (0 before start) }.
 */
export function lumpCycle(start, nowK) {
  const s = idx(start), n = idx(nowK);
  const c = n < s ? 0 : Math.floor((n - s) / 12);
  const a = s + c * 12;
  const months = Array.from({ length: 12 }, (_, i) => key(a + i));
  return { from: months[0], to: months[11], months, elapsed: n < s ? 0 : n - a + 1 };
}

/** Whether an entry is lump spending: in a lump category, or a big one-off the monthly view leaves out. */
export function isLump(e, cats, out, inst = new Set()) {
  if (e.type !== 'expense' || inst.has(e.id)) return false;
  const why = out.get(e.id)?.why;
  if (why === 'back' || why === 'mark') return false;
  return why === 'big' || cats.has(e.categoryId || 'none');
}

/**
 * Where the lump budget stands.
 * - tx: all entries; out: realOut() map; cats: Set of lump categories; yearly: the year's amount;
 *   inst: installment ids (real.js installments), never lump.
 * - keyOf(date) -> 'YYYY-MM' ledger month; nowK: the ledger month now.
 * Returns { cycle, yearly, accrued, spent, left (accrued - spent), yearLeft, byCat [[c, v]], items, byMonth Map }.
 */
export function lumpStatus({ tx, out, cats, yearly, start, nowK, keyOf, inst = new Set() }) {
  const cycle = lumpCycle(start, nowK);
  const inCycle = new Set(cycle.months);
  const items = [];
  const byCat = new Map();
  const byMonth = new Map();
  let spent = 0;
  for (const e of tx) {
    if (!isLump(e, cats, out, inst)) continue;
    const k = keyOf(e.date);
    if (!inCycle.has(k) || idx(k) > idx(nowK)) continue;
    items.push(e);
    spent += e.amount;
    const c = e.categoryId || 'none';
    byCat.set(c, (byCat.get(c) || 0) + e.amount);
    byMonth.set(k, (byMonth.get(k) || 0) + e.amount);
  }
  items.sort((a, b) => b.amount - a.amount);
  const accrued = Math.round((yearly * cycle.elapsed) / 12);
  return {
    cycle, yearly, accrued, spent, left: accrued - spent, yearLeft: yearly - spent,
    byCat: [...byCat].sort((a, b) => b[1] - a[1]), items, byMonth,
  };
}

/** Lump spending in the `n` months before `nowK` (for setting the amount). */
export function lumpPast({ tx, out, cats, nowK, keyOf, n = 12, inst = new Set() }) {
  const from = idx(nowK) - n, to = idx(nowK) - 1;
  let sum = 0, big = 0;
  for (const e of tx) {
    if (!isLump(e, cats, out, inst)) continue;
    const i = idx(keyOf(e.date));
    if (i < from || i > to) continue;
    sum += e.amount;
    if (!cats.has(e.categoryId || 'none')) big += e.amount;
  }
  return { sum, big };
}
