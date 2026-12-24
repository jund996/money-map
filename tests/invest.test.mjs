// 투자 평가액, with made-up holdings only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readBody, holdingValue, investSummary, investAt } from '../js/invest.js';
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
});

test('summary totals and change against the day before the last', () => {
  const s = investSummary(readBody(body));
  assert.equal(s.total, 125000 + 2500000);
  assert.equal(s.accounts[0].value, 125000);
  assert.equal(s.accounts[0].change, 5000);
  assert.equal(s.change, 5000);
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
  const pts = netSeries(tx, assets, '2026-12-23', 3, data);
  assert.deepEqual(pts.map((p) => p.net), [1000, 2501000, 2626000]);
  assert.equal(pts[2].invest, 2625000);
  assert.deepEqual(netSeries(tx, assets, '2026-12-23', 3).map((p) => p.net), [1000, 1000, 1000]);
});
