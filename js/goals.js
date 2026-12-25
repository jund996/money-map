// 목표 저축: a goal (여행, 딸 교육자금 …) tracks the money in the accounts tied to it:
// app assets (bank accounts, savings) and investment accounts. Nothing is typed in: the amount follows the accounts.
// Pure functions, no DOM.
import { effects } from './calc.js';
import { investAt } from './invest.js';
import { addDays } from './util.js';

/** Months from today to the end of the goal month 'YYYY-MM' (at least 1 while the month hasn't passed). */
export function monthsTo(today, due) {
  if (!due) return null;
  const [ty, tm] = today.split('-').map(Number);
  const [y, m] = due.split('-').map(Number);
  return (y - ty) * 12 + (m - tm) + 1;
}

/** What the goal's accounts held at the end of `date`. */
export function goalValue(goal, tx, invest, date) {
  const ids = new Set(goal.assets || []);
  let v = 0;
  if (ids.size) for (const e of tx) {
    if (e.date > date) continue;
    for (const [id, d] of effects(e)) if (ids.has(id)) v += d;
  }
  if ((goal.invest || []).length) v += investAt(invest, date, new Set(goal.invest));
  return Math.round(v);
}

/**
 * Where a goal stands: { now, target, share, left, months, need (a month), pace (a month, last 3 months), eta 'YYYY-MM' | null, done }.
 * Before the investment data has three months of history the pace counts from its first day.
 */
export function goalStatus(goal, tx, invest, today) {
  const now = goalValue(goal, tx, invest, today);
  const target = Number(goal.target) || 0;
  const left = Math.max(0, target - now);
  const months = monthsTo(today, goal.due);
  const need = months > 0 ? Math.ceil(left / months) : left;
  const from = addDays(today, -91);
  let start = from;
  if ((goal.invest || []).length && !(goal.assets || []).length) {
    const first = Object.keys(invest?.history || {}).sort()[0];
    if (first && first > from) start = first;
  }
  // Less than about a month of record says nothing about the pace yet.
  const span = (Date.parse(today) - Date.parse(start)) / 86400000 / 30.4;
  const pace = span >= 0.9 ? Math.round((now - goalValue(goal, tx, invest, start)) / span) : null;
  let eta = null;
  if (left <= 0) eta = today.slice(0, 7);
  else if (pace > 0) {
    const n = Math.ceil(left / pace);
    const [y, m] = today.split('-').map(Number);
    const t = new Date(y, m - 1 + n, 1);
    eta = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}`;
  }
  return { now, target, share: target ? Math.min(1, now / target) : 0, left, months, need, pace, eta, done: target > 0 && left <= 0, late: !!(goal.due && eta && eta > goal.due) || (months != null && months <= 0 && left > 0) };
}
