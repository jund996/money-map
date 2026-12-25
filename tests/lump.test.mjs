import test from 'node:test';
import assert from 'node:assert/strict';
import { lumpCycle, lumpStatus, lumpPast } from '../js/lump.js';

const keyOf = (d) => d.slice(0, 7);
const e = (id, amount, date, categoryId = 'gift', type = 'expense') => ({ id, type, amount, date, categoryId });

test('the cycle is 12 months from the start, rolling over each year', () => {
  assert.deepEqual([lumpCycle('2026-12', '2026-12').elapsed, lumpCycle('2026-12', '2027-03').elapsed], [1, 4]);
  const c = lumpCycle('2026-12', '2027-12');
  assert.equal(c.from, '2027-12');
  assert.equal(c.to, '2028-11');
  assert.equal(lumpCycle('2027-01', '2026-12').elapsed, 0);
});

test('lump spending: lump categories and big one-offs, not money that came back', () => {
  const tx = [e('a', 300000, '2026-12-03'), e('b', 50000, '2026-12-04', 'food'), e('c', 1280000, '2026-12-05', 'car'),
    e('d', 900000, '2026-12-06'), e('old', 700000, '2026-11-20'), e('next', 100000, '2027-01-02')];
  const out = new Map([['c', { why: 'big' }], ['d', { why: 'back' }]]);
  const s = lumpStatus({ tx, out, cats: new Set(['gift']), yearly: 15000000, start: '2026-12', nowK: '2026-12', keyOf });
  assert.equal(s.spent, 1580000);
  assert.equal(s.accrued, 1250000);
  assert.equal(s.left, -330000);
  assert.equal(s.byCat[0][0], 'car');
  const p = lumpPast({ tx, out, cats: new Set(['gift']), nowK: '2026-12', keyOf });
  assert.equal(p.sum, 700000);
});

test('an installment payment is never lump spending', async () => {
  const { isLump } = await import('../js/lump.js');
  const e = { id: 'i', type: 'expense', amount: 1490000, date: '2026-12-23', categoryId: 'trip' };
  assert.equal(isLump(e, new Set(['trip']), new Map()), true);
  assert.equal(isLump(e, new Set(['trip']), new Map(), new Set(['i'])), false);
});
