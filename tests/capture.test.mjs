import test from 'node:test';
import assert from 'node:assert/strict';
import { readMessages, parseSms, looksLikeShot, whenOf } from '../js/parse.js';

const now = new Date(2026, 11, 16, 20, 50);
const read = (t) => readMessages(t, now).map((m) => parseSms(m.text, { now, at: m.at })).filter(Boolean);

test('notification screenshot text becomes one draft per money notification', () => {
  const t = ['가계부캡처', '20:49', '5G', '토스 지금', '10,000원 출금', '홍길동님에게 보냈어요',
    '카카오뱅크', '5분 전', '입금 50,000원', '김철수 → 내 입출금통장(1234)',
    '캘린더 지금', '회의 8시', '토스 어제', '이영희님이 30,000원을 보냈어요'].join('\n');
  const d = read(t);
  assert.equal(d.length, 3);
  assert.deepEqual(d.map((x) => [x.type, x.amount, x.content]), [
    ['expense', 10000, '홍길동'], ['income', 50000, '김철수'], ['income', 30000, '이영희']]);
  assert.equal(d[1].time, '20:45');
  assert.equal(d[2].date, '2026-12-15');
  assert.ok(!d[0].sms.includes('지금'), 'stored text has no clock word, so a second capture matches it');
});

test('card push with a shop after a bar, and a dot read in place of a comma', () => {
  const d = read('가계부캡처\n토스뱅크 1시간 전\n체크카드 결제 4.500원 | 스타벅스');
  assert.equal(d.length, 1);
  assert.deepEqual([d[0].type, d[0].amount, d[0].content, d[0].time], ['expense', 4500, '스타벅스', '19:50']);
});

test('a text message notification inside a capture keeps its own date', () => {
  const d = read('메시지 오후 7:12\n[Web발신]\n테스트카드(1234)승인\n12,300원 일시불\n12/16 19:11 김밥가게\n누적 1,234,000원');
  assert.equal(d.length, 1);
  assert.deepEqual([d[0].amount, d[0].content, d[0].time], [12300, '김밥가게', '19:11']);
});

test('plain copied messages are not treated as captures', () => {
  assert.equal(looksLikeShot('[Web발신]\n테스트카드 승인\n3,000원\n12/14 09:00 커피'), false);
  assert.equal(looksLikeShot('토스 지금\n10,000원 출금'), true);
  assert.equal(whenOf('오후 11:30', now).date, '2026-12-15');
});
