// 연금 세액공제 한도, with made-up amounts only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { pensionStatus, pensionKind } from '../js/pension.js';

const accounts = [
  { id: 'a', name: '샘플 연금저축', kind: '연금저축' },
  { id: 'b', name: 'IRP', kind: 'IRP' },
  { id: 'c', name: '퇴직연금 DC', kind: '퇴직연금DC' },
  { id: 'k', name: '샘플 연금저축', kind: '연금저축', owner: 'daughter' },
];

test('kinds', () => {
  assert.equal(pensionKind(accounts[0]), 'saving');
  assert.equal(pensionKind(accounts[1]), 'irp');
  assert.equal(pensionKind(accounts[2]), null);
});

test('message amounts plus money paid in after its date', () => {
  const inv = {
    accounts,
    pension: { 2027: { saving: 3_000_000, irp: 1_000_000, asOf: '2027-06-30' } },
    contrib: { 2027: { a: { '2027-06-30': 500_000, '2027-07-10': 1_000_000 }, b: { '2027-08-01': 200_000 }, c: { '2027-08-01': 9_000_000 }, k: { '2027-08-01': 100 } } },
  };
  const s = pensionStatus(inv, '2027-12-01');
  assert.equal(s.saving, 4_000_000);
  assert.equal(s.irp, 1_200_000);
  assert.equal(s.counted, 5_200_000);
  assert.equal(s.left, 3_800_000);
  assert.equal(s.leftSaving, 2_000_000);
  assert.equal(s.daysLeft, 30);
  assert.equal(s.more.low, Math.round(3_800_000 * 0.165));
});

test('연금저축 over its own limit does not count; the total caps at 900만', () => {
  const inv = { accounts, pension: { 2027: { saving: 7_000_000, irp: 1_000_000, asOf: '2027-12-20' } } };
  const s = pensionStatus(inv, '2027-12-21');
  assert.equal(s.counted, 7_000_000);
  assert.equal(s.left, 2_000_000);
  assert.equal(s.leftSaving, 0);
  assert.equal(s.over, 1_000_000);
  const full = pensionStatus({ accounts, pension: { 2027: { saving: 6_000_000, irp: 3_000_000, asOf: '2027-12-20' } } }, '2027-12-21');
  assert.equal(full.left, 0);
  assert.equal(full.credit.low, 1_485_000);
});

test('nothing known', () => {
  assert.equal(pensionStatus({ accounts }, '2027-01-02'), null);
});
