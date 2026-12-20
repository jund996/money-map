import 'fake-indexeddb/auto';
import test from 'node:test';
import assert from 'node:assert/strict';
import { smsBalance, smsBalances, balanceAfter, netSeries } from '../js/networth.js';
import * as store from '../js/store.js';
import { state } from '../js/store.js';

const OUT = '출금 10,000원\n입출금통장(9892) → 토뱅 홍길동\n잔액 20,991원';
const IN = '입금 10,000원\n홍길동 → 입출금통장(9892)\n잔액 30,991원';
const CARD = '[Web발신]\n현대 the Pink 승인\n홍*동\n5,500원 일시불\n12/20 18:37\n현대아울렛스페이\n누적3,192,348원';

test('balance read from bank notifications, not from card running totals', () => {
  assert.equal(smsBalance(OUT), 20991);
  assert.equal(smsBalance('잔액: 1,000,000원'), 1000000);
  assert.equal(smsBalance(CARD), null);
  assert.equal(smsBalance('66,750원 출금\n내 토스뱅크 통장 → 카카오페이'), null);
});

test('a transfer notification speaks for the account it names', () => {
  const t = { type: 'transfer', assetId: 'a', toAssetId: 'b', sms: OUT, sms2: '입금 10,000원\n홍길동 → 저축통장(1111)\n잔액 50,000원' };
  assert.deepEqual(smsBalances(t).map((x) => [x.field, x.assetId, x.balance]), [['sms', 'a', 20991], ['sms2', 'b', 50000]]);
});

test('balance right after an entry leaves out later entries', () => {
  const tx = [
    { id: '1', type: 'income', amount: 100, assetId: 'a', date: '2026-12-01', time: '10:00' },
    { id: '2', type: 'expense', amount: 30, assetId: 'a', date: '2026-12-02', time: '10:00' },
    { id: '3', type: 'expense', amount: 5, assetId: 'a', date: '2026-12-03', time: '10:00' },
  ];
  assert.equal(balanceAfter(tx, 'a', tx[1]), 70);
});

test('month-end net worth follows balances and skips deleted assets', () => {
  const assets = [{ id: 'a', status: 'active' }, { id: 'c', status: 'active' }, { id: 'z', status: 'archived' }];
  const tx = [
    { id: '1', type: 'income', amount: 1000, assetId: 'a', date: '2026-10-05' },
    { id: '2', type: 'expense', amount: 300, assetId: 'c', date: '2026-11-10' },
    { id: '3', type: 'income', amount: 999, assetId: 'z', date: '2026-11-10' },
    { id: '4', type: 'expense', amount: 100, assetId: 'a', date: '2026-12-25' },
  ];
  const s = netSeries(tx, assets, '2026-12-20', 3);
  assert.deepEqual(s.map((p) => [p.key, p.end, p.net, p.debts]), [
    ['2026-10', '2026-10-31', 1000, 0], ['2026-11', '2026-11-30', 700, -300], ['2026-12', '2026-12-20', 700, -300],
  ]);
});

test('saving a bank notification sets the account balance, and saving again or deleting keeps it tidy', async () => {
  await store.load();
  // Cash never gets a bank notification, so an entry filed under it changes nothing.
  await store.saveTx({ type: 'expense', amount: 10000, assetId: state.assets[0].id, date: '2026-12-16', time: '23:15', sms: OUT });
  assert.equal(state.tx.filter((x) => x.auto === 'sms').length, 0);
  const bank = await store.saveItem('assets', { name: '입출금통장', groupId: state.groups[1].id, order: 1, status: 'active' });
  await store.saveTx({ type: 'income', amount: 5000, assetId: bank.id, date: '2026-12-01', time: '09:00', content: '처음' });
  // The app says 5,000 - 10,000 = -5,000; the bank says 20,991 is left.
  const e = await store.saveTx({ type: 'expense', amount: 10000, assetId: bank.id, date: '2026-12-16', time: '23:15', content: '보냄', sms: OUT });
  let fix = state.tx.filter((x) => x.auto === 'sms');
  assert.equal(fix.length, 1);
  assert.equal(fix[0].amount, 25991);
  assert.equal(fix[0].fromId, e.id);
  assert.equal(store.derived().balances.get(bank.id), 20991);
  assert.equal(store.takeSynced()[0].balance, 20991);
  // A later payment stays after the fix.
  await store.saveTx({ type: 'expense', amount: 991, assetId: bank.id, date: '2026-12-17', time: '10:00', content: '커피' });
  assert.equal(store.derived().balances.get(bank.id), 20000);
  // Fixing the amount of the notification entry updates the same fix.
  await store.saveTx({ ...state.tx.find((x) => x.id === e.id), amount: 9000 });
  fix = state.tx.filter((x) => x.auto === 'sms');
  assert.equal(fix.length, 1);
  assert.equal(fix[0].amount, 24991);
  await store.deleteTx(e.id);
  assert.equal(state.tx.filter((x) => x.auto === 'sms').length, 0);
  // Switched off: nothing changes.
  await store.saveSettings({ smsBalance: false });
  await store.saveTx({ type: 'expense', amount: 10000, assetId: bank.id, date: '2026-12-18', time: '10:00', sms: OUT });
  assert.equal(state.tx.filter((x) => x.auto === 'sms').length, 0);
});
