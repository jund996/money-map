// 순자산: balances read from bank notifications, and net worth at each month's end. Pure functions, no DOM.
import { effects, countsInTotal } from './calc.js';
import { isIncoming } from './parse.js';
import { investAt, countedIds } from './invest.js';

/**
 * The account balance a bank notification states: "잔액 50,000원", "잔액: 1,000,000원", "잔액 50,000".
 * Card texts carry 누적 (this month's card use) instead, which is not a balance, so they give null.
 */
export function smsBalance(text) {
  const t = String(text || '');
  const m = t.match(/(?:거래후\s*)?잔액\s*[:：]?\s*(-?\s*\d{1,3}(?:,\d{3})+|-?\s*\d+)\s*원?/);
  if (!m) return null;
  const v = Number(m[1].replace(/[\s,]/g, ''));
  return Number.isFinite(v) ? v : null;
}

/**
 * Which account each notification on an entry speaks for, with the balance it states.
 * A transfer can carry two notifications (sms and sms2): money out names the sending account, money in the receiving one.
 * Returns [{ field: 'sms' | 'sms2', assetId, balance }].
 */
export function smsBalances(e) {
  const out = [];
  for (const field of ['sms', 'sms2']) {
    const text = e[field];
    if (!text) continue;
    const balance = smsBalance(text);
    if (balance == null) continue;
    let assetId = e.assetId;
    if (e.type === 'transfer') assetId = isIncoming(text) ? e.toAssetId : e.assetId;
    if (assetId) out.push({ field, assetId, balance });
  }
  return out;
}

/** Sort key: date, time, then the order entries were made in. */
const keyOf = (e) => `${e.date}|${e.time || '12:00'}|${String(e.ts || 0).padStart(15, '0')}|${String(e.createdAt || 0).padStart(15, '0')}`;

/** An asset's balance right after entry `at` (that entry and everything before it, by date and time). */
export function balanceAfter(tx, assetId, at) {
  const k = keyOf(at);
  let bal = 0;
  let seen = false;
  for (const e of tx) {
    if (e.id === at.id) seen = true;
    else if (keyOf(e) > k) continue;
    for (const [id, d] of effects(e)) if (id === assetId) bal += d;
  }
  if (!seen) for (const [id, d] of effects(at)) if (id === assetId) bal += d;
  return bal;
}

const pad = (n) => String(n).padStart(2, '0');
const lastDay = (y, m) => new Date(y, m, 0).getDate();

/**
 * Net worth at the end of each of the `n` calendar months up to `today`'s month (the last one is as of today).
 * The same assets as the 자산 tab's total: deleted ones and ones left out of totals are skipped,
 * so the last point matches the total shown there.
 * invest: the investment data (invest.js). Its value on each month's last recorded day is added to assets,
 * from the first day it was recorded; earlier months are left as they were. The daughter's accounts count only with withDaughter.
 * Returns [{ key: 'YYYY-MM', end: 'YYYY-MM-DD', net, assets, debts, invest }], oldest first.
 */
export function netSeries(tx, assetList, today, n = 12, invest = null, withDaughter = false) {
  const invIds = countedIds(invest, withDaughter);
  const counted = new Set(assetList.filter(countsInTotal).map((a) => a.id));
  const [ty, tm] = today.split('-').map(Number);
  const ends = [];
  for (let i = n - 1; i >= 0; i--) {
    let y = ty, m = tm - i;
    while (m < 1) { m += 12; y -= 1; }
    const end = i === 0 ? today : `${y}-${pad(m)}-${pad(lastDay(y, m))}`;
    ends.push({ key: `${y}-${pad(m)}`, end });
  }
  const sorted = tx.filter((e) => e.date).slice().sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const bal = new Map();
  let i = 0;
  return ends.map(({ key, end }) => {
    while (i < sorted.length && sorted[i].date <= end) {
      for (const [id, d] of effects(sorted[i])) if (counted.has(id)) bal.set(id, (bal.get(id) || 0) + d);
      i++;
    }
    let assets = 0, debts = 0;
    for (const v of bal.values()) { if (v >= 0) assets += v; else debts += v; }
    const inv = investAt(invest, end, invIds);
    assets += inv;
    return { key, end, net: Math.round(assets + debts), assets: Math.round(assets), debts: Math.round(debts), invest: Math.round(inv) };
  });
}
