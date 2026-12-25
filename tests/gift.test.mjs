// 증여 한도, with made-up amounts only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { giftStatus, windowEnd } from '../js/gift.js';

test('10-year window', () => {
  assert.equal(windowEnd('2024-03-15'), '2034-03-14');
});

test('starting amount plus transfers into the child\'s account, marked entries and investment contributions', () => {
  const g = { before: 5_000_000, asOf: '2026-12-25', start: '2024-03-15', assets: ['kid'] };
  const tx = [
    { id: '1', type: 'transfer', amount: 1_000_000, assetId: 'b', toAssetId: 'kid', date: '2026-12-20' },
    { id: '2', type: 'transfer', amount: 300_000, assetId: 'b', toAssetId: 'kid', date: '2027-01-02' },
    { id: '3', type: 'expense', amount: 200_000, assetId: 'b', content: '세뱃돈', memo: '증여', date: '2027-02-01' },
    { id: '4', type: 'expense', amount: 9_000, assetId: 'b', content: '점심', date: '2027-02-01' },
  ];
  const invest = { contrib: { 2027: { k: { '2027-03-01': 500_000 } } } };
  const s = giftStatus(g, tx, invest, ['k'], '2027-03-02');
  assert.equal(s.used, 6_000_000);
  assert.equal(s.left, 14_000_000);
  assert.equal(s.end, '2034-03-14');
  assert.equal(s.gifts.length, 3);
});
