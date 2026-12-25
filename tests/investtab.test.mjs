// 투자 tab logic, with made-up numbers only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { compare, backtest, kindStats, norm } from '../js/simulate.js';
import { riskLimits, feeCheck, etfPlan, isSafe } from '../js/investplan.js';
import { cheaperTwin, picksFor } from '../js/etfs.js';
import { rebalance } from '../js/rebalance.js';

// Two kinds that take turns: stocks +10% / -8% each month, bonds flat +0.2%.
const months = Array.from({ length: 48 }, (_, i) => `20${20 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`);
const market = { months, r: {
  kr: months.map((_, i) => (i % 2 ? -0.08 : 0.1)), us: months.map((_, i) => (i % 2 ? 0.1 : -0.08)),
  world: months.map(() => 0.005), bond: months.map(() => 0.002), cash: months.map(() => 0.001) } };

test('norm sums to one', () => {
  const w = norm({ kr: 2, us: 2 });
  assert.equal(w.kr, 0.5); assert.equal(w.bond, 0);
});

test('compare gives bands for both ways, same seed same answer', () => {
  const a = compare(market, { kr: 0.7, us: 0.3 }, { kr: 0.5, us: 0.5 }, { years: 5, paths: 300 });
  const b = compare(market, { kr: 0.7, us: 0.3 }, { kr: 0.5, us: 0.5 }, { years: 5, paths: 300 });
  assert.deepEqual(a, b);
  assert.equal(a.hold.band.length, 6);
  assert.equal(compare(market, { kr: 1 }, { kr: 1 }, { years: 1, paths: 50 }).hold.band.length, 13);
  assert.ok(Math.abs(Object.values(a.hold.shares).reduce((x, y) => x + y, 0) - 1) < 0.05);
  assert.equal(a.rebal.band[0].p50, 1);
  for (const s of [a.hold, a.rebal]) assert.ok(s.bad <= s.median && s.median <= s.good && s.mdd <= 0);
  assert.equal(compare({ months: months.slice(0, 20), r: market.r }, {}, {}), null);
});

test('a 50/50 mix of two see-saw kinds, kept 50/50 each year, has small falls', () => {
  const r = backtest(market, { kr: 0.5, us: 0.5 }, { kr: 0.5, us: 0.5 });
  assert.equal(r.years, 4);
  assert.ok(r.rebal.mdd > -0.06);
  const st = kindStats(market);
  assert.ok(st.kr.vol > st.bond.vol);
});

const acc = (id, name, kind, holdings) => ({ id, name, kind, holdings });

test('DC risk limit counts stock ETFs, not bond mixes or cash', () => {
  const a = acc('x', '퇴직연금 DC', '퇴직연금DC', [
    { type: 'stock', code: '360200', name: 'ACE 미국S&P500', worth: 600 },
    { type: 'stock', code: '438080', name: 'ACE 미국S&P500미국채혼합50액티브', worth: 300 },
    { type: 'cash', name: '현금', worth: 100 }]);
  const [l] = riskLimits([a, acc('y', '연금저축', '연금저축', [])]);
  assert.equal(l.share, 0.6);
  assert.equal(l.room, 100);
  assert.equal(isSafe({ type: 'stock', name: '어떤 채권혼합30' }), true);
  assert.equal(isSafe({ type: 'stock', name: '어떤 반도체' }), false);
});

test('fee check finds a cheaper fund on the same index', () => {
  const f = feeCheck([acc('x', 'IRP', 'IRP', [{ type: 'stock', code: '426030', name: 'TIME 미국나스닥100액티브', worth: 1000000 }])]);
  assert.equal(f.cost, 8000);
  assert.equal(f.rows[0].twin.code, '379810');
  assert.equal(cheaperTwin('360200'), null);
  assert.ok(picksFor('kr').every((e) => !e.theme));
});

test('etfPlan names held products to trim and ETFs to add', () => {
  const accounts = [acc('x', 'IRP', 'IRP', [{ type: 'stock', code: '360200', name: 'ACE 미국S&P500', worth: 900 }, { type: 'cash', name: '현금', worth: 100 }])];
  const alloc = { total: 1000, kinds: [['kr', 0], ['us', 900], ['world', 0], ['bond', 0], ['cash', 100]].map(([id, amount]) => ({ id, name: id, amount, share: amount / 1000 })) };
  const rb = rebalance(alloc, { kr: 0, us: 50, bond: 40, cash: 10 }, 5);
  const p = etfPlan(rb, accounts);
  assert.equal(p.sell[0].items[0].name, 'ACE 미국S&P500');
  assert.ok(p.buy.find((b) => b.id === 'bond').picks.length > 0);
});

test('recommended mix follows the answers and the DC·IRP limit', async () => {
  const { recommendMix } = await import('../js/investplan.js');
  const dc = { id: 'x', name: '퇴직연금 DC', kind: '퇴직연금DC', holdings: [{ type: 'stock', code: '360200', name: 'ACE 미국S&P500', worth: 1000 }] };
  const a = recommendMix({ horizon: 'h30', drop: 'd30' }, [dc]);
  assert.equal(a.stock, 85); // 70% + 30% × half in 채권혼합
  assert.equal(a.t.kr + a.t.us + a.t.world + a.t.bond + a.t.cash, 100);
  const b = recommendMix({ horizon: 'h5', drop: 'd10' }, [dc]);
  assert.equal(b.stock, 20);
  assert.equal(b.t.cash, 10);
});
