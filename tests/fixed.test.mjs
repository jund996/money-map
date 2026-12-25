import test from 'node:test';
import assert from 'node:assert/strict';
import { findRegular } from '../js/fixed.js';

let n = 0;
const ex = (date, amount, content, extra = {}) => ({ id: String(++n), type: 'expense', date, amount, content, assetId: 'card', ...extra });
const months = (from, count, day, amount, content, extra) => {
  const out = [];
  let [y, m] = from.split('-').map(Number);
  for (let i = 0; i < count; i++) {
    out.push(ex(`${y}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`, typeof amount === 'function' ? amount(i) : amount, content, extra));
    m += 1; if (m === 13) { m = 1; y += 1; }
  }
  return out;
};

test('finds monthly subscriptions and fixed costs, and leaves out everyday spending', () => {
  const tx = [
    ...months('2026-01', 12, 14, (i) => (i < 9 ? 13500 : 17000), '넷플릭스'),
    ...months('2026-03', 10, 25, 132000, '자동차보험료'),
    ...months('2026-06', 7, 3, 39800, '쿠팡'), // same amount, a month apart: a membership-like payment
    ...months('2026-01', 12, 5, 9000, '점심'), ...months('2026-01', 12, 12, 9000, '점심'), ...months('2026-01', 12, 19, 9500, '점심'),
    ex('2026-04-02', 52000, '쿠팡'), ex('2026-08-19', 12000, '쿠팡'),
    ...months('2026-01', 6, 20, 12900, '디즈니플러스'), // stopped in June
  ];
  const r = findRegular(tx, { today: '2026-12-20' });
  const by = new Map(r.items.map((x) => [x.name + x.amount, x]));
  const nf = by.get('넷플릭스17000');
  assert.ok(nf, 'netflix found');
  assert.equal(nf.kind, 'sub');
  assert.equal(nf.active, true);
  assert.deepEqual(nf.change, { from: 13500, to: 17000, date: '2026-10-14' });
  assert.equal(nf.next, '2027-01-14');
  assert.equal(by.get('자동차보험료132000').kind, 'fixed');
  assert.ok(by.get('쿠팡39800'));
  assert.ok(![...by.keys()].some((k) => k.startsWith('점심')), 'daily lunch is not regular');
  assert.ok(![...by.keys()].some((k) => k === '쿠팡52000' || k === '쿠팡12000'));
  assert.equal(by.get('디즈니플러스12900').active, false);
  assert.equal(r.monthly, 17000 + 132000 + 39800);
  // 보험료 on the 25th has not gone out in December yet.
  assert.deepEqual(r.upcoming.map((x) => x.name), ['자동차보험료']);
});

test('yearly payments and hiding', () => {
  const tx = [ex('2025-03-02', 99000, '쿠팡와우 연회비'), ex('2026-03-03', 99000, '쿠팡와우 연회비'), ex('2025-05-01', 300000, '선물'), ex('2026-05-02', 300000, '선물')];
  const r = findRegular(tx, { today: '2026-12-20' });
  assert.equal(r.items.length, 1);
  assert.equal(r.items[0].cadence, 'year');
  assert.equal(r.items[0].monthly, 8250);
  const h = findRegular(tx, { today: '2026-12-20', hide: new Set([r.items[0].group]) });
  assert.equal(h.items.length, 0);
  assert.equal(h.hidden.length, 1);
});

test('a loan payment saved under another name joins its category, and a missed month is shown, not called stopped', () => {
  const cats = { loan: '대출이자', food: '식비' };
  const catName = (id) => cats[id] || '';
  const tx = [
    ...months('2026-01', 10, 16, (i) => 410000 - i * 1000, '대출이자', { categoryId: 'loan' }), // Jan..Oct
    ex('2026-11-16', 400500, 'KB국민은행', { categoryId: 'loan' }), // from a notification, the bank's name
  ];
  const r = findRegular(tx, { today: '2026-12-21', catName });
  assert.equal(r.items.length, 1);
  const x = r.items[0];
  assert.equal(x.active, true);
  assert.equal(x.last, '2026-11-16');
  assert.deepEqual(x.missed, ['2026-12-16']);
  assert.deepEqual(r.upcoming.map((u) => [u.next, u.late]), [['2026-12-16', true]]);
  // Two months with nothing recorded still reads as missing payments, not a stopped loan.
  const r2 = findRegular(tx.slice(0, 10), { today: '2026-12-21', catName });
  assert.equal(r2.items[0].active, true);
  assert.deepEqual(r2.items[0].missed, ['2026-11-16', '2026-12-16']);
});

test('a repeat item that started later joins the months written by hand', () => {
  const tx = [...months('2026-06', 4, 5, 55000, '통신비'), ...months('2026-10', 3, 5, 55000, '통신비', { recurringId: 'r1' })];
  const r = findRegular(tx, { today: '2026-12-21' });
  assert.equal(r.items.length, 1);
  assert.equal(r.items[0].months, 7);
});

test('loan interest that drifts down over two years stays one payment', () => {
  // 600,000 falling to about 380,000: more than 30% apart end to end, a little each month.
  const tx = months('2025-01', 24, 16, (i) => Math.round(600000 * 0.98 ** i), '대출이자');
  const r = findRegular(tx, { today: '2026-12-21' });
  assert.equal(r.items.length, 1);
  assert.equal(r.items[0].last, '2026-12-16');
  assert.equal(r.items[0].active, true);
});

test('monthly transfers into a loan account count as a fixed cost', () => {
  const names = { home: '주택담보대출', bank: '입출금통장', save: '적금통장' };
  const assetName = (id) => names[id] || '';
  const tx = [
    ...months('2026-05', 7, 16, 1200000, '', { type: 'transfer', assetId: 'bank', toAssetId: 'home' }),
    ...months('2026-05', 7, 1, 500000, '', { type: 'transfer', assetId: 'bank', toAssetId: 'save' }),
  ];
  const r = findRegular(tx, { today: '2026-12-21', assetName });
  assert.deepEqual(r.items.map((x) => [x.name, x.kind, x.amount]), [['주택담보대출 상환', 'fixed', 1200000]]);
});

test('a car installment paid once last month counts as a new fixed cost', () => {
  const tx = [ex('2026-11-23', 650000, '차량할부'), ex('2026-08-02', 300000, '자동차 수리'), ex('2026-12-03', 120000, '휴대폰 할부', { date: '2025-03-03' })];
  const r = findRegular(tx, { today: '2026-12-21' });
  assert.deepEqual(r.items.map((x) => [x.name, x.fresh, x.next, x.active]), [['차량할부', true, '2026-12-23', true]]);
  assert.deepEqual(r.upcoming.map((x) => x.name), ['차량할부']);
  assert.equal(r.monthly, 650000);
  // A one-off shop payment is not taken for a new fixed cost.
  assert.equal(findRegular([ex('2026-12-01', 50000, '마트')], { today: '2026-12-21' }).items.length, 0);
});

test('an installment paid this month under the lender name is not listed as still to come', () => {
  const tx = [
    ...months('2026-09', 3, 23, 1490000, '테스트차 할부금', { categoryId: 'none' }),
    ex('2026-12-23', 1490000, '가나캐피탈', { categoryId: 'car' }),
  ];
  const before = findRegular(tx.slice(0, 3), { today: '2026-12-25' });
  assert.equal(before.upcoming.length, 1);
  const r = findRegular(tx, { today: '2026-12-25' });
  assert.ok(!r.upcoming.some((x) => x.name === '테스트차 할부금'));
});
