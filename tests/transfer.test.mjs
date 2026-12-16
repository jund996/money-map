import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSms, isSelfName, isIncoming, learnSms } from '../js/parse.js';

const now = new Date('2026-12-16T23:55:00+09:00');
const at = { date: '2026-12-16', time: '23:50' };

test('own name, masked or not', () => {
  assert.ok(isSelfName('홍길동', ['홍길동']));
  assert.ok(isSelfName('홍*동', ['홍길동']));
  assert.ok(!isSelfName('홍길순', ['홍길동']));
  assert.ok(!isSelfName('', ['홍길동']));
});

test('deposit from my own name reads as a transfer into the account', () => {
  const txt = '입금 10,000원\n홍길동 → 입출금통장(1234)\n잔액 20,000원';
  const smsMap = new Map([['acct:입출금통장1234', 'kakao']]);
  const d = parseSms(txt, { now, at, selfNames: ['홍길동'], smsMap, partner: (dir, id) => (dir === 'in' && id === 'kakao' ? 'toss' : null) });
  assert.equal(d.type, 'transfer');
  assert.equal(d.amount, 10000);
  assert.equal(d.toAssetId, 'kakao');
  assert.equal(d.assetId, 'toss');
});

test('deposit from someone else stays income', () => {
  const d = parseSms('입금 10,000원\n김철수 → 입출금통장(1234)', { now, at, selfNames: ['홍길동'] });
  assert.equal(d.type, 'income');
  assert.ok(isIncoming('입금 10,000원\n김철수 → 입출금통장(1234)'));
});

test('a saved incoming transfer teaches which account the notification is about', () => {
  const m = learnSms([{ type: 'transfer', assetId: 'toss', toAssetId: 'kakao', sms: '입금 5,000원\n홍길동 → 입출금통장(1234)' }]);
  assert.equal(m.get('acct:입출금통장1234'), 'kakao');
});
