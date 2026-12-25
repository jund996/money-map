// 리밸런싱 제안: target shares for the five kinds of 자산 배분 (alloc.js), and how far each kind is from its target.
// Two ways back: move money between kinds (sell what is over, buy what is under), or only put in new money.
// Pure functions, no DOM.

export const DEFAULT_BAND = 5; // %p a kind may drift before it is flagged

/**
 * alloc: the result of allocation(). target: { kr, us, world, bond, cash } in %, summing to 100. band: %p.
 * Returns { rows: [{ id, name, amount, share, target, gap, off }], off, sell, buy, newMoney, fill: [{ id, name, amount }] }.
 * gap > 0: money to add to that kind; gap < 0: money over its target.
 */
export function rebalance(alloc, target = {}, band = DEFAULT_BAND) {
  const total = alloc.total || 0;
  // Only the five kinds count toward 100 (the setting also keeps its band).
  const sum = alloc.kinds.reduce((s, k) => s + (Number(target[k.id]) || 0), 0);
  const rows = alloc.kinds.map((k) => {
    const t = sum ? (Number(target[k.id]) || 0) / sum : 0;
    const gap = Math.round(t * total - k.amount);
    return { id: k.id, name: k.name, amount: k.amount, share: k.share, target: t, gap, off: Math.abs(k.share - t) * 100 > band };
  });
  const off = rows.some((r) => r.off);
  // Without selling: grow the total until no kind is over its target, and fill the kinds under it.
  let grown = total;
  for (const r of rows) if (r.target > 0) grown = Math.max(grown, r.amount / r.target);
  else if (r.amount > 0 && sum) grown = Infinity;
  const fill = Number.isFinite(grown)
    ? rows.map((r) => ({ id: r.id, name: r.name, amount: Math.max(0, Math.round(r.target * grown - r.amount)) })).filter((x) => x.amount > 0)
    : [];
  return {
    rows, off, total,
    sell: rows.filter((r) => r.gap < 0 && r.off).map((r) => ({ id: r.id, name: r.name, amount: -r.gap })),
    buy: rows.filter((r) => r.gap > 0 && r.off).map((r) => ({ id: r.id, name: r.name, amount: r.gap })),
    newMoney: Number.isFinite(grown) ? Math.round(grown - total) : null,
    fill,
  };
}
