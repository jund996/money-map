// 실제 지출 보기: which entries to leave out so the totals show what was really spent.
// Pure functions, no DOM.
import { parseYmd } from './util.js';

export const PAIR_MIN = 100000; // smaller amounts match by chance too often
export const PAIR_DAYS = 120;
export const BIG_DEFAULT = 1000000;
// Words that mark a big expense as a regular payment (an installment, rent, a loan), not a one-off.
export const STEADY_WORDS = /할부|월세|관리비|대출|보험료|적금|상환/;
// A lender or an installment in a description: a bank notification names the lender (○○캐피탈), not 할부.
export const LENDER_WORDS = /할부|대출|상환|캐피탈|커머셜|파이낸셜|오토론|렌탈/;

/** Content without digits, spaces or marks: '할부금 3/36회' and '할부금 4/36회' match. */
export const normText = (s) => (s || '').replace(/[\d\s\-_.,/()[\]#*~:]+/g, '').toLowerCase();

const dayGap = (a, b) => Math.round((parseYmd(b) - parseYmd(a)) / 86400000);

/** An installment or car finance payment in a description, memo or category name (not a loan's interest). */
export const INSTALL_WORDS = /할부|캐피탈|커머셜|파이낸셜|오토론/;

/**
 * Installment payments: monthly repayments of something already bought (a car on 할부), kept apart
 * from the monthly budget and from 목돈 alike. An expense of 100,000 or more is one when its description,
 * memo or category name says so (INSTALL_WORDS); one of 300,000 or more saved under another name
 * (a bank notification's) is one too when it is within 1% of such a payment 20 to 70 days before or after.
 * catName(id) -> category name. Returns a Set of entry ids.
 */
export function installments(tx, { catName = () => '' } = {}) {
  const named = tx.filter((e) => e.type === 'expense' && e.amount >= 100000
    && INSTALL_WORDS.test(`${e.content || ''} ${e.memo || ''} ${e.categoryId ? catName(e.categoryId) : ''}`));
  const out = new Set(named.map((e) => e.id));
  if (!named.length) return out;
  for (const e of tx) {
    if (e.type !== 'expense' || e.amount < 300000 || out.has(e.id)) continue;
    if (named.some((o) => Math.abs(o.amount - e.amount) <= o.amount * 0.01 && Math.abs(dayGap(o.date, e.date)) >= 20 && Math.abs(dayGap(o.date, e.date)) <= 70)) out.add(e.id);
  }
  return out;
}

/**
 * Whether entry `n` (an expense or a transfer) looks like another payment of the same regular one as `e`
 * (paid in an earlier month): the same description, the same repeat item, or an amount within 15%
 * that is also in the same category or a fixed one, or names a lender or installment;
 * or, for 300,000 or more, an amount within 1% whatever it is called.
 * Used to tell that a monthly installment already went out this month though it was saved differently.
 */
export function samePayment(e, n, { fixed = new Set(), catName = () => '' } = {}) {
  if (!n || n.id === e.id || !(n.amount > 0) || (n.type !== 'expense' && n.type !== 'transfer')) return false;
  const t = normText(e.content);
  if (t.length >= 2 && normText(n.content) === t) return true;
  if (e.recurringId && n.recurringId === e.recurringId) return true;
  const diff = Math.abs(n.amount - e.amount);
  if (diff <= e.amount * 0.01 && e.amount >= 300000) return true;
  if (diff > e.amount * 0.15) return false;
  if (n.type === 'expense' && (n.categoryId || 'none') === (e.categoryId || 'none')) return true;
  if (n.type === 'expense' && n.categoryId && fixed.has(n.categoryId)) return true;
  return LENDER_WORDS.test(`${n.content || ''} ${n.memo || ''} ${n.categoryId ? catName(n.categoryId) : ''}`);
}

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
export function excluded(tx, { big = BIG_DEFAULT, regular = [], inst = new Set() } = {}) {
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
    // A big payment named as an installment or a loan (a lender's name from a notification too) is regular,
    // and so is one of about the same amount in the same category in another month.
    const words = (e) => STEADY_WORDS.test(`${e.content || ''} ${e.memo || ''}`) || LENDER_WORDS.test(`${e.content || ''} ${e.memo || ''}`);
    const named = tx.filter((e) => e.type === 'expense' && e.amount >= big * 0.9 && words(e));
    const pairsNamed = (e) => named.some((o) => o.id !== e.id && (o.categoryId || 'none') === (e.categoryId || 'none') && o.date.slice(0, 7) !== e.date.slice(0, 7) && Math.abs(o.amount - e.amount) <= o.amount * 0.05);
    for (const e of tx) {
      if (e.type !== 'expense' || e.amount < big || !free(e) || steady.has(e.categoryId || 'none')) continue;
      if (repeating.has(e.id) || words(e) || pairsNamed(e) || inst.has(e.id)) continue;
      out.set(e.id, { why: 'big' });
    }
  }
  return out;
}

export const WHY_LABEL = { back: '돌려받은 돈', big: '큰 일회성 지출', mark: '직접 뺀 내역' };
