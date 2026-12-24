// 투자 계좌와 같은 통장, with made-up data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { planInvestCash } from '../js/investcash.js';

const assets = [{ id: 'bank', name: '샘플통장' }];
const tx = [{ id: 't1', date: '2026-12-01', type: 'income', amount: 1000000, assetId: 'bank' }];
const now = { date: '2026-12-24', time: '14:00' };
const invest = (trades = {}) => ({
  accounts: [{ id: 'c', name: '샘플 CMA', cashInApp: true, linkedName: '샘플통장' }],
  holdings: [{ acc: 'c', name: '샘플주', code: '000001', type: 'stock', qty: 1 }, { acc: 'c', name: 'RP', type: 'cash', value: 5000 }],
  trades,
});

test('first time: one 잔액 수정 sets the bank account to the cash on record; earlier trades left alone', () => {
  const r = planInvestCash(tx, assets, invest({ '2026-12-20|1': { acc: 'c', side: 'buy', code: '000001', qty: 1, amount: 900000 } }), {}, now);
  assert.equal(r.save.length, 1);
  assert.equal(r.save[0].type, 'adjust');
  assert.equal(r.save[0].amount, 5000 - 1000000);
  assert.deepEqual(r.settings.c.seen, ['2026-12-20|1']);
});

test('later trades move the bank account; a partial fill updates its entry; nothing twice', () => {
  const setting = { c: { at: '2026-12-24', seen: [] } };
  const r = planInvestCash(tx, assets, invest({ '2026-12-26|7': { acc: 'c', side: 'buy', code: '000001', qty: 2, amount: 20000 }, '2026-12-27|8': { acc: 'c', side: 'sell', code: '000001', qty: 1, amount: 11000 } }), setting, now);
  assert.deepEqual(r.save.map((e) => e.amount), [-20000, 11000]);
  assert.match(r.save[0].memo, /샘플주 2주/);
  const tx2 = [...tx, { ...r.save[0], id: 'x' }];
  const r2 = planInvestCash(tx2, assets, invest({ '2026-12-26|7': { acc: 'c', side: 'buy', code: '000001', qty: 3, amount: 30000 } }), r.settings, now);
  assert.deepEqual(r2.save.map((e) => [e.id, e.amount]), [['x', -30000]]);
  // Deleted by hand: not made again.
  const r3 = planInvestCash(tx, assets, invest({ '2026-12-26|7': { acc: 'c', side: 'buy', code: '000001', qty: 3, amount: 30000 } }), r.settings, now);
  assert.equal(r3.save.length, 0);
});

test('a bank notification balance after the trade already counts it', () => {
  const setting = { c: { at: '2026-12-24', seen: [] } };
  const tx3 = [...tx, { id: 's', date: '2026-12-28', type: 'adjust', amount: -5, assetId: 'bank', auto: 'sms' }];
  const r = planInvestCash(tx3, assets, invest({ '2026-12-26|7': { acc: 'c', side: 'buy', code: '000001', qty: 2, amount: 20000 } }), setting, now);
  assert.equal(r.save.length, 0);
  assert.deepEqual(r.settings.c.seen, ['2026-12-26|7']);
});
