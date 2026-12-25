// 카드 결제 예정, with made-up amounts only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cardPlan, nextDue } from '../js/cardplan.js';
import { balances } from '../js/calc.js';

test('next due date', () => {
  assert.equal(nextDue('2027-01-31', 31), '2027-02-28');
  assert.equal(nextDue('2027-12-14', 14), '2028-01-14');
});

test('closed bill and open spending, checked against the bank account', () => {
  const cards = [{ id: 'c', name: '샘플카드', card: { payDay: 14, closeDay: 1, linkedAssetId: 'b' } }];
  const tx = [
    { id: '1', type: 'income', amount: 300_000, assetId: 'b', date: '2027-01-01' },
    { id: '2', type: 'expense', amount: 500_000, assetId: 'c', date: '2027-01-20' },
    { id: '3', type: 'expense', amount: 70_000, assetId: 'c', date: '2027-02-03' },
  ];
  const p = cardPlan(cards, tx, '2027-02-05', balances(tx), () => '통장');
  assert.equal(p.rows[0].due, 500_000);
  assert.equal(p.rows[0].dueDate, '2027-02-14');
  assert.equal(p.rows[0].open, 70_000);
  assert.equal(p.rows[0].openDate, '2027-03-14');
  assert.equal(p.banks[0].short, 200_000);
  // Paid on the 14th: nothing due, the open part stays.
  const paid = [...tx, { id: '4', type: 'transfer', amount: 500_000, assetId: 'b', toAssetId: 'c', date: '2027-02-14' }];
  const q = cardPlan(cards, paid, '2027-02-15', balances(paid));
  assert.equal(q.total, 0);
  assert.equal(q.open, 70_000);
});
