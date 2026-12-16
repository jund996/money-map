import test from 'node:test';
import assert from 'node:assert/strict';
import { learnMerchants, parseSms } from '../js/parse.js';

const sms = (shop, n) => `[Web발신]\n현대 the Pink 승인\n홍*동\n${n}원 일시불\n12/1${n % 9} 10:00\n${shop}\n누적1,000원`;
const now = new Date('2026-12-17T01:00:00+09:00');

test('a payment service does not copy the last purchase note', () => {
  const tx = [
    { type: 'expense', sms: sms('네이버페이', 11000), content: '책', categoryId: 'c-book', ts: 1 },
    { type: 'expense', sms: sms('네이버페이', 22000), content: '부인 생일선물 귀걸이', categoryId: 'c-gift', ts: 2 },
  ];
  const d = parseSms(sms('네이버페이', 358000), { now, merchants: learnMerchants(tx) });
  assert.equal(d.content, '네이버페이');
  assert.equal(d.categoryId, null);
  assert.equal(d.shop, '네이버페이');
});

test('a shop filed the same way keeps its note and category', () => {
  const tx = [1, 2, 3].map((i) => ({ type: 'expense', sms: sms('동네빵집', 5000 + i), content: '빵', categoryId: 'c-food', ts: i }));
  const d = parseSms(sms('동네빵집', 6000), { now, merchants: learnMerchants(tx) });
  assert.equal(d.content, '빵');
  assert.equal(d.categoryId, 'c-food');
});

test('a shop filed differently lately keeps its own name', () => {
  const tx = [['빵', 1], ['케이크', 2], ['빵', 3]].map(([c, i]) => ({ type: 'expense', sms: sms('동네빵집', 5000 + i), content: c, categoryId: 'c-food', ts: i }));
  const d = parseSms(sms('동네빵집', 6000), { now, merchants: learnMerchants(tx) });
  assert.equal(d.content, '동네빵집');
  assert.equal(d.categoryId, 'c-food');
});
