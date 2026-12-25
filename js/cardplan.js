// 카드 결제 예정: what each card will take from its bank account, and when.
// For each card with a 결제일: the closed bill not paid yet (결제예정금액, due on its 결제일),
// and what is being spent in the open cycle (paid on the 결제일 after that).
// The bank account set as 출금 통장 is checked against everything due from it. Pure functions, no DOM.
import { cardBill, effects } from './calc.js';

const pad = (n) => String(n).padStart(2, '0');
const dayIn = (y, m, d) => Math.min(d, new Date(y, m, 0).getDate());

/** The 결제일 one cycle after `due` (YYYY-MM-DD). */
export function nextDue(due, payDay) {
  let [y, m] = due.split('-').map(Number);
  m += 1; if (m > 12) { m = 1; y += 1; }
  return `${y}-${pad(m)}-${pad(dayIn(y, m, payDay))}`;
}

/**
 * cards: card assets (with card.payDay), bal: Map of balances, nameOf(id) -> name.
 * Returns { rows: [{ id, name, due, dueDate, open, openDate, bankId }], banks: [{ id, name, balance, need, short }], total, open, noDay }.
 */
export function cardPlan(cards, tx, today, bal, nameOf = (id) => id, noPayDay = []) {
  const rows = [];
  for (const a of cards) {
    const b = cardBill(a, tx, today);
    if (!b) continue;
    // If the closed bill's 결제일 is today or later it is still to come; spending since the close goes on the next one.
    const open = Math.max(0, b.unpaid - b.due);
    rows.push({ id: a.id, name: a.name, due: b.due, dueDate: b.dueDate, open, openDate: nextDue(b.dueDate, a.card.payDay), bankId: a.card.linkedAssetId || null });
  }
  rows.sort((x, y) => (x.dueDate < y.dueDate ? -1 : x.dueDate > y.dueDate ? 1 : y.due - x.due));
  const byBank = new Map();
  for (const r of rows) {
    if (!r.bankId || !(r.due > 0)) continue;
    byBank.set(r.bankId, (byBank.get(r.bankId) || 0) + r.due);
  }
  const banks = [...byBank.entries()].map(([id, need]) => {
    const balance = Math.round(bal.get(id) || 0);
    return { id, name: nameOf(id), balance, need, short: Math.max(0, need - balance) };
  });
  return {
    rows, banks,
    total: rows.reduce((s, r) => s + r.due, 0),
    open: rows.reduce((s, r) => s + r.open, 0),
    noDay: noPayDay.length,
  };
}

/** Card spending per day in the open cycle (for a small note on how fast it is growing). */
export function cycleSpend(card, tx, since) {
  let s = 0;
  for (const e of tx) {
    if (e.date < since) continue;
    for (const [id, d] of effects(e)) if (id === card.id && d < 0) s -= d;
  }
  return Math.round(s);
}
