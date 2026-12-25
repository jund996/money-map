// 부채 상환: a loan or installment tied to the regular payment that pays it off.
// Each payment found after the starting point is split into 이자 (the balance × rate / 12) and 원금 (the rest),
// and the loan's balance in the app follows the 원금 through 잔액 수정 entries (auto 'loan'), tied to the payment.
// - Payment saved as spending (대출이자, 현대캐피탈 …): +원금 on the loan account.
// - Payment saved as a transfer into the loan account: the transfer already lowers the debt by the whole amount,
//   so −이자 on the loan account brings it back to 원금 only.
// Pure functions, no storage.
import { groupKey } from './fixed.js';

export const METHODS = { equal: '원리금 균등', principal: '원금 균등', bullet: '만기 일시 (이자만)' };

/** Whether an entry is a payment of this loan. */
export function paysLoan(loan, e) {
  if (!loan.match || !(e.amount > 0)) return false;
  const k = loan.match;
  if (k.startsWith('l:')) return e.type === 'transfer' && e.toAssetId === loan.assetId;
  if (e.type !== 'expense') return false;
  if (k.startsWith('c:')) return e.categoryId === k.slice(2);
  return groupKey(e) === k;
}

const sortKey = (e) => `${e.date}|${e.time || '12:00'}|${String(e.ts || 0).padStart(15, '0')}`;

/**
 * The payments of one loan since its starting point, each split into 이자 and 원금, and the balance after.
 * Returns { rows: [{ e, interest, principal, balance }], balance }.
 */
export function loanRows(loan, tx) {
  let bal = Number(loan.start?.balance) || 0;
  const r = (Number(loan.rate) || 0) / 100 / 12;
  const rows = [];
  const list = tx.filter((e) => e.date > (loan.start?.date || '') && paysLoan(loan, e)).sort((a, b) => sortKey(a).localeCompare(sortKey(b)));
  for (const e of list) {
    const interest = loan.method === 'bullet' ? Math.round(e.amount) : Math.min(Math.round(e.amount), Math.round(bal * r));
    const principal = loan.method === 'bullet' ? 0 : Math.max(0, Math.min(Math.round(bal), Math.round(e.amount) - interest));
    bal = Math.round(bal - principal);
    rows.push({ e, interest, principal, balance: bal });
  }
  return { rows, balance: bal };
}

/**
 * Months left and the payoff month for a loan that pays `pay` a month at monthly rate r.
 * 원리금 균등: n = −log(1 − rB/P) / log(1 + r). 원금 균등: B / (P − rB) as a first guess. 만기 일시: until endDate.
 */
export function payoff(loan, balance, pay, today) {
  if (!(balance > 0)) return { months: 0 };
  const r = (Number(loan.rate) || 0) / 100 / 12;
  let months = null;
  if (loan.method === 'bullet') months = null;
  else if (pay > 0) {
    if (r === 0) months = Math.ceil(balance / pay);
    else if (loan.method === 'equal') { const x = 1 - (r * balance) / pay; months = x > 0 ? Math.ceil(-Math.log(x) / Math.log(1 + r)) : null; }
    else { const p = pay - r * balance; months = p > 0 ? Math.ceil(balance / p) : null; }
  }
  let end = loan.endDate || null;
  if (months != null) {
    const [y, m] = today.split('-').map(Number);
    const t = new Date(y, m - 1 + months, 1);
    end = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}`;
  }
  return { months, end };
}

/**
 * The 잔액 수정 entries every loan needs, against what is there now.
 * Returns { save: [entries], remove: [ids] }.
 */
export function planLoans(tx, loans = []) {
  const save = [], remove = [];
  const want = new Map();
  for (const loan of loans) {
    if (!loan.assetId) continue;
    for (const row of loanRows(loan, tx).rows) {
      const viaTransfer = row.e.type === 'transfer';
      const amount = viaTransfer ? -row.interest : row.principal;
      if (!amount) continue;
      want.set(`${loan.id}|${row.e.id}`, {
        type: 'adjust', amount, assetId: loan.assetId, date: row.e.date, time: row.e.time || '12:00', ts: (row.e.ts || 0) + 2,
        content: viaTransfer ? `${loan.name} 이자 (상환액에서 뺌)` : `${loan.name} 원금 상환`,
        memo: `원금 ${row.principal.toLocaleString('ko-KR')}원 · 이자 ${row.interest.toLocaleString('ko-KR')}원`,
        auto: 'loan', loanId: loan.id, fromId: row.e.id,
      });
    }
  }
  for (const e of tx) {
    if (e.auto !== 'loan') continue;
    const k = `${e.loanId}|${e.fromId}`;
    const w = want.get(k);
    if (!w) { remove.push(e.id); continue; }
    want.delete(k);
    if (e.amount !== w.amount || e.assetId !== w.assetId || e.date !== w.date || e.memo !== w.memo || e.content !== w.content) save.push({ ...e, ...w });
  }
  save.push(...want.values());
  return { save, remove };
}
