// For the 투자 tab: 퇴직연금 위험자산 한도, 보수(수수료), and which ETFs a 리밸런싱 제안 points to. Pure functions, no DOM.
import { splitOf, KINDS } from './alloc.js';
import { etfOf, picksFor, cheaperTwin, ETFS } from './etfs.js';

export const RISK_LIMIT = 0.7; // DC·IRP: 위험자산 up to 70% of the account (퇴직연금감독규정)
const RETIRE = /(IRP|퇴직|DC)/i;

/** Whether a holding counts as 안전자산 in DC·IRP: cash, bonds, cash-like funds and 채권혼합 (TRF, 혼합). */
export function isSafe(h) {
  if (h.type === 'cash') return true;
  const e = etfOf(h.code);
  if (e) return !!e.safe;
  const { parts } = splitOf(h);
  const stock = (parts.kr || 0) + (parts.us || 0) + (parts.world || 0);
  return stock <= 0.5 && /(혼합|TRF|채권|국채|금리|머니마켓|단기)/.test(h.name || '') || stock === 0;
}

/** Each DC or IRP account: value, 위험자산, its share, and how much more 위험자산 could go in before 70%. */
export function riskLimits(accounts) {
  return accounts.filter((a) => RETIRE.test(`${a.kind || ''} ${a.name || ''}`)).map((a) => {
    const value = a.holdings.reduce((s, h) => s + (h.worth || 0), 0);
    const risky = a.holdings.filter((h) => !isSafe(h)).reduce((s, h) => s + (h.worth || 0), 0);
    return { id: a.id, name: a.name, value, risky, share: value ? risky / value : 0, room: Math.round(RISK_LIMIT * value - risky) };
  });
}

/** 보수: what the held ETFs cost a year at today's value, and same-index products that cost less. */
export function feeCheck(accounts) {
  const rows = [];
  for (const a of accounts) for (const h of a.holdings) {
    if (h.type !== 'stock' || !(h.worth > 0)) continue;
    const e = etfOf(h.code);
    if (!e || e.fee == null) continue;
    const twin = cheaperTwin(h.code);
    rows.push({ acc: a.name, name: h.name, code: e.code, worth: h.worth, fee: e.fee, cost: Math.round((h.worth * e.fee) / 100),
      twin: twin && { name: twin.name, code: twin.code, fee: twin.fee, active: !!e.active, save: Math.round((h.worth * (e.fee - twin.fee)) / 100) } });
  }
  const known = rows.reduce((s, r) => s + r.worth, 0);
  const cost = rows.reduce((s, r) => s + r.cost, 0);
  return { rows: rows.sort((x, y) => y.cost - x.cost), known, cost, rate: known ? (cost / known) * 100 : 0, save: rows.reduce((s, r) => s + (r.twin?.save || 0), 0) };
}

/** Where a holding's money sits: the kind it is mostly in. */
const mainKind = (h) => Object.entries(splitOf(h).parts).sort((a, b) => b[1] - a[1])[0][0];
/** A product wholly in one kind (not a 채권혼합 that sits in two). */
const pure = (h) => Object.keys(splitOf(h).parts).length === 1;

/**
 * ETFs for each kind the 리밸런싱 제안 asks to grow, and the held products of each kind it asks to shrink.
 * rb: rebalance() result. accounts: the user's own accounts (investSummary). Returns { buy: [...], sell: [...] }.
 */
export function etfPlan(rb, accounts) {
  const limits = new Map(riskLimits(accounts).map((l) => [l.id, l]));
  const held = accounts.flatMap((a) => a.holdings.filter((h) => h.type === 'stock' && h.worth > 0 && !h.elsewhere).map((h) => ({ ...h, accName: a.name, accId: a.id })));
  const list = (rb.off ? rb.buy : rb.fill || []).map((b) => {
    const picks = picksFor(b.id);
    const mine = [...new Map(held.filter((h) => pure(h) && mainKind(h) === b.id).map((h) => [h.code || h.name, h])).values()];
    // A stock kind in DC·IRP: where 70% is near, the 채권혼합 version of the same market still fits.
    const stocky = ['kr', 'us', 'world'].includes(b.id);
    const tight = stocky ? [...limits.values()].filter((l) => l.room < b.amount) : [];
    const mix = stocky ? ETFS.filter((e) => e.kind === 'mix' && e.mix === b.id).sort((x, y) => x.fee - y.fee).slice(0, 2) : [];
    return { ...b, picks, mine: mine.map((h) => ({ name: h.name, acc: h.accName, fee: etfOf(h.code)?.fee ?? null })), tight, mix: tight.length ? mix : [] };
  });
  const sell = (rb.off ? rb.sell : []).map((s) => {
    const items = held.filter((h) => pure(h) && mainKind(h) === s.id).sort((x, y) => y.worth - x.worth).slice(0, 4).map((h) => ({ name: h.name, acc: h.accName, worth: h.worth }));
    return { ...s, items };
  });
  return { buy: list, sell };
}

/** Example 목표 비중 a person can start from, in %. Not advice for anyone in particular. */
export const PRESETS = [
  { id: 'growth', name: '성장형', note: '주식 80 · 채권 15 · 현금 5', t: { kr: 15, us: 50, world: 15, bond: 15, cash: 5 } },
  { id: 'balanced', name: '균형형', note: '주식 60 · 채권 35 · 현금 5', t: { kr: 15, us: 35, world: 10, bond: 35, cash: 5 } },
  { id: 'stable', name: '안정형', note: '주식 40 · 채권 50 · 현금 10', t: { kr: 10, us: 20, world: 10, bond: 50, cash: 10 } },
];
export const kindName = (id) => KINDS.find((k) => k.id === id)?.name || id;

// ---- 목표 비중 추천 ----
export const HORIZONS = [
  { id: 'h5', name: '5년 안', say: '5년 안에 쓸 돈이면', stock: 30 },
  { id: 'h10', name: '5~10년', say: '5~10년 뒤에 쓸 돈이면', stock: 50 },
  { id: 'h20', name: '10~20년', say: '10~20년 뒤에 쓸 돈이면', stock: 65 },
  { id: 'h30', name: '20년 넘게', say: '20년 넘게 둘 돈이면', stock: 75 },
];
export const DROPS = [
  { id: 'd10', name: '10%까지', adj: -15 },
  { id: 'd20', name: '20%까지', adj: 0 },
  { id: 'd30', name: '30% 넘어도', adj: 10 },
];
const STOCK_SPLIT = { us: 0.55, kr: 0.25, world: 0.2 }; // 주식 안에서: 미국 중심, 국내와 그 밖의 해외로 나눔

/**
 * A suggested 목표 비중 from two answers (how long until the money is needed, how big a fall is bearable),
 * held within what the accounts allow: DC·IRP keep 위험자산 at 70%, and with 채권혼합 ETF (about half stocks) in the rest
 * they reach about 85% stocks. accounts: the user's own (investSummary); extra: other money in the mix (bank balances). Returns { t, stock, cap, reasons }.
 */
export function recommendMix(answers, accounts, extra = 0) {
  const h = HORIZONS.find((x) => x.id === answers?.horizon) || HORIZONS[2];
  const d = DROPS.find((x) => x.id === answers?.drop) || DROPS[1];
  let stock = Math.max(20, Math.min(90, h.stock + d.adj));
  const value = (a) => a.holdings.reduce((s, x) => s + (x.elsewhere ? 0 : x.worth || 0), 0);
  const retire = riskLimits(accounts).reduce((s, l) => s + l.value, 0);
  const total = accounts.reduce((s, a) => s + value(a), 0) + Math.max(0, extra); // extra: bank money counted in 자산 배분
  const cap = total ? Math.floor(((retire * (RISK_LIMIT + (1 - RISK_LIMIT) * 0.5) + (total - retire)) / total) * 100) : 100;
  const reasons = [`${h.say} 주식 ${h.stock}% 안팎이 흔한 출발점이에요.`];
  if (d.adj < 0) reasons.push(`한 번에 10%까지만 버틸 수 있다고 해서 주식을 ${-d.adj}%p 줄였어요.`);
  if (d.adj > 0) reasons.push(`30% 넘게 떨어져도 버틸 수 있다고 해서 주식을 ${d.adj}%p 늘렸어요.`);
  if (stock > cap) { stock = cap; reasons.push(`퇴직연금(DC·IRP)은 주식형 70%까지라 채권혼합 ETF를 써도 전체 주식은 약 ${cap}%까지예요.`); }
  const cash = h.id === 'h5' ? 10 : 5;
  const bond = 100 - stock - cash;
  const t = { kr: Math.round(stock * STOCK_SPLIT.kr), us: 0, world: Math.round(stock * STOCK_SPLIT.world), bond, cash };
  t.us = stock - t.kr - t.world;
  reasons.push('주식은 미국 55 · 국내 25 · 그 밖의 해외 20으로 나눠 한 나라에 쏠리지 않게 했어요. 나머지는 채권과 현금이에요.');
  return { t, stock, cap, reasons, horizon: h.id, drop: d.id };
}
