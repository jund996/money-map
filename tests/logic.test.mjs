// Tests that need no private data: parsing, sums, periods, backup files.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseQuick, parseSms, splitMessages, learnMerchants } from '../js/parse.js';
import { balances, assetTotals, totals, categoryBreakdown } from '../js/calc.js';
import { periodRange, periodOf, parseAmount, won } from '../js/util.js';
import { makeBackup, readBackup, makeCsv } from '../js/backup.js';

test('quick entry', () => {
  assert.deepEqual(parseQuick('점심 9,000원'), { type: 'expense', amount: 9000, content: '점심' });
  assert.deepEqual(parseQuick('+월급 3000000'), { type: 'income', amount: 3000000, content: '월급' });
  assert.equal(parseQuick('택시 1.2만').amount, 12000);
  assert.equal(parseQuick('메모만'), null);
});

test('amounts and money format', () => {
  assert.equal(parseAmount('12,300원'), 12300);
  assert.equal(parseAmount('3천'), 3000);
  assert.equal(won(-0.4), '0');
  assert.equal(won(1234567.6), '1,234,568');
});

test('month periods with a custom start day', () => {
  assert.deepEqual(periodRange(2026, 12, 1), { start: '2026-12-01', end: '2026-12-31' });
  assert.deepEqual(periodRange(2026, 1, 25), { start: '2025-12-25', end: '2026-01-24' });
  assert.deepEqual(periodOf('2026-12-26', 25), { year: 2027, month: 1 });
});

const now = new Date('2026-12-14T15:00:00+09:00');
test('card message on one line with a running total', () => {
  const p = parseSms('[Web발신] 테스트카드(1234)승인 홍*동 12,300원 일시불 12/14 12:30 김밥가게 누적1,234,000원', { now });
  assert.equal(p.amount, 12300);
  assert.equal(p.content, '김밥가게');
  assert.equal(p.date, '2026-12-14');
  assert.equal(p.time, '12:30');
  assert.equal(p.type, 'expense');
});

test('card message over several lines, cancel and deposit', () => {
  const c = parseSms('[Web발신]\n테스트카드 취소\n5,000원\n12/13 09:10 빵집', { now });
  assert.equal(c.amount, -5000);
  const d = parseSms('[Web발신]\n테스트은행 입금 250,000원\n12/10 10:00 홍길동\n잔액 1,000,000원', { now });
  assert.equal(d.type, 'income');
  assert.equal(d.amount, 250000);
});

test('message from December read in January belongs to last year', () => {
  const p = parseSms('테스트카드 승인 1,000원 12/31 23:59 편의점', { now: new Date('2027-01-02T10:00:00+09:00') });
  assert.equal(p.date, '2026-12-31');
});

test('splitting a pasted list or the shortcut file', () => {
  assert.equal(splitMessages('a 1원\n---\nb 2원\n---\n').length, 2);
  assert.equal(splitMessages('[Web발신]\nx 1원\n[Web발신]\ny 2원').length, 2);
});

test('learns how a shop is usually filed', () => {
  const sms = '테스트카드 승인 4,500원 12/01 08:00 스타커피';
  const m = learnMerchants([
    { type: 'expense', sms, content: '커피', categoryId: 'c1', ts: 1 },
    { type: 'expense', sms, content: '아침 커피', categoryId: 'c2', ts: 2 },
  ]);
  const p = parseSms(sms.replace('12/01', '12/14'), { now, merchants: m });
  // Two different notes lately: keep the shop's own name, take the latest category.
  assert.equal(p.content, '스타커피');
  assert.equal(p.categoryId, 'c2');
});

test('balances, totals and transfers', () => {
  const tx = [
    { type: 'income', amount: 1000, assetId: 'bank', categoryId: 'pay' },
    { type: 'expense', amount: 300, assetId: 'card', categoryId: 'food' },
    { type: 'transfer', amount: 300, assetId: 'bank', toAssetId: 'card' },
    { type: 'adjust', amount: -50, assetId: 'bank' },
  ];
  const b = balances(tx);
  assert.equal(b.get('bank'), 650);
  assert.equal(b.get('card'), 0);
  assert.deepEqual(totals(tx), { income: 1000, expense: 300, net: 700 });
  // Hidden (숨기기) and archived assets stay out of totals.
  const t = assetTotals([{ id: 'bank' }, { id: 'hid', status: 'hidden' }, { id: 'old', status: 'archived' }], new Map([['bank', 650], ['hid', 99], ['old', -9]]));
  assert.deepEqual(t, { assets: 650, liabilities: 0, net: 650 });
  assert.equal(categoryBreakdown(tx, 'expense').rows[0].pct, 100);
});

test('backup round trip and CSV', () => {
  const snap = { tx: [{ id: '1', type: 'expense', amount: 10, date: '2026-12-14', content: 'a,"b"' }], assets: [], groups: [], categories: [], tags: [], recurring: [], budgets: [], settings: {} };
  const back = readBackup(JSON.stringify(makeBackup(snap)));
  assert.equal(back.tx[0].content, 'a,"b"');
  assert.throws(() => readBackup('{"kind":"other"}'));
  const csv = makeCsv(snap.tx, { asset: () => '현금', cat: () => '식비' });
  assert.ok(csv.includes('"a,""b"""'));
});

test('a regular payment that went out last month but not yet this month is in the month-end forecast', async () => {
  const { steadyDue, pace, monthlyExpense, history } = await import('../js/coach.js');
  const tx = [
    { id: 'a', type: 'expense', amount: 1490000, date: '2026-11-23', categoryId: 'car', content: '자동차 할부금' },
    { id: 'b', type: 'expense', amount: 300000, date: '2026-12-02', categoryId: 'food', content: '장보기' },
  ];
  const due = steadyDue({ tx, year: 2026, month: 12, startDay: 1, today: '2026-12-16' });
  assert.equal(due.length, 1);
  assert.equal(due[0].day, 23);
  const paid = steadyDue({ tx: [...tx, { id: 'c', type: 'expense', amount: 1490000, date: '2026-12-23', categoryId: 'car', content: '자동차 할부금' }], year: 2026, month: 12, startDay: 1, today: '2026-12-24' });
  assert.equal(paid.length, 0);
  const mx = monthlyExpense(tx, 1);
  const h = history(mx, 2026, 12, '2026-12');
  const budgets = [{ categoryId: null, amount: 3500000 }];
  const p0 = pace({ mx, h, year: 2026, month: 12, startDay: 1, today: '2026-12-16', budgets, fixed: new Set(), tx });
  const p1 = pace({ mx, h, year: 2026, month: 12, startDay: 1, today: '2026-12-16', budgets, fixed: new Set(), tx, due });
  assert.ok(p1.total.forecast >= p0.total.forecast + 1490000 - (h.usual.get('car') || 0) - 1);
  assert.ok(p1.total.todayLimit < p0.total.todayLimit);
});

test('an installment already paid this month under another name or category is not still to come', async () => {
  const { steadyDue, pace, monthlyExpense, history } = await import('../js/coach.js');
  const last = { id: 'a', type: 'expense', amount: 1490000, date: '2026-11-23', categoryId: 'none', content: '테스트차 할부금' };
  const base = { year: 2026, month: 12, startDay: 1, today: '2026-12-25' };
  // Saved from a notification under the lender's name, in another category.
  const lender = { id: 'b', type: 'expense', amount: 1490000, date: '2026-12-23', categoryId: 'car', content: '가나캐피탈' };
  assert.equal(steadyDue({ ...base, tx: [last, lender] }).length, 0);
  // The amount changed a little and it is in a category marked fixed.
  const fixedCat = { id: 'c', type: 'expense', amount: 1380000, date: '2026-12-23', categoryId: 'car', content: '자동이체' };
  assert.equal(steadyDue({ ...base, tx: [last, fixedCat], fixed: new Set(['car']) }).length, 0);
  // The screen's own list left it out; every entry still shows it went out.
  assert.equal(steadyDue({ ...base, tx: [last], all: [last, lender] }).length, 0);
  // A different payment of another amount in another category doesn't count as it.
  const other = { id: 'd', type: 'expense', amount: 300000, date: '2026-12-10', categoryId: 'food', content: '장보기' };
  assert.equal(steadyDue({ ...base, tx: [last, other] }).length, 1);
  // One payment this month stands for one installment only.
  const last2 = { ...last, id: 'a2', content: '두번째 할부금', categoryId: 'x' };
  assert.equal(steadyDue({ ...base, tx: [last, last2, lender] }).length, 1);
  // A payment still to come in a fixed category is not added on top of that category's budget.
  const tx = [last, other];
  const mx = monthlyExpense(tx, 1);
  const h = history(mx, 2026, 12, '2026-12');
  const budgets = [{ categoryId: null, amount: 5000000 }];
  const due = [{ categoryId: 'none', content: '테스트차 할부금', amount: 1490000, day: 23 }];
  const p0 = pace({ mx, h, ...base, budgets, fixed: new Set(['none']), tx });
  const p1 = pace({ mx, h, ...base, budgets, fixed: new Set(['none']), tx, due });
  assert.equal(p1.total.forecast, p0.total.forecast);
});
