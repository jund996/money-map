// 리밸런싱 했을 때 / 안 했을 때: what a mix of the five kinds could become, from past monthly returns.
// Paths are built from real past months in 12-month blocks (so a bad year stays a bad year), drawn at random,
// with a fixed seed so the same data gives the same picture. Pure functions, no DOM.

export const KIND_IDS = ['kr', 'us', 'world', 'bond', 'cash'];

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Weights over the five kinds, summing to 1 (missing kinds 0). */
export function norm(w) {
  const s = KIND_IDS.reduce((x, k) => x + (Number(w?.[k]) || 0), 0);
  return Object.fromEntries(KIND_IDS.map((k) => [k, s ? (Number(w?.[k]) || 0) / s : 0]));
}

/** Yearly growth (compound) and yearly ups and downs (standard deviation) of each kind over the record. */
export function kindStats(market) {
  const out = {};
  for (const k of KIND_IDS) {
    const r = market.r[k];
    const n = r.length;
    const g = Math.pow(r.reduce((p, x) => p * (1 + x), 1), 12 / n) - 1;
    const mean = r.reduce((s, x) => s + x, 0) / n;
    const sd = Math.sqrt(r.reduce((s, x) => s + (x - mean) ** 2, 0) / n) * Math.sqrt(12);
    out[k] = { cagr: g, vol: sd, worst: Math.min(...r) };
  }
  return out;
}

/** One path: months as indices into the record. With rebalance, back to target every 12 months. Returns the value after each month, the deepest fall and the final shares. */
function run(market, idx, w, rebal) {
  const v = KIND_IDS.map((k) => w[k]);
  const months = [1];
  let peak = 1, mdd = 0;
  for (let i = 0; i < idx.length; i++) {
    const m = idx[i];
    for (let j = 0; j < KIND_IDS.length; j++) v[j] *= 1 + market.r[KIND_IDS[j]][m];
    const tot = v.reduce((s, x) => s + x, 0);
    peak = Math.max(peak, tot);
    mdd = Math.min(mdd, tot / peak - 1);
    months.push(tot);
    if (rebal && (i + 1) % 12 === 0) for (let j = 0; j < KIND_IDS.length; j++) v[j] = tot * w[KIND_IDS[j]];
  }
  const tot = v.reduce((s, x) => s + x, 0);
  return { months, mdd, shares: Object.fromEntries(KIND_IDS.map((k, j) => [k, v[j] / tot])) };
}

const q = (sorted, p) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(p * (sorted.length - 1))))];

function summarize(runs, years, step) {
  const band = [];
  for (let t = 0; t <= years * 12; t += step) {
    const xs = runs.map((r) => r.months[t]).sort((a, b) => a - b);
    band.push({ t, p10: q(xs, 0.1), p50: q(xs, 0.5), p90: q(xs, 0.9) });
  }
  const fin = runs.map((r) => r.months[years * 12]).sort((a, b) => a - b);
  const mdd = runs.map((r) => r.mdd).sort((a, b) => a - b);
  const shares = Object.fromEntries(KIND_IDS.map((k) => [k, q(runs.map((r) => r.shares[k]).sort((a, b) => a - b), 0.5)]));
  return {
    band, shares,
    median: q(fin, 0.5), bad: q(fin, 0.1), good: q(fin, 0.9),
    cagr: Math.pow(q(fin, 0.5), 1 / years) - 1,
    mdd: q(mdd, 0.5),
    loss: fin.filter((x) => x < 1).length / fin.length,
  };
}

/**
 * from: today's weights (left to drift). to: target weights (set now, then once a year).
 * Returns { hold, rebal } each with bands (multiples of today's money; a point a month up to 3 years, else a point a year),
 * key numbers and the median final shares, or null without enough record.
 */
export function compare(market, from, to, { years = 10, paths = 2000, seed = 20261225 } = {}) {
  const n = market?.months?.length || 0;
  if (n < 36) return null;
  const a = norm(from), b = norm(to);
  const rand = rng(seed);
  const hold = [], rebal = [];
  const block = 12;
  for (let p = 0; p < paths; p++) {
    const idx = [];
    while (idx.length < years * 12) {
      const s = Math.floor(rand() * (n - block + 1));
      for (let i = 0; i < block && idx.length < years * 12; i++) idx.push(s + i);
    }
    hold.push(run(market, idx, a, false));
    rebal.push(run(market, idx, b, true));
  }
  const step = years <= 3 ? 1 : 12;
  return { years, paths, step, hold: summarize(hold, years, step), rebal: summarize(rebal, years, step) };
}

/** The same two ways over the real record, month by month: what each would have done from the first month to the last. */
export function backtest(market, from, to) {
  const n = market?.months?.length || 0;
  if (n < 12) return null;
  const idx = Array.from({ length: n }, (_, i) => i);
  const h = run(market, idx, norm(from), false), r = run(market, idx, norm(to), true);
  const yrs = Math.floor(n / 12);
  const at = (x) => x.months[yrs * 12];
  return { from: market.months[0], to: market.months[yrs * 12 - 1], years: yrs,
    hold: { mult: at(h), cagr: Math.pow(at(h), 1 / yrs) - 1, mdd: h.mdd },
    rebal: { mult: at(r), cagr: Math.pow(at(r), 1 / yrs) - 1, mdd: r.mdd } };
}
