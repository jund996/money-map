// 배당 예상: what the held funds and shares paid per share over the last year, times the shares held now.
// The per-share figures come from the investment data (divs), refreshed weekly by the inbox's job.

/**
 * For the accounts given (from investSummary), one row per holding that pays, and the twelve months.
 * Returns { total, rows: [{ name, acc, perYear, months, cur, freq }], byMonth: [12 amounts], unknown: [names] }.
 */
export function divPlan(accounts, divs = {}, fx = {}) {
  const rows = [];
  const unknown = [];
  const byMonth = Array(12).fill(0);
  for (const a of accounts) {
    for (const h of a.holdings) {
      if (h.type !== 'stock' || !h.code || !(h.qty > 0)) continue;
      const d = divs[h.code];
      if (!d || d.none) { unknown.push(h.name); continue; }
      if (!(d.perYear > 0)) continue;
      const rate = d.cur === 'USD' ? Number(fx?.USD) || 0 : 1;
      if (!rate) { unknown.push(h.name); continue; }
      const perYear = Math.round(h.qty * d.perYear * rate);
      const months = d.freq === 12 ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : d.months?.length ? d.months : [];
      rows.push({ name: h.name, acc: a.id, accName: a.name, perYear, months, freq: d.freq, cur: d.cur, perShare: d.perYear, special: (d.special || []).length > 0 });
      if (months.length) {
        // Each payout is a share of the year's amount by how often it pays.
        const each = perYear / Math.max(d.freq || months.length, months.length);
        for (const m of months) byMonth[m - 1] += each;
      }
    }
  }
  rows.sort((x, y) => y.perYear - x.perYear);
  return { total: rows.reduce((s, r) => s + r.perYear, 0), rows, byMonth: byMonth.map(Math.round), unknown: [...new Set(unknown)] };
}
