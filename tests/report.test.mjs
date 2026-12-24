// 월간 리포트, with made-up entries only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { monthReport, investMonth, reportMonth, shiftYm } from '../js/report.js';

const assets = [{ id: 'bank', name: '샘플 통장' }];
const tx = [
  { id: '1', date: '2026-10-05', type: 'income', amount: 3000000, assetId: 'bank' },
  { id: '2', date: '2026-10-10', type: 'expense', amount: 500000, assetId: 'bank', categoryId: 'food' },
  { id: '3', date: '2026-11-05', type: 'income', amount: 3000000, assetId: 'bank' },
  { id: '4', date: '2026-11-08', type: 'expense', amount: 700000, assetId: 'bank', categoryId: 'food' },
  { id: '5', date: '2026-11-20', type: 'expense', amount: 300000, assetId: 'bank', categoryId: 'home' },
  { id: '6', date: '2026-11-21', type: 'transfer', amount: 100000, assetId: 'bank', toAssetId: 'x' },
];
const invest = {
  accounts: [{ id: 'p', name: '샘플 연금' }, { id: 'k', name: '샘플 딸', owner: 'daughter' }],
  holdings: [],
  history: { '2026-10-31': { p: 1000000, k: 50 }, '2026-11-15': { p: 1050000, k: 60 }, '2026-11-30': { p: 1300000, k: 70 } },
  plHist: { '2026-10-31': { p: 100000 }, '2026-11-30': { p: 200000 } },
};

test('months', () => {
  assert.equal(reportMonth('2027-01-01'), '2026-12');
  assert.equal(shiftYm('2026-01', -1), '2025-12');
});

test('spending, income and categories against last month', () => {
  const r = monthReport({ tx, assets, invest: null, ym: '2026-11', today: '2026-12-01' });
  assert.equal(r.expense, 1000000); assert.equal(r.income, 3000000); assert.equal(r.prevExpense, 500000);
  assert.equal(r.cats[0].categoryId, 'food'); assert.equal(r.cats[0].prev, 500000);
  assert.equal(r.net.change, 2000000 - 100000);
});

test('investment: value change, and 평가손익 change apart from money put in; daughter left out', () => {
  const v = investMonth(invest, '2026-11');
  assert.equal(v.start, 1000000); assert.equal(v.end, 1300000); assert.equal(v.change, 300000);
  assert.equal(v.pl.change, 100000);
  assert.equal(v.partial, false);
  const first = investMonth({ ...invest, history: { '2026-11-15': { p: 10 }, '2026-11-30': { p: 30 } }, plHist: {} }, '2026-11');
  assert.equal(first.partial, true); assert.equal(first.change, 20); assert.equal(first.pl, null);
  assert.equal(investMonth(invest, '2026-09'), null);
});
