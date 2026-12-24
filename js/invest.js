// 투자 평가액: holdings and daily prices kept in one closed issue of the private notification inbox
// (label "money-invest"). A GitHub Action there refreshes the prices every weekday evening.
// The app only reads it. A copy stays on this phone so the 자산 tab works offline.
// Nothing about the holdings is ever written to the public app repository or into backups.

const LABEL = 'money-invest';
const KEY = 'moneyInvest';

export function readBody(body) {
  const m = String(body || '').match(/```json\s*([\s\S]*?)```/);
  if (!m) return null;
  try { const d = JSON.parse(m[1]); return d && Array.isArray(d.holdings) ? d : null; } catch { return null; }
}

/** What one holding is worth in won: stocks and ETFs by quantity × price (US ones × the dollar rate), funds by 좌수 × 기준가 / 1000, the rest by value. */
export function holdingValue(h, fx = {}) {
  if (h.type === 'stock' && Number(h.qty) > 0 && Number(h.price) > 0) {
    const rate = h.currency === 'USD' ? Number(fx?.USD) : 1;
    if (rate > 0) return Math.round(h.qty * h.price * rate);
  }
  if (h.type === 'fund' && Number(h.qty) > 0 && Number(h.nav) > 0) return Math.round(h.qty * h.nav / 1000);
  return Math.round(Number(h.value) || 0);
}

export const OWNER = { me: '본인', daughter: '딸' };

/** 평가손익 and 수익률 (%) of a value against what was paid. rate is null when nothing was paid. */
export function profit(worth, cost) {
  return { worth, cost, pl: cost > 0 ? worth - cost : null, rate: cost > 0 ? ((worth - cost) / cost) * 100 : null };
}

/** The same for several accounts together. */
export function profitOf(accounts) {
  return profit(accounts.reduce((s, a) => s + (a.worthCosted || 0), 0), accounts.reduce((s, a) => s + (a.cost || 0), 0));
}
export const ownerOf = (a) => a.owner || 'me';

/** Account ids whose value counts in the 자산 total and net worth: one's own, and the daughter's only when asked. */
export function countedIds(data, withDaughter = false) {
  return new Set((data?.accounts || []).filter((a) => ownerOf(a) === 'me' || withDaughter).map((a) => a.id));
}

/** Each account with its holdings, today's value, and the change since the last earlier day on record. */
export function investSummary(data) {
  if (!data) return null;
  const hist = data.history || {};
  const days = Object.keys(hist).sort();
  const last = days[days.length - 1], prev = days[days.length - 2];
  const accounts = (data.accounts || []).map((a) => {
    // An account whose cash is a bank account in this app too (cashInApp): its cash rows are shown but not added,
    // so the money is counted once, in that bank account.
    const holdings = data.holdings.filter((h) => h.acc === a.id).map((h) => ({ ...h, worth: holdingValue(h, data.fx), elsewhere: !!a.cashInApp && h.type === 'cash' }));
    const fullValue = holdings.reduce((s, h) => s + h.worth, 0);
    const value = holdings.reduce((s, h) => s + (h.elsewhere ? 0 : h.worth), 0);
    const before = prev != null ? hist[prev]?.[a.id] : null;
    for (const h of holdings) Object.assign(h, profit(h.worth, Number(h.cost) || 0));
    // 수익률 against 매입금액: only holdings with a 매입금액 count, so cash does not dilute it.
    const costed = holdings.filter((h) => Number(h.cost) > 0);
    let p = profit(costed.reduce((s, h) => s + h.worth, 0), costed.reduce((s, h) => s + Number(h.cost), 0));
    // With the account's 원금 (what was paid in, as the brokerage counts it) the 수익률 matches the brokerage's own screen.
    const principal = Number(a.principal) > 0 ? Number(a.principal) : 0;
    if (principal) p = profit(fullValue, principal);
    return { ...a, owner: ownerOf(a), holdings, value, change: before != null ? value - before : null, basis: principal ? 'principal' : 'cost', cost: p.cost || null, worthCosted: p.worth, pl: p.pl, rate: p.rate };
  });
  const sum = (ids) => accounts.filter((a) => !ids || ids.has(a.id)).reduce((s, a) => s + a.value, 0);
  return { accounts, sum, total: sum(), asOf: last || data.asOf || '', since: data.asOf || days[0] || '', fx: data.fx || null };
}

/**
 * Investment value at a date: the last recorded day on or before it.
 * Before the first record nothing is counted, so earlier months stay as they were.
 */
export function investAt(data, date, ids = null) {
  if (!data) return 0;
  const hist = data.history || {};
  let best = null;
  for (const k of Object.keys(hist)) if (k <= date && (!best || k > best)) best = k;
  if (!best) return 0;
  return Object.entries(hist[best]).reduce((s, [id, v]) => s + (!ids || ids.has(id) ? Number(v) || 0 : 0), 0);
}

export function investCached() {
  try { return readBody(JSON.parse(localStorage.getItem(KEY) || 'null')?.body); } catch { return null; }
}

/** Reads the investment issue with the inbox token. Returns the data, or null when there is none. */
export async function fetchInvest(conf) {
  const res = await fetch(`https://api.github.com/repos/${conf.repo}/issues?labels=${LABEL}&state=all&per_page=1`, {
    headers: { Authorization: `Bearer ${conf.token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' },
    cache: 'no-store',
  });
  if (!res.ok) return investCached();
  const issue = (await res.json())[0];
  if (!issue) { localStorage.removeItem(KEY); return null; }
  const data = readBody(issue.body);
  if (data) localStorage.setItem(KEY, JSON.stringify({ body: issue.body, at: Date.now() }));
  return data;
}
