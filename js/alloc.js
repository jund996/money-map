// 자산 배분: one's own money split into 국내주식, 미국주식, 기타 해외주식, 채권 and 현금·예금.
// A mixed fund is split by the ratio in its name ("채권혼합50" = 주식 50 · 채권 50, "TRF3070" = 주식 30 · 채권 70).

export const KINDS = [
  { id: 'kr', name: '국내주식' },
  { id: 'us', name: '미국주식' },
  { id: 'world', name: '기타 해외주식' },
  { id: 'bond', name: '채권' },
  { id: 'cash', name: '현금·예금' },
];

const US = /(미국|나스닥|NASDAQ|S&P|다우|필라델피아|러셀|SCHD|QQQ|SPY|VOO|테크TOP|빅테크)/i;
const WORLD = /(글로벌|선진국|MSCI|ACWI|World|유럽|일본|니케이|중국|차이나|항셍|인도|베트남|대만|이머징|신흥국)/i;
const CASHLIKE = /(머니마켓|CD금리|KOFR|SOFR|MMF|파킹|단기자금|단기통안|RP)/i;
const BOND = /(채권|국채|국고채|회사채|단기채|크레딧|통안채|금리|Treasury)/i;

/** Where the stock part of a holding sits. */
function stockSide(name, currency) {
  if (US.test(name)) return 'us';
  if (WORLD.test(name)) return 'world';
  return currency === 'USD' ? 'us' : 'kr';
}

/**
 * How one holding splits: { kr: 0.5, bond: 0.5 } and a short reason when the split is a guess from the name.
 */
export function splitOf(h) {
  const name = String(h.name || '');
  if (h.type === 'cash') return { parts: { cash: 1 } };
  const trf = name.match(/TRF\s*(\d{2})(\d{2})/i);
  if (trf) {
    const s = Number(trf[1]) / 100;
    // KODEX TRF series: 글로벌 선진국 주식 : 국내채권.
    return { parts: { world: s, bond: 1 - s }, note: `이름대로 주식 ${trf[1]} · 채권 ${trf[2]}` };
  }
  const mix = name.match(/혼합\s*(\d{2})/);
  if (mix || /채권혼합|혼합형/.test(name)) {
    const s = mix ? Number(mix[1]) / 100 : 0.3;
    return { parts: { [stockSide(name, h.currency)]: s, bond: 1 - s }, note: mix ? `이름대로 주식 ${mix[1]} · 채권 ${100 - Number(mix[1])}` : '채권혼합형은 주식 30 · 채권 70으로 셈' };
  }
  if (CASHLIKE.test(name)) return { parts: { cash: 1 } };
  if (BOND.test(name)) return { parts: { bond: 1 } };
  return { parts: { [stockSide(name, h.currency)]: 1 } };
}

/**
 * Splits holdings (each with worth, name, acc) and plain balances ({ name, amount }) into the five kinds.
 * Returns { total, kinds: [{ id, name, amount, share, items: [{ name, amount }] }], mixed: [{ name, note }] }.
 */
export function allocation(holdings, balances = []) {
  const sums = Object.fromEntries(KINDS.map((k) => [k.id, { amount: 0, items: new Map() }]));
  const add = (kind, name, amt) => {
    if (!(amt > 0)) return;
    const s = sums[kind];
    s.amount += amt;
    s.items.set(name, (s.items.get(name) || 0) + amt);
  };
  const mixed = new Map();
  for (const h of holdings) {
    if (h.elsewhere) continue; // counted in the app's own bank account
    const { parts, note } = splitOf(h);
    for (const [k, r] of Object.entries(parts)) add(k, h.name, Math.round((h.worth || 0) * r));
    if (note) mixed.set(h.name, note);
  }
  for (const b of balances) add('cash', b.name, b.amount);
  const total = Object.values(sums).reduce((s, x) => s + x.amount, 0);
  const kinds = KINDS.map((k) => ({
    ...k,
    amount: sums[k.id].amount,
    share: total ? sums[k.id].amount / total : 0,
    items: [...sums[k.id].items.entries()].map(([name, amount]) => ({ name, amount })).sort((a, b) => b.amount - a.amount),
  }));
  return { total, kinds, mixed: [...mixed.entries()].map(([name, note]) => ({ name, note })) };
}

/** A plain line when one kind holds most of the money, or one holding is a large part. */
export function leanNote(a) {
  if (!a.total) return '';
  const top = [...a.kinds].sort((x, y) => y.share - x.share)[0];
  const all = a.kinds.flatMap((k) => k.items.map((i) => ({ ...i, kind: k.name })));
  const byName = new Map();
  for (const i of all) byName.set(i.name, (byName.get(i.name) || 0) + i.amount);
  const [bigName, bigAmt] = [...byName.entries()].sort((x, y) => y[1] - x[1])[0] || [];
  const out = [];
  if (top.share >= 0.5) out.push(`${top.name}이 ${Math.round(top.share * 100)}%로 절반을 넘어요.`);
  if (bigAmt / a.total >= 0.25) out.push(`한 상품(${bigName})이 ${Math.round((bigAmt / a.total) * 100)}%예요.`);
  return out.join(' ');
}
