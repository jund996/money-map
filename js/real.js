// 실제 지출 보기: which entries to leave out so the totals show what was really spent.
// Pure functions, no DOM.
import { parseYmd } from './util.js';

export const PAIR_MIN = 100000; // smaller amounts match by chance too often
export const PAIR_DAYS = 120;
export const BIG_DEFAULT = 1000000;
// Words that mark a big expense as a regular payment (an installment, rent, a loan), not a one-off.
export const STEADY_WORDS = /할부|월세|관리비|대출|보험료|적금|상환/;

/** Content without digits, spaces or marks: '할부금 3/36회' and '할부금 4/36회' match. */
export const normText = (s) => (s || '').replace(/[\d\s\-_.,/()[\]#*~:]+/g, '').toLowerCase();

const dayGap = (a, b) => Math.round((parseYmd(b) - parseYmd(a)) / 86400000);

/**
 * Entries to leave out: Map id -> { why: 'back' | 'big' | 'mark', pairId? }.
 * - mark: the entry is marked by hand (e.real === 'out').
 * - back: an expense and a later income of exactly the same amount within 120 days
 *   (a deposit paid and returned, a sale of something bought). Both sides are left out.
 * - big: an expense of `big` or more, unless it is a regular payment: its category has such amounts
 *   in 6 or more months (rent, a loan) or is one of `regular`, its content or memo names an installment
 *   or the like (STEADY_WORDS), or the same content comes back in another month at about the same amount.
 * An entry marked e.real === 'keep' is never left out.
 */
export function excluded(tx, { big = BIG_DEFAULT, regular = [] } = {}) {
  const out = new Map();
  const free = (e) => e.real !== 'keep' && !out.has(e.id);
  for (const e of tx) if (e.real === 'out' && (e.type === 'expense' || e.type === 'income')) out.set(e.id, { why: 'mark' });

  const incomes = new Map();
  for (const e of tx) {
    if (e.type !== 'income' || e.amount < PAIR_MIN || !free(e)) continue;
    if (!incomes.has(e.amount)) incomes.set(e.amount, []);
    incomes.get(e.amount).push(e);
  }
  for (const list of incomes.values()) list.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const expenses = tx.filter((e) => e.type === 'expense' && e.amount >= PAIR_MIN && free(e))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  for (const e of expenses) {
    const list = incomes.get(e.amount);
    if (!list) continue;
    const back = list.find((i) => !out.has(i.id) && i.date >= e.date && dayGap(e.date, i.date) <= PAIR_DAYS);
    if (!back) continue;
    out.set(e.id, { why: 'back', pairId: back.id });
    out.set(back.id, { why: 'back', pairId: e.id });
  }

  if (big > 0) {
    const months = new Map();
    for (const e of tx) {
      if (e.type !== 'expense' || e.amount < big) continue;
      const c = e.categoryId || 'none';
      if (!months.has(c)) months.set(c, new Set());
      months.get(c).add(e.date.slice(0, 7));
    }
    const steady = new Set(regular);
    for (const [c, s] of months) if (s.size >= 6) steady.add(c);
    // The same content in two or more months at about the same amount is a repeating payment.
    const repeats = new Map();
    for (const e of tx) {
      if (e.type !== 'expense' || e.amount < big) continue;
      const t = normText(e.content);
      if (t.length < 2) continue;
      const key = `${e.categoryId || 'none'}|${t}`;
      if (!repeats.has(key)) repeats.set(key, []);
      repeats.get(key).push(e);
    }
    const repeating = new Set();
    for (const list of repeats.values()) {
      for (const e of list) {
        const m = e.date.slice(0, 7);
        if (list.some((o) => o.date.slice(0, 7) !== m && Math.abs(o.amount - e.amount) <= e.amount * 0.15)) repeating.add(e.id);
      }
    }
    for (const e of tx) {
      if (e.type !== 'expense' || e.amount < big || !free(e) || steady.has(e.categoryId || 'none')) continue;
      if (repeating.has(e.id) || STEADY_WORDS.test(`${e.content || ''} ${e.memo || ''}`)) continue;
      out.set(e.id, { why: 'big' });
    }
  }
  return out;
}

export const WHY_LABEL = { back: '돌려받은 돈', big: '큰 일회성 지출', mark: '직접 뺀 내역' };
