import test from 'node:test';
import assert from 'node:assert/strict';
import { issueText, defaultRepo } from '../js/inbox.js';
import { readMessages, parseSms } from '../js/parse.js';

test('issue becomes a marked notification the reader understands', () => {
  const t = issueText({ title: '가계부알림', body: '10,000원 출금 | 토스뱅크 홍길동', created_at: '2026-12-16T14:20:00Z' });
  assert.match(t, /^가계부알림 \d{4}-\d{2}-\d{2} \d{2}:\d{2}\n10,000원 출금/);
  const now = new Date('2026-12-16T14:30:00Z');
  const m = readMessages(t, now);
  assert.equal(m.length, 1);
  const d = parseSms(m[0].text, { now, at: m[0].at, assets: [] });
  assert.equal(d.amount, 10000);
  assert.equal(d.type, 'expense');
});

test('title is kept when it is the notification itself', () => {
  const t = issueText({ title: '입금 50,000원', body: '', created_at: '2026-12-16T14:20:00Z' });
  assert.ok(t.includes('입금 50,000원'));
});

test('repository owner comes from the pages address', () => {
  assert.equal(defaultRepo('jund996.github.io'), 'jund996/money-inbox');
  assert.equal(defaultRepo('localhost'), '');
});

test('stock trade notifications and picks stay out of the ledger inbox', async () => {
  const { isTradeIssue } = await import('../js/inbox.js');
  assert.equal(isTradeIssue({ title: '가계부알림', body: '[샘플증권] 전량체결\n종목명 : 샘플 ETF(000001)\n매매구분 : 매수\n체결수량 : 3주\n체결금액: 30,000원' }), true);
  assert.equal(isTradeIssue({ title: '가계부투자선택', body: '{}' }), true);
  assert.equal(isTradeIssue({ title: '가계부알림', body: '샘플카드 승인 12,000원 일시불' }), false);
  assert.equal(isTradeIssue({ title: 'x', labels: [{ name: 'money-done' }] }), true);
});
