// 배당 예상, with made-up holdings only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { divPlan } from '../js/divs.js';

test('shares held times a year of payouts, spread over pay months', () => {
  const accounts = [{ id: 'a', name: '샘플', holdings: [
    { name: '월배당 샘플', code: '000001', type: 'stock', qty: 10 },
    { name: '분기 샘플', code: 'ABC', type: 'stock', qty: 2, currency: 'USD' },
    { name: '모르는 샘플', code: '000003', type: 'stock', qty: 1 },
    { name: '현금', type: 'cash', value: 5 },
  ] }];
  const divs = { '000001': { perYear: 600, freq: 12, months: [11, 12], cur: 'KRW' }, ABC: { perYear: 1, freq: 4, months: [3, 6, 9, 12], cur: 'USD' }, '000003': { none: true } };
  const p = divPlan(accounts, divs, { USD: 1400 });
  assert.equal(p.total, 6000 + 2800);
  assert.equal(p.byMonth[0], 500);
  assert.equal(p.byMonth[1], 500);
  assert.equal(p.byMonth[2], 1200);
  assert.equal(p.byMonth[11], 1200);
  assert.deepEqual(p.unknown, ['모르는 샘플']);
});
