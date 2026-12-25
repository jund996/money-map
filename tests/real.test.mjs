import test from 'node:test';
import assert from 'node:assert/strict';
import { excluded } from '../js/real.js';

const tx = (id, type, amount, date, extra = {}) => ({ id, type, amount, date, categoryId: 'c', ...extra });

test('an expense paid back with the same amount is left out on both sides', () => {
  const x = excluded([tx('a', 'expense', 2000000, '2026-03-01'), tx('b', 'income', 2000000, '2026-05-10'), tx('c', 'expense', 30000, '2026-03-02')], { big: 0 });
  assert.equal(x.get('a').why, 'back');
  assert.equal(x.get('b').pairId, 'a');
  assert.ok(!x.has('c'));
});

test('no pair past 120 days, before the expense, or for small amounts', () => {
  const x = excluded([tx('a', 'expense', 500000, '2026-01-01'), tx('b', 'income', 500000, '2026-06-01'),
    tx('c', 'income', 700000, '2026-01-01'), tx('d', 'expense', 700000, '2026-02-01'),
    tx('e', 'expense', 50000, '2026-01-01'), tx('f', 'income', 50000, '2026-01-02')], { big: 0 });
  assert.equal(x.size, 0);
});

test('big one-offs are left out, but not a category that has them every month', () => {
  const list = [tx('big', 'expense', 3000000, '2026-04-01', { categoryId: 'car' })];
  for (let m = 1; m <= 7; m++) list.push(tx('rent' + m, 'expense', 1200000, `2026-0${m}-25`, { categoryId: 'rent' }));
  const x = excluded(list, { big: 1000000 });
  assert.equal(x.get('big').why, 'big');
  assert.ok(!x.has('rent1'));
  assert.ok(!excluded(list, { big: 1000000, regular: ['car'] }).has('big'));
});

test('a hand mark wins: out leaves it out, keep keeps it in', () => {
  const x = excluded([tx('a', 'expense', 30000, '2026-01-01', { real: 'out' }), tx('b', 'expense', 5000000, '2026-01-01', { real: 'keep' }),
    tx('c', 'expense', 400000, '2026-01-01', { real: 'keep' }), tx('d', 'income', 400000, '2026-01-05')]);
  assert.equal(x.get('a').why, 'mark');
  assert.ok(!x.has('b') && !x.has('c') && !x.has('d'));
});

test('an installment stays in: named as one, or the same content in two months', () => {
  const x = excluded([
    tx('car', 'expense', 20000000, '2026-10-22', { categoryId: 'car', content: '차 계약' }),
    tx('ins1', 'expense', 1490000, '2026-11-23', { categoryId: 'car', content: '자동차 할부금' }),
    tx('p1', 'expense', 1500000, '2026-10-05', { categoryId: 'x', content: '렌탈 1/24' }),
    tx('p2', 'expense', 1500000, '2026-11-05', { categoryId: 'x', content: '렌탈 2/24' }),
    tx('gift', 'expense', 1500000, '2026-11-05', { categoryId: 'g', content: '선물' }),
  ], { big: 1000000 });
  assert.equal(x.get('car').why, 'big');
  assert.equal(x.get('gift').why, 'big');
  assert.ok(!x.has('ins1') && !x.has('p1') && !x.has('p2'));
});

test('a big payment under a lender name stays in', () => {
  const x = excluded([
    tx('l1', 'expense', 1490000, '2026-12-23', { categoryId: 'car', content: '가나캐피탈' }),
    tx('l2', 'expense', 1490000, '2026-12-23', { categoryId: 'y', content: '물건' }),
  ], { big: 1000000 });
  assert.ok(!x.has('l1'));
  assert.equal(x.get('l2').why, 'big');
});

test('installments: named ones, and one saved under another name at the same amount a month apart', async () => {
  const { installments } = await import('../js/real.js');
  const catName = (id) => ({ car: '자동차' }[id] || '');
  const s = installments([
    tx('n1', 'expense', 1490000, '2026-11-23', { categoryId: 'none', content: '테스트차 할부금' }),
    tx('n2', 'expense', 1490000, '2026-12-23', { categoryId: 'car', content: '자동이체' }),
    tx('n3', 'expense', 1490000, '2026-11-25', { categoryId: 'g', content: '선물' }),
    tx('n4', 'expense', 50000, '2026-12-01', { content: '할부 수수료' }),
    tx('n5', 'expense', 700000, '2026-12-05', { content: '가나캐피탈' }),
  ], { catName });
  assert.ok(s.has('n1') && s.has('n2') && s.has('n5'));
  assert.ok(!s.has('n3'), 'two days apart is another payment');
  assert.ok(!s.has('n4'), 'small amounts stay');
  const x = excluded([tx('n2', 'expense', 1490000, '2026-12-23', { categoryId: 'car', content: '자동이체' })], { big: 1000000, inst: new Set(['n2']) });
  assert.ok(!x.has('n2'));
});
