import test from 'node:test';
import assert from 'node:assert/strict';
import { isNotice, parseSms, readMessages } from '../js/parse.js';

const now = new Date('2026-12-23T18:00:00+09:00');
const PENSION = '+82 1588-0000\n[Web발신]\n[미래에셋증권] 연금납입내역발송\n\n홍*동고객님, 안녕하세요.\n미래에셋증권을 이용해주셔서 감사드립니다.\n\n올해 고객님의 연금 납입내역을 안내드립니다.\n납입금액과 세액공제 한도를 확인하시어 연말정산에 참고해 주세요.\n\n■ 미래에셋증권 연금납입내역(전일기준)\n-연금저축: 1,000,000원 \n-IRP: 500,000 원 \n-총 납입금액(연금저축+IRP): 1,500,000원';
const NOTICES = [
  PENSION,
  '납부 예정\n오늘 신한카드에서 800,000원 출금할 예정이에요. 토스뱅크 통장 (5678)에서 출금돼요.',
  '산타 선물도착(토스뱅크)\n(광고) 최소 100원이 들어있어요.',
  '+82 80-000-0000\n[Web발신]\n(광고)GS25\n▶선물: GS25 1,250원 쿠폰\n - GS Pay 3천원 이상 결제 시 사용 가능\n무료수신거부 0800000000',
  '[Web발신]\n[법인] MY COMPANY 상품설명서 개정 안내\n연회비 10,000원 변경 내용을 안내 드리니 참고해 주시기 바랍니다.',
];
const PAYMENTS = [
  '현대카드\n[Web발신]\n현대 카드 승인\n홍*동\n4,000원 일시불\n12/01 12:00\n백화점\n누적1,000,000원',
  '입금 10,000원\n홍길동 → 입출금통장(1234)\n잔액 60,000원',
  '12,000원 출금\n내 토스뱅크 통장 → (주)카카오페이(카카오페이)',
  '우리WON뱅킹 입출금알림\n[입금] 급여         3,000,000원 1002-000-000***계좌 잔액 3,000,000원 12/21 10:25:15',
  '20,000원 결제\n페이스페이 (카드, 일시불) · 꽃가게',
  '[신한은행] 출금 안내\n50,000원 출금되었습니다\n관리비',
];

test('ads, planned payments and information messages make no draft', () => {
  for (const t of NOTICES) {
    assert.ok(isNotice(t), t.slice(0, 30));
    assert.equal(parseSms(t, { now }), null, t.slice(0, 30));
  }
  // Through the inbox path too: the pension summary is not read as 1,000,000원 coming in.
  const m = readMessages(`가계부알림 2026-12-23 17:18\n${PENSION}\n---`, now);
  assert.ok(m.every((x) => parseSms(x.text, { now }) === null));
});

test('real payments and transfers still come through', () => {
  for (const t of PAYMENTS) {
    assert.ok(!isNotice(t), t.slice(0, 30));
    const d = parseSms(t, { now });
    assert.ok(d && d.amount > 0, t.slice(0, 30));
  }
});
