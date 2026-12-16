import test from 'node:test';
import assert from 'node:assert/strict';
import { trendSeries } from '../js/trend.js';
import { defaultGroup, groupOf } from '../js/groups.js';

test('groups come from the name, and the user can move one', () => {
  assert.equal(defaultGroup('외식'), 'food');
  assert.equal(defaultGroup('가족여행'), 'trip');
  assert.equal(defaultGroup('주유,충전비'), 'car');
  assert.equal(defaultGroup('블랙라인'), 'etc');
  assert.equal(groupOf({ id: 'x', name: '외식' }, { x: 'fun' }), 'fun');
});

test('12 months by group with the change on the year before', () => {
  const tx = [
    { type: 'expense', amount: 100, date: '2025-12-05', g: 'a' },
    { type: 'expense', amount: 150, date: '2026-12-05', g: 'a' },
    { type: 'expense', amount: 50, date: '2026-11-05', g: 'b' },
    { type: 'income', amount: 999, date: '2026-12-05', g: 'a' },
  ];
  const t = trendSeries(tx, { year: 2026, month: 12, keyOf: (e) => e.g });
  assert.equal(t.months[11], '2026-12');
  assert.equal(t.months[0], '2026-01');
  const a = t.series.get('a');
  assert.equal(a.vals[11], 150);
  assert.equal(a.prev[11], 100);
  assert.equal(a.yoy[11], 0.5);
  assert.equal(t.series.get('b').yoy[10], null);
  assert.equal(t.total.vals[11], 150);
});
