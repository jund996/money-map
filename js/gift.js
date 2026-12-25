// 증여 한도: money given to a child counts against the 증여재산공제 (국세청):
// a minor child, from parents (직계존속 together, father and mother as one), 2,000만원 over 10 years.
// What was given before tracking starts is one amount the user sets; after that, money moved into the child's
// accounts counts by itself: transfers into the child's app accounts, entries marked 증여, and money the inbox job saw
// paid in to the child's investment accounts. Pure functions, no DOM.

export const MINOR_LIMIT = 20_000_000;
export const YEARS = 10;

/** The last day of the 10-year window that starts on `start`. */
export function windowEnd(start) {
  const [y, m, d] = start.split('-').map(Number);
  const t = new Date(Date.UTC(y + YEARS, m - 1, d) - 86400000);
  return t.toISOString().slice(0, 10);
}

/**
 * The gifts counted after the starting amount: [{ date, amount, what }].
 * g: { asOf, assets: [child's app asset ids], words: 'extra words' }, childAccs: ids of the child's investment accounts.
 */
export function giftsSince(g, tx, invest, childAccs = []) {
  const out = [];
  const asOf = g.asOf || '';
  const assets = new Set(g.assets || []);
  const words = String(g.words || '').split(/[,\s]+/).filter(Boolean);
  const marked = (e) => /증여/.test(`${e.content || ''} ${e.memo || ''}`) || words.some((w) => `${e.content || ''} ${e.memo || ''}`.includes(w));
  for (const e of tx) {
    if (!(e.amount > 0) || e.date <= asOf) continue;
    if (e.type === 'transfer' && assets.has(e.toAssetId) && !assets.has(e.assetId)) out.push({ date: e.date, amount: Math.round(e.amount), what: e.content || '이체', id: e.id });
    else if ((e.type === 'expense' || e.type === 'transfer') && marked(e)) out.push({ date: e.date, amount: Math.round(e.amount), what: e.content || e.memo || '증여', id: e.id });
  }
  for (const [, accs] of Object.entries(invest?.contrib || {})) {
    for (const acc of childAccs) for (const [day, amt] of Object.entries(accs[acc] || {})) {
      if (day > asOf) out.push({ date: day, amount: Math.round(Number(amt) || 0), what: '투자 계좌에 넣은 돈' });
    }
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : 1));
}

/** Where the child's limit stands: { used, left, start, end, gifts, over }. */
export function giftStatus(g, tx, invest, childAccs, today) {
  const gifts = giftsSince(g, tx, invest, childAccs);
  const before = Number(g.before) || 0;
  const start = g.start || gifts[0]?.date || today;
  const end = windowEnd(start);
  const used = before + gifts.reduce((s, x) => s + x.amount, 0);
  return { used, left: Math.max(0, MINOR_LIMIT - used), over: Math.max(0, used - MINOR_LIMIT), start, end, gifts, before, limit: MINOR_LIMIT };
}
