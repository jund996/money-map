// 고정지출·구독: payments that come back every month (or every year), found from past entries. Pure functions, no DOM.
import { parseYmd, addDays, ymd } from './util.js';
import { normText, samePayment } from './real.js';

/** Names that mark a subscription. */
export const SUB_WORDS = /넷플릭스|netflix|유튜브|youtube|디즈니|disney|티빙|tving|웨이브|wavve|왓챠|watcha|쿠팡플레이|와우|멜론|melon|지니뮤직|플로|스포티파이|spotify|애플|apple|icloud|아이클라우드|구글|google|chatgpt|openai|claude|anthropic|노션|notion|어도비|adobe|microsoft|마이크로소프트|네이버플러스|멤버십|구독|정기결제|밀리의서재|리디|윌라|듀오링고|닌텐도|playstation|xbox/i;
/** Names that mark a fixed cost: insurance, phone, rent, loans, installments, fees. */
export const FIXED_WORDS = /보험|통신|휴대폰|핸드폰|인터넷|skt|에스케이텔|lg유플|유플러스|관리비|월세|대출|이자|할부|렌탈|정수기|학원|어린이집|유치원|도시가스|가스|전기|수도|아파트|기부|후원|회비|적금|상환|교육비|공과금|세금/i;

const DAY = 86400000;
const gap = (a, b) => Math.round((parseYmd(b) - parseYmd(a)) / DAY);
const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  if (!s.length) return 0;
  const h = s.length >> 1;
  return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2;
};
const spread = (xs) => { const m = median(xs); return m > 0 ? (Math.max(...xs) - Math.min(...xs)) / m : 0; };

/**
 * Which payments belong together: the same description, or for an entry with none, its app repeat item.
 * (A repeat item that started later still joins the months written by hand before it.)
 */
export function groupKey(e) {
  const t = normText(e.content || e.shop || '');
  if (t.length >= 2) return 't:' + t;
  return e.recurringId ? 'r:' + e.recurringId : null;
}

/**
 * Split one description's payments by amount: 9,900 and 49,000 under the same name are two different things.
 * tol: how far an amount may be from the smallest one in its run.
 * chain: how far it may be from the next smaller amount instead, so a payment that drifts over the months
 * (loan interest going down as the loan is paid off) stays one run while clearly different amounts split.
 */
function byAmount(list, tol, chain = 0) {
  const sorted = [...list].sort((a, b) => a.amount - b.amount);
  const out = [];
  for (const e of sorted) {
    const c = out[out.length - 1];
    if (c && (chain ? e.amount <= c.top * (1 + chain) : e.amount <= c.min * (1 + tol))) { c.list.push(e); c.top = e.amount; }
    else out.push({ min: e.amount, top: e.amount, list: [e] });
  }
  return out.map((c) => c.list.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)));
}

/**
 * Payments that start a run of monthly ones: an installment, a lease, a loan or a rental.
 * A single recent one is enough to count it as a new fixed cost (차량할부 from November on).
 */
export const START_WORDS = /할부|캐피탈|커머셜|파이낸셜|리스|오토론|대출|상환|렌탈/i;

/** A loan account: money moved into it each month is a repayment, a fixed cost. */
export const LOAN_WORDS = /대출|담보|전세자금|마이너스|신용대출|론$|loan/i;

/** The first payment of each calendar month, oldest first. */
function firstPerMonth(list) {
  const seen = new Map();
  for (const e of list) { const m = e.date.slice(0, 7); if (!seen.has(m)) seen.set(m, e); }
  return [...seen.values()];
}

/** The same day of the month, `n` months on (the 31st becomes the month's last day). */
function plusMonths(date, n) {
  const d = parseYmd(date);
  const day = d.getDate();
  const t = new Date(d.getFullYear(), d.getMonth() + n, 1);
  const last = new Date(t.getFullYear(), t.getMonth() + 1, 0).getDate();
  t.setDate(Math.min(day, last));
  return ymd(t);
}

/**
 * Regular payments among expense entries, as of `today` ('YYYY-MM-DD').
 * - Monthly: paid in 3 or more months of the last 13, at most about once a month, a month apart.
 *   A name that says what it is (넷플릭스, 보험료, 관리비) or an app repeat item may drift in price, up to 30% a step;
 *   any other name must keep the same amount (within 5%) and come every 20 to 40 days.
 * - Yearly: a subscription or fixed-cost name paid twice or more about a year apart.
 * - Transfers into a loan account (named 대출, 담보 …) count as a fixed cost, one per account.
 * - An installment, lease or loan payment (START_WORDS) counts from its first payment in the last 45 days.
 * - A monthly one counts as stopped only after three expected months pass with nothing recorded.
 * Options: catName(id) -> category name (to read 구독 or 보험 from the category), assetName(id) -> asset name
 * (to find loan accounts), hide: Set of keys to leave out.
 * Returns { items, hidden, monthly, sub, fixed, upcoming }: items newest-paid first with
 * { key, name, categoryId, assetId, kind 'sub'|'fixed', cadence 'month'|'year', amount, monthly, last, next, missed [dates], active,
 *   count, months, change {from, to, date} | null, ids }.
 */
export function findRegular(tx, { today, catName = () => '', assetName = () => '', hide = new Set() } = {}) {
  const from13 = addDays(today, -400), from26 = addDays(today, -800);
  const groups = new Map();
  for (const e of tx) {
    if (!(e.amount > 0) || !e.date || e.date > today || e.date < from26) continue;
    // Money moved into a loan account (원리금 상환) is a fixed cost too, grouped by that account.
    if (e.type === 'transfer') {
      if (e.toAssetId && LOAN_WORDS.test(assetName(e.toAssetId))) {
        const lk = 'l:' + e.toAssetId;
        if (!groups.has(lk)) groups.set(lk, []);
        groups.get(lk).push(e);
      }
      continue;
    }
    if (e.type !== 'expense') continue;
    const k = groupKey(e);
    if (k) {
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(e);
    }
    // A category that names a fixed cost or subscription (대출이자, 보험, 통신비) also groups its payments,
    // so one payment saved under another description (a bank's name from a notification) doesn't break the run.
    const cn = catName(e.categoryId);
    if (e.categoryId && (FIXED_WORDS.test(cn) || SUB_WORDS.test(cn) || /구독/.test(cn))) {
      const ck = 'c:' + e.categoryId;
      if (!groups.has(ck)) groups.set(ck, []);
      groups.get(ck).push(e);
    }
  }
  const items = [];
  for (const [k, all] of groups) {
    const latest = all.reduce((a, b) => (b.date > a.date ? b : a));
    const loan = k.startsWith('l:');
    const name = loan ? `${assetName(latest.toAssetId)} 상환` : latest.content || latest.shop || '';
    const label = `${name} ${latest.memo || ''} ${catName(latest.categoryId)}`;
    const subWord = !loan && (SUB_WORDS.test(label) || /구독/.test(catName(latest.categoryId)));
    const fixedWord = loan || FIXED_WORDS.test(label);
    const known = subWord || fixedWord || k.startsWith('r:') || all.some((e) => e.recurringId);
    // A plain name used for many other payments too (점심, 편의점) is everyday spending, not a regular one.
    const groupRecent = all.filter((e) => e.date >= from13).length;
    byAmount(all, 0.05, known ? 0.3 : 0).forEach((list, ci) => {
      const recent = list.filter((e) => e.date >= from13);
      let cadence = null;
      const months = firstPerMonth(recent);
      if (months.length >= 3 && recent.length <= months.length * (known ? 1.5 : 1.2) && (known || groupRecent <= months.length * 2)) {
        const gaps = months.slice(1).map((e, i) => gap(months[i].date, e.date));
        const amounts = months.slice(-4).map((e) => e.amount);
        if (known ? median(gaps) >= 25 && median(gaps) <= 35 : gaps.every((g) => g >= 20 && g <= 40) && spread(amounts) <= 0.05) cadence = 'month';
      }
      if (!cadence && (subWord || fixedWord) && list.length >= 2 && list.length <= 3) {
        const gaps = list.slice(1).map((e, i) => gap(list[i].date, e.date));
        if (gaps.every((g) => g >= 340 && g <= 390) && spread(list.map((e) => e.amount)) <= 0.15) cadence = 'year';
      }
      // Just started: one or two recent payments of an installment or loan, a month apart.
      let fresh = false;
      if (!cadence && (loan || START_WORDS.test(label)) && list.length <= 2 && list[list.length - 1].date >= addDays(today, -45)) {
        const g = list.length === 2 ? gap(list[0].date, list[1].date) : 30;
        if (g >= 25 && g <= 35 && spread(list.map((e) => e.amount)) <= 0.3) { cadence = 'month'; fresh = true; }
      }
      if (!cadence) return;
      const use = cadence === 'month' ? (fresh ? list : months) : list;
      const last = use[use.length - 1];
      const amount = last.amount;
      // The latest price change in the last half year, if any.
      let change = null;
      for (let i = use.length - 1; i > 0; i--) {
        if (use[i].date < addDays(today, -183)) break;
        if (Math.abs(use[i].amount - use[i - 1].amount) > use[i - 1].amount * 0.01) { change = { from: use[i - 1].amount, to: use[i].amount, date: use[i].date }; break; }
      }
      // Expected dates since the last payment that have passed with nothing recorded (3 days' grace for weekends).
      // A month or two missing is more likely payments the app didn't catch than a cancelled one.
      const step = cadence === 'month' ? 1 : 12;
      const missed = [];
      let next = plusMonths(last.date, step);
      for (let i = 2; next <= addDays(today, -4) && missed.length < 24; i++) { missed.push(next); next = plusMonths(last.date, step * i); }
      const active = cadence === 'month' ? missed.length <= 2 : missed.length === 0 && gap(last.date, today) <= 400;
      const monthly = cadence === 'month' ? median(use.slice(-3).map((e) => e.amount)) : amount / 12;
      items.push({
        key: `${k}#${ci}`, group: k, name, categoryId: last.categoryId || null, assetId: last.assetId || null, loan,
        kind: subWord && !fixedWord ? 'sub' : fixedWord ? 'fixed' : amount <= 30000 ? 'sub' : 'fixed',
        cadence, amount, monthly: Math.round(monthly), last: last.date, next, missed, active,
        count: list.length, months: cadence === 'month' ? use.length : list.length, change, fresh,
        ids: list.map((e) => e.id),
      });
    });
  }
  // The same payments can be found twice: under their description and under their category.
  // Keep the finding that covers more of them, and drop one mostly made of payments already kept.
  items.sort((a, b) => b.ids.length - a.ids.length || (a.group.startsWith('c:') ? 1 : -1));
  const used = new Set();
  const kept = [];
  for (const x of items) {
    const dup = x.ids.filter((id) => used.has(id)).length;
    if (dup * 2 > x.ids.length) continue;
    x.ids.forEach((id) => used.add(id));
    kept.push(x);
  }
  items.length = 0;
  items.push(...kept);
  items.sort((a, b) => (a.last < b.last ? 1 : a.last > b.last ? -1 : b.monthly - a.monthly));
  const shown = items.filter((x) => !hide.has(x.group));
  const hidden = items.filter((x) => hide.has(x.group));
  const on = shown.filter((x) => x.active);
  const sum = (xs) => xs.reduce((t, x) => t + x.monthly, 0);
  // Due in today's calendar month and not recorded yet this month (late == its day has passed).
  const ym = today.slice(0, 7);
  const dueNow = (x) => (x.missed.find((d) => d.slice(0, 7) === ym) || (x.next.slice(0, 7) === ym ? x.next : null));
  // A payment this month saved another way (the lender's name from a notification, another category,
  // a transfer) is the same one, so it isn't still to come.
  const byId = new Map(tx.map((e) => [e.id, e]));
  const thisMonth = tx.filter((e) => e.date && e.date.slice(0, 7) === ym && e.date <= today && (e.type === 'expense' || e.type === 'transfer'));
  // Entries of another regular payment already found stay with it; a just-started one (fresh) may be this one renamed.
  const claimed = new Set(on.filter((x) => !x.fresh).flatMap((x) => x.ids));
  const paidAnother = (x) => {
    const lastE = byId.get(x.ids[x.ids.length - 1]) || { id: null, content: x.name, amount: x.amount, categoryId: x.categoryId };
    const ref = { ...lastE, amount: x.amount };
    const n = thisMonth.find((e) => !claimed.has(e.id) && samePayment(ref, e, { catName }));
    if (n) claimed.add(n.id);
    return !!n;
  };
  const upcoming = on.filter((x) => x.last.slice(0, 7) !== ym && dueNow(x) && !paidAnother(x))
    .map((x) => ({ ...x, next: dueNow(x), late: dueNow(x) < today })).sort((a, b) => (a.next < b.next ? -1 : 1));
  return { items: shown, hidden, monthly: sum(on), sub: sum(on.filter((x) => x.kind === 'sub')), fixed: sum(on.filter((x) => x.kind === 'fixed')), upcoming };
}
