// 목표 저축, with made-up amounts only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { goalStatus, monthsTo } from '../js/goals.js';

test('months to the goal month', () => {
  assert.equal(monthsTo('2027-01-10', '2027-01'), 1);
  assert.equal(monthsTo('2027-01-10', '2027-12'), 12);
});

test('a goal follows its accounts and the pace of the last three months', () => {
  const tx = [
    { id: '1', type: 'income', amount: 1_000_000, assetId: 's', date: '2026-10-01' },
    { id: '2', type: 'transfer', amount: 500_000, assetId: 'b', toAssetId: 's', date: '2026-11-01' },
    { id: '3', type: 'transfer', amount: 500_000, assetId: 'b', toAssetId: 's', date: '2026-12-01' },
    { id: '4', type: 'income', amount: 9_000_000, assetId: 'b', date: '2026-12-01' },
  ];
  const invest = { history: { '2026-10-01': { k: 2_000_000 }, '2027-01-01': { k: 2_600_000 } } };
  const goal = { assets: ['s'], invest: ['k'], target: 10_000_000, due: '2027-06' };
  const s = goalStatus(goal, tx, invest, '2027-01-02');
  assert.equal(s.now, 4_600_000);
  assert.equal(s.left, 5_400_000);
  assert.equal(s.months, 6);
  assert.equal(s.need, 900_000);
  assert.ok(s.pace > 500_000 && s.pace < 900_000);
  assert.equal(s.late, true);
});
