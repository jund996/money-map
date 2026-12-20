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
