// 숨긴 자산은 어디에도 반영하지 않기, with made-up entries only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { state, shownTx, viewTx } from '../js/store.js';
import { assetTotals, balances, countsInTotal } from '../js/calc.js';

test('entries on a hidden asset are left out; a transfer stays while one side is shown', () => {
  Object.assign(state, {
    assets: [{ id: 'a', name: '보이는 통장' }, { id: 'h', name: '숨긴 통장', status: 'hidden' }],
    tx: [
      { id: '1', type: 'expense', amount: 100, assetId: 'a', date: '2026-12-01' },
      { id: '2', type: 'expense', amount: 200, assetId: 'h', date: '2026-12-01' },
      { id: '3', type: 'transfer', amount: 50, assetId: 'a', toAssetId: 'h', date: '2026-12-02' },
      { id: '4', type: 'income', amount: 70, assetId: 'h', date: '2026-12-03' },
    ],
    groups: [], categories: [], settings: {},
  });
  assert.deepEqual(shownTx().map((e) => e.id), ['1', '3']);
  assert.deepEqual(viewTx('ledger').map((e) => e.id), ['1', '3']);
  assert.equal(countsInTotal(state.assets[1]), false);
  const t = assetTotals(state.assets, balances(state.tx));
  assert.equal(t.net, -150);
});
