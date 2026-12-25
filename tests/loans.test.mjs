// 부채 상환, with made-up amounts only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loanRows, planLoans, payoff, paysLoan } from '../js/loans.js';

const pay = (id, date, amount, extra = {}) => ({ id, type: 'expense', amount, date, content: '샘플캐피탈', assetId: 'bank', ...extra });

test('each payment splits into interest and principal', () => {
  const loan = { id: 'L', name: '샘플 할부', assetId: 'debt', match: 't:샘플캐피탈', method: 'equal', rate: 6, start: { date: '2027-01-31', balance: 10_000_000 } };
  const tx = [pay('p0', '2027-01-20', 300_000), pay('p1', '2027-02-23', 300_000), pay('p2', '2027-03-23', 300_000), pay('x', '2027-03-01', 5000, { content: '점심' })];
  const { rows, balance } = loanRows(loan, tx);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].interest, 50_000);
  assert.equal(rows[0].principal, 250_000);
  assert.equal(rows[1].interest, Math.round(9_750_000 * 0.005));
  assert.equal(balance, 10_000_000 - 250_000 - (300_000 - 48_750));
  const plan = planLoans(tx, [loan]);
  assert.equal(plan.save.length, 2);
  assert.equal(plan.save[0].amount, 250_000);
  assert.equal(plan.save[0].auto, 'loan');
  // Run again with the entries in place: nothing to do.
  const tx2 = [...tx, ...plan.save.map((e, i) => ({ ...e, id: 'a' + i }))];
  assert.deepEqual(planLoans(tx2, [loan]), { save: [], remove: [] });
  // The payment is deleted: its fix goes too.
  const tx3 = tx2.filter((e) => e.id !== 'p2');
  assert.deepEqual(planLoans(tx3, [loan]).remove, ['a1']);
});

test('interest-only loan leaves the balance; a transfer into the loan account takes the interest back out', () => {
  const bullet = { id: 'B', name: '샘플 대출', assetId: 'debt', match: 'c:int', method: 'bullet', rate: 4, start: { date: '2027-01-01', balance: 100_000_000 } };
  const tx = [pay('i1', '2027-01-16', 333_333, { categoryId: 'int', content: '은행' })];
  assert.equal(loanRows(bullet, tx).balance, 100_000_000);
  assert.deepEqual(planLoans(tx, [bullet]).save, []);
  const viaT = { id: 'T', name: '샘플 대출', assetId: 'debt', match: 'l:debt', method: 'equal', rate: 12, start: { date: '2027-01-01', balance: 1_000_000 } };
  const t = [{ id: 't1', type: 'transfer', amount: 110_000, assetId: 'bank', toAssetId: 'debt', date: '2027-02-01' }];
  assert.equal(paysLoan(viaT, t[0]), true);
  const s = planLoans(t, [viaT]).save;
  assert.equal(s[0].amount, -10_000);
});

test('payoff month', () => {
  const loan = { method: 'equal', rate: 0 };
  assert.equal(payoff(loan, 1_000_000, 300_000, '2027-01-10').months, 4);
  assert.equal(payoff(loan, 1_000_000, 300_000, '2027-01-10').end, '2027-05');
  assert.equal(payoff({ method: 'equal', rate: 6 }, 10_000_000, 300_000, '2027-01-10').months, 37);
  assert.equal(payoff({ method: 'bullet', rate: 4, endDate: '2030-06' }, 1, 1, '2027-01-10').end, '2030-06');
});
