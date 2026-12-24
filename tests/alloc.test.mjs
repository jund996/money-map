// 자산 배분, with made-up holdings only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { splitOf, allocation, leanNote } from '../js/alloc.js';

test('mixed funds split by the ratio in their name', () => {
  assert.deepEqual(splitOf({ name: '샘플 미국배당미국채혼합50', type: 'stock' }).parts, { us: 0.5, bond: 0.5 });
  assert.deepEqual(splitOf({ name: '샘플 TRF3070', type: 'stock' }).parts, { world: 0.3, bond: 0.7 });
  assert.deepEqual(splitOf({ name: '샘플 국내채권혼합', type: 'stock' }).parts, { kr: 0.3, bond: 0.7 });
  assert.deepEqual(splitOf({ name: '샘플 미국달러단기채권액티브', type: 'stock' }).parts, { bond: 1 });
  assert.deepEqual(splitOf({ name: '샘플 CD금리액티브', type: 'stock' }).parts, { cash: 1 });
  assert.deepEqual(splitOf({ name: '샘플 200', type: 'stock' }).parts, { kr: 1 });
  assert.deepEqual(splitOf({ name: '샘플 미국S&P500', type: 'stock' }).parts, { us: 1 });
  assert.deepEqual(splitOf({ name: 'ABC', type: 'stock', currency: 'USD' }).parts, { us: 1 });
  assert.deepEqual(splitOf({ name: '현금', type: 'cash' }).parts, { cash: 1 });
});

test('allocation adds holdings and balances', () => {
  const a = allocation([
    { name: '샘플 미국S&P500', type: 'stock', worth: 600 },
    { name: '샘플 채권혼합50', type: 'stock', worth: 200 },
    { name: '현금', type: 'cash', worth: 100 },
  ], [{ name: '샘플 통장', amount: 100 }, { name: '빚', amount: -50 }]);
  assert.equal(a.total, 1000);
  const by = Object.fromEntries(a.kinds.map((k) => [k.id, k.amount]));
  assert.deepEqual(by, { kr: 100, us: 600, world: 0, bond: 100, cash: 200 });
  assert.equal(a.mixed.length, 1);
  assert.match(leanNote(a), /미국주식이 60%/);
});
