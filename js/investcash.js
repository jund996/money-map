// An investment account whose cash is also a bank account in this app (cashInApp, linkedName):
// the bank account's balance follows the money that went into shares, so cash is never counted twice.
// - Once, when the link is first seen: the bank account is set to the account's cash on record (one 잔액 수정 entry).
// - Then each 체결 in that account moves the bank account's balance: a buy takes the money out, a sale puts it back.
// These are 잔액 수정 entries (type 'adjust'), so they are not spending or income. Pure function, no storage.
import { balances } from './calc.js';

const won = (n) => Math.round(n).toLocaleString('ko-KR');

/**
 * What to add or change. Returns { save: [entries], settings: next investCash setting or null }.
 * now: { date: 'YYYY-MM-DD', time: 'HH:MM' }.
 */
export function planInvestCash(tx, assets, invest, setting = {}, now) {
  const save = [];
  const next = { ...setting };
  let changed = false;
  for (const a of invest?.accounts || []) {
    if (!a.cashInApp || !a.linkedName) continue;
    const sq = (x) => String(x || '').replace(/\s/g, '');
    const bank = assets.find((x) => sq(x.name) === sq(a.linkedName) && x.status !== 'archived');
    if (!bank) continue;
    const trades = Object.entries(invest.trades || {}).filter(([, t]) => t.acc === a.id);
    const nameOf = (c) => (invest.holdings || []).find((h) => h.code === c)?.name || c;
    const st = next[a.id] ? { ...next[a.id], seen: [...(next[a.id].seen || [])] } : null;
    if (!st) {
      const target = (invest.holdings || []).filter((h) => h.acc === a.id && h.type === 'cash').reduce((s, h) => s + (Number(h.value) || 0), 0);
      const cur = balances(tx).get(bank.id) || 0;
      const diff = Math.round(target - cur);
      if (Math.abs(diff) >= 1) {
        save.push({
          type: 'adjust', amount: diff, assetId: bank.id, date: now.date, time: now.time,
          content: `잔액 수정 (${a.name} 주식으로 옮긴 돈)`, memo: `미래에셋 ${a.name} 현금 ${won(target)}원에 맞춤`, auto: 'invest', ref: `fix:${a.id}`,
        });
      }
      next[a.id] = { at: now.date, seen: trades.map(([id]) => id) };
      changed = true;
      continue;
    }
    for (const [id, t] of trades) {
      if (t.usd) continue;
      const amount = Math.round(t.side === 'buy' ? -t.amount : t.amount);
      const old = tx.find((e) => e.auto === 'invest' && e.ref === id);
      if (old) {
        if (old.amount !== amount) save.push({ ...old, amount });
        continue;
      }
      if (st.seen.includes(id)) continue;
      const day = id.slice(0, 10);
      st.seen.push(id);
      changed = true;
      // A bank notification with a balance after the trade already set the balance right.
      const later = tx.some((e) => e.auto === 'sms' && e.assetId === bank.id && e.date > day);
      if (later) continue;
      save.push({
        type: 'adjust', amount, assetId: bank.id, date: day, time: '23:59',
        content: `${t.side === 'buy' ? '주식 매수' : '주식 매도'} (${a.name})`, memo: `${nameOf(t.code)} ${t.qty}주 체결`, auto: 'invest', ref: id,
      });
    }
    next[a.id] = { ...st, seen: st.seen.slice(-300) };
  }
  return { save, settings: changed ? next : null };
}
