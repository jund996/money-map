// 투자 평가액, with made-up holdings only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readBody, holdingValue, investSummary, investAt, countedIds, profit, profitOf } from '../js/invest.js';
import { netSeries } from '../js/networth.js';

const data = {
  v: 1, asOf: '2026-12-10',
  accounts: [{ id: 'p1', name: '샘플 연금저축', cost: 1000000 }, { id: 'p2', name: '샘플 IRP' }],
  holdings: [
    { acc: 'p1', name: '샘플 ETF 하나', code: '000001', type: 'stock', qty: 10, price: 12000 },
    { acc: 'p1', name: '현금', type: 'cash', value: 5000 },
    { acc: 'p2', name: '샘플 펀드', type: 'fund', qty: 2000000, nav: 1100 },
    { acc: 'p2', name: '샘플 예금', type: 'cash', value: 300000 },
  ],
  history: { '2026-11-30': { p1: 100000, p2: 2400000 }, '2026-12-22': { p1: 120000, p2: 2500000 }, '2026-12-23': { p1: 125000, p2: 2500000 } },
};
const body = `설명\n\n\`\`\`json\n${JSON.stringify(data)}\n\`\`\`\n`;

test('reads the data block and nothing else', () => {
  assert.equal(readBody(body).accounts.length, 2);
  assert.equal(readBody('no block'), null);
  assert.equal(readBody('```json\n{bad\n```'), null);
});

test('values: stock by price, fund by 기준가 per 1000좌, cash by value', () => {
  assert.equal(holdingValue(data.holdings[0]), 120000);
  assert.equal(holdingValue(data.holdings[2]), 2200000);
  assert.equal(holdingValue(data.holdings[3]), 300000);
  assert.equal(holdingValue({ type: 'stock', qty: 3, value: 999 }), 999);
  // US shares: price in dollars times the rate; without a rate the last won value stays.
  assert.equal(holdingValue({ type: 'stock', currency: 'USD', qty: 2, price: 100.5, value: 1 }, { USD: 1400 }), 281400);
  assert.equal(holdingValue({ type: 'stock', currency: 'USD', qty: 2, price: 100.5, value: 7 }, {}), 7);
});

test('the daughter\'s accounts stay out of totals and net worth unless switched on', () => {
  const d = { ...data, accounts: [{ id: 'p1', name: '샘플 연금저축' }, { id: 'p2', name: '샘플 주식', owner: 'daughter' }] };
  const s = investSummary(d);
  assert.equal(s.accounts[1].owner, 'daughter');
  assert.equal(s.sum(countedIds(d)), 125000);
  assert.equal(s.sum(countedIds(d, true)), 2625000);
  assert.equal(investAt(d, '2026-12-23', countedIds(d)), 125000);
  const assets = [{ id: 'a', name: '통장' }];
  assert.equal(netSeries([], assets, '2026-12-23', 1, d)[0].net, 125000);
  assert.equal(netSeries([], assets, '2026-12-23', 1, d, true)[0].net, 2625000);
});

test('summary totals and change against the day before the last', () => {
  const s = investSummary(readBody(body));
  assert.equal(s.total, 125000 + 2500000);
  assert.equal(s.accounts[0].value, 125000);
  assert.equal(s.accounts[0].change, 5000);
  assert.equal(s.asOf, '2026-12-23');
  assert.equal(s.since, '2026-12-10');
});

test('value at a date uses the last record on or before it, and nothing before the first', () => {
  assert.equal(investAt(data, '2026-10-31'), 0);
  assert.equal(investAt(data, '2026-11-30'), 2500000);
  assert.equal(investAt(data, '2026-12-22'), 2620000);
  assert.equal(investAt(null, '2026-12-22'), 0);
});

test('net worth adds the investment value from the month it starts', () => {
  const assets = [{ id: 'a', name: '통장' }];
  const tx = [{ id: 't', type: 'income', amount: 1000, assetId: 'a', date: '2026-10-05' }];
  const pts = netSeries(tx, assets, '2026-12-23', 3, data, true);
  assert.deepEqual(pts.map((p) => p.net), [1000, 2501000, 2626000]);
  assert.equal(pts[2].invest, 2625000);
  assert.deepEqual(netSeries(tx, assets, '2026-12-23', 3).map((p) => p.net), [1000, 1000, 1000]);
});

test('수익률 against 매입금액, leaving cash without a 매입금액 out', () => {
  const d = { accounts: [{ id: 'x', name: '샘플' }, { id: 'y', name: '샘플2', owner: 'daughter' }], holdings: [
    { acc: 'x', name: 'A', type: 'stock', code: '000001', qty: 10, price: 1500, cost: 10000 },
    { acc: 'x', name: '현금', type: 'cash', value: 5000 },
    { acc: 'y', name: 'B', type: 'stock', code: '000002', qty: 1, price: 800, cost: 1000 },
  ] };
  const s = investSummary(d);
  assert.equal(s.accounts[0].holdings[0].pl, 5000);
  assert.equal(s.accounts[0].holdings[0].rate, 50);
  assert.equal(s.accounts[0].holdings[1].rate, null);
  assert.equal(s.accounts[0].rate, 50);
  assert.equal(s.accounts[0].value, 20000);
  const all = profitOf(s.accounts);
  assert.equal(all.pl, 4800);
  assert.equal(Math.round(all.rate * 100) / 100, 43.64);
  assert.deepEqual(profit(100, 0), { worth: 100, cost: 0, pl: null, rate: null });
});

test('an account with 원금 shows 수익률 against it, holdings stay against 매입금액', () => {
  const d = {
    accounts: [{ id: 'a', name: '샘플 연금', principal: 100000 }, { id: 'b', name: '샘플 IRP' }],
    holdings: [
      { acc: 'a', name: '샘플 ETF', code: '000001', type: 'stock', qty: 10, price: 15000, cost: 120000 },
      { acc: 'a', name: '현금', type: 'cash', value: 10000 },
      { acc: 'b', name: '샘플 ETF', code: '000001', type: 'stock', qty: 1, price: 15000, cost: 10000 },
    ],
  };
  const s = investSummary(d);
  const [a, b] = s.accounts;
  assert.equal(a.basis, 'principal');
  assert.equal(a.pl, 60000);
  assert.equal(Math.round(a.rate), 60);
  assert.equal(a.holdings[0].pl, 30000);
  assert.equal(b.basis, 'cost');
  assert.equal(b.pl, 5000);
  assert.equal(profitOf(s.accounts).cost, 110000);
});

test('cash kept in an app bank account is shown but not added; 수익률 still uses all of it', () => {
  const d = {
    accounts: [{ id: 'c', name: '샘플 CMA', principal: 200, cashInApp: true, linkedName: '샘플통장' }],
    holdings: [{ acc: 'c', name: '샘플주', code: '000001', type: 'stock', qty: 1, price: 100 }, { acc: 'c', name: 'RP', type: 'cash', value: 50 }],
  };
  const s = investSummary(d);
  assert.equal(s.accounts[0].value, 100);
  assert.equal(s.accounts[0].pl, -50);
  assert.equal(s.total, 100);
});
