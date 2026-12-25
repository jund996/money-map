// 리밸런싱 제안, with made-up amounts only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { rebalance } from '../js/rebalance.js';

const alloc = (a) => {
  const total = Object.values(a).reduce((s, v) => s + v, 0);
  const names = { kr: '국내주식', us: '미국주식', world: '기타 해외주식', bond: '채권', cash: '현금·예금' };
  return { total, kinds: Object.keys(names).map((id) => ({ id, name: names[id], amount: a[id] || 0, share: (a[id] || 0) / total })) };
};

test('flags kinds off their target and says how much to move', () => {
  const r = rebalance(alloc({ kr: 200, us: 600, bond: 200 }), { kr: 20, us: 50, bond: 30, band: 5 }, 5);
  assert.equal(r.off, true);
  assert.deepEqual(r.sell, [{ id: 'us', name: '미국주식', amount: 100 }]);
  assert.deepEqual(r.buy, [{ id: 'bond', name: '채권', amount: 100 }]);
  // Without selling: the total grows to 1,200 so 미국주식 is 50%; 국내 +40, 채권 +160.
  assert.equal(r.newMoney, 200);
  assert.deepEqual(r.fill.map((x) => [x.id, x.amount]), [['kr', 40], ['bond', 160]]);
});

test('within the band nothing is flagged', () => {
  const r = rebalance(alloc({ kr: 210, us: 490, bond: 300 }), { kr: 20, us: 50, bond: 30 }, 5);
  assert.equal(r.off, false);
  assert.deepEqual(r.sell, []);
});
