// Pure calculations over the data model. No DOM, no storage.

/** Effect of one entry on asset balances: [[assetId, delta], ...] */
export function effects(e) {
  const a = Number(e.amount) || 0;
  switch (e.type) {
    case 'income': return [[e.assetId, a]];
    case 'expense': return [[e.assetId, -a]];
    case 'adjust': return [[e.assetId, a]];
    case 'transfer': return [[e.assetId, -a], [e.toAssetId, a]].filter(([id]) => id);
    default: return [];
  }
}

export function balances(tx) {
  const m = new Map();
  for (const e of tx) for (const [id, d] of effects(e)) m.set(id, (m.get(id) || 0) + d);
  return m;
}

/** Assets counted in totals: shown ones. Hidden (숨기기) and archived (deleted) ones are left out. */
export function countsInTotal(asset) {
  return asset.status !== 'archived' && asset.status !== 'hidden' && asset.includeInTotal !== false;
}

export function assetTotals(assets, bal) {
  let plus = 0, minus = 0;
  for (const a of assets) {
    if (!countsInTotal(a)) continue;
    const v = bal.get(a.id) || 0;
    if (v >= 0) plus += v; else minus += v;
  }
  return { assets: plus, liabilities: minus, net: plus + minus };
}

export function inRange(tx, start, end) {
  return tx.filter((e) => e.date >= start && e.date <= end);
}

export function totals(list) {
  let income = 0, expense = 0;
  for (const e of list) {
    if (e.type === 'income') income += e.amount;
    else if (e.type === 'expense') expense += e.amount;
  }
  return { income, expense, net: income - expense };
}

export function categoryBreakdown(list, type) {
  const m = new Map();
  let total = 0;
  for (const e of list) {
    if (e.type !== type) continue;
    const k = e.categoryId || 'none';
    const cur = m.get(k) || { categoryId: k, amount: 0, count: 0 };
    cur.amount += e.amount; cur.count += 1;
    m.set(k, cur);
    total += e.amount;
  }
  const out = [...m.values()].sort((a, b) => b.amount - a.amount);
  for (const r of out) r.pct = total ? (r.amount / total) * 100 : 0;
  return { total, rows: out };
}

/** Group entries by date, newest date first, entries newest first inside a day. */
export function byDay(list) {
  const m = new Map();
  for (const e of list) {
    if (!m.has(e.date)) m.set(e.date, []);
    m.get(e.date).push(e);
  }
  return [...m.entries()]
    .sort((a, b) => (a[0] < b[0] ? 1 : -1))
    .map(([date, items]) => ({ date, items: items.sort((a, b) => (b.time || '').localeCompare(a.time || '') || (b.ts || 0) - (a.ts || 0)), ...totals(items) }));
}

/** Most used category for each content text, learned from history. */
export function learnCategories(tx) {
  const counts = new Map();
  for (const e of tx) {
    if (!e.content || !e.categoryId || (e.type !== 'expense' && e.type !== 'income')) continue;
    const k = e.type + '|' + normKey(e.content);
    if (!counts.has(k)) counts.set(k, new Map());
    const c = counts.get(k);
    c.set(e.categoryId, (c.get(e.categoryId) || 0) + 1);
  }
  const best = new Map();
  for (const [k, c] of counts) best.set(k, [...c.entries()].sort((a, b) => b[1] - a[1])[0][0]);
  return best;
}

export function normKey(s) {
  return String(s).toLowerCase().replace(/\s+/g, '').replace(/[()（）\[\]㈜]/g, '').replace(/^주식회사/, '');
}

export function searchTx(tx, q, { type, from, to } = {}, names = {}) {
  const k = normKey(q || '');
  return tx.filter((e) => {
    if (type && e.type !== type) return false;
    if (from && e.date < from) return false;
    if (to && e.date > to) return false;
    if (!k) return true;
    const hay = normKey([e.content, e.memo, names.cat?.(e.categoryId), names.asset?.(e.assetId), names.asset?.(e.toAssetId), String(Math.round(e.amount))].join(' '));
    return hay.includes(k);
  });
}

/**
 * Card bill for a card asset (one with card.payDay), as of `today` (YYYY-MM-DD).
 * closeDay (정산일) is the last day of use that goes on a bill; empty means the month's last day.
 * The bill closed on the latest 정산일 before today is paid on the first 결제일 after it.
 *   unpaid: everything owed on the card now (미결제금액).
 *   due:    the part of that already on a closed bill and not paid back since (결제예정금액).
 */
export function cardBill(asset, tx, today) {
  const c = asset.card;
  if (!c || !c.payDay) return null;
  const dayIn = (y, m, d) => Math.min(d, new Date(y, m, 0).getDate());
  const ymdOf = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(dayIn(y, m, d)).padStart(2, '0')}`;
  // 정산일 is the first day of a billing cycle (as in the old app): with 정산일 1일,
  // the cycle runs from the 1st to the month's last day, so the bill closes the day before.
  let [y, m] = today.split('-').map(Number);
  const start = c.closeDay || 1;
  let cycleStart = ymdOf(y, m, start);
  if (cycleStart > today) { m -= 1; if (m < 1) { m = 12; y -= 1; } cycleStart = ymdOf(y, m, start); }
  const prev = new Date(cycleStart + 'T00:00:00'); prev.setDate(prev.getDate() - 1);
  const lastClose = `${prev.getFullYear()}-${String(prev.getMonth() + 1).padStart(2, '0')}-${String(prev.getDate()).padStart(2, '0')}`;
  let [py, pm] = lastClose.split('-').map(Number);
  let dueDate = ymdOf(py, pm, c.payDay);
  if (dueDate <= lastClose) { pm += 1; if (pm > 12) { pm = 1; py += 1; } dueDate = ymdOf(py, pm, c.payDay); }
  let bal = 0, atClose = 0, paidAfter = 0;
  for (const e of tx) {
    for (const [id, d] of effects(e)) {
      if (id !== asset.id) continue;
      bal += d;
      if (e.date <= lastClose) atClose += d;
      else if (d > 0) paidAfter += d;
    }
  }
  // Old-app amounts can carry fractions of a won; round so leftovers don't add up to 1원 in totals.
  const unpaid = Math.max(0, -Math.round(bal));
  const due = Math.max(0, Math.min(Math.max(0, -Math.round(atClose)) - Math.round(paidAfter), unpaid));
  return { due, unpaid, dueDate, lastClose };
}
