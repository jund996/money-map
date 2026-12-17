import { test } from 'node:test';
import assert from 'node:assert/strict';
import { foreignAmount, parseSms, readMessages } from '../js/parse.js';

test('reads amounts in another currency', () => {
  assert.deepEqual(foreignAmount('해외승인 USD 12.99'), { cur: 'USD', amt: 12.99 });
  assert.deepEqual(foreignAmount('9.99 USD 12/17 08:00'), { cur: 'USD', amt: 9.99 });
  assert.deepEqual(foreignAmount('$1,234.50 결제'), { cur: 'USD', amt: 1234.5 });
  assert.deepEqual(foreignAmount('EUR 20.00'), { cur: 'EUR', amt: 20 });
  assert.equal(foreignAmount('4,500원 승인'), null);
});

test('a dollar card payment becomes a won draft with the rate in the memo', () => {
  const d = parseSms('[Web발신]\n테스트카드 해외승인\nUSD 12.99\n12/17 10:00 NETFLIX.COM', { fx: { USD: 1450 }, now: new Date(2026, 11, 17, 12) });
  assert.equal(d.amount, 18836);
  assert.equal(d.content, 'NETFLIX.COM');
  assert.equal(d.foreign.cur, 'USD');
  assert.match(d.memo, /USD 12\.99/);
});

test('without a rate the draft keeps an empty amount instead of being dropped', () => {
  const d = parseSms('테스트카드 해외승인 USD 12.99 12/17 10:00 NETFLIX.COM', { now: new Date(2026, 11, 17, 12) });
  assert.ok(d);
  assert.equal(d.amount, 0);
});

test('a notification in dollars is kept from the inbox text', () => {
  const m = readMessages('가계부알림 2026-12-17 17:20\n테스트카드\nUSD 12.99 해외승인\nNETFLIX.COM\n---');
  assert.equal(m.length, 1);
});
