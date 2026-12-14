// Checks the old-app importer against a real backup, when one is present locally.
// The backup and the expected figures live in private/ (git-ignored), so this test
// is skipped on any machine that does not have them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import initSqlJs from 'sql.js';
import { convertLegacy } from '../js/legacy.js';
import { balances, assetTotals, inRange, totals, categoryBreakdown } from '../js/calc.js';
import { periodRange } from '../js/util.js';

const FILE = new URL('../private/backfile.mmbak', import.meta.url);
const EXP = new URL('../private/expected.json', import.meta.url);
const have = fs.existsSync(FILE) && fs.existsSync(EXP);

test('legacy backup converts and matches the old app', { skip: !have && 'no private backup' }, async () => {
  const SQL = await initSqlJs();
  const db = new SQL.Database(fs.readFileSync(FILE));
  const exp = JSON.parse(fs.readFileSync(EXP, 'utf8'));
  const data = convertLegacy(db);
  const r = data.report;
  console.log('report', JSON.stringify(r));

  assert.equal(r.unknownAsset, 0);
  assert.equal(r.unpairedTransfers, 0);

  const { start, end } = periodRange(exp.month.year, exp.month.month, 1);
  const list = inRange(data.tx, start, end);
  const t = totals(list);
  assert.equal(Math.round(t.income), exp.month.income);
  assert.equal(Math.round(t.expense), exp.month.expense);
  assert.equal(list.filter((e) => e.type === 'expense').length, exp.month.expenseCount);
  assert.equal(Math.round(categoryBreakdown(list, 'expense').rows[0].amount), exp.topExpenseCategory.amount);

  const bal = balances(data.tx);
  const at = assetTotals(data.assets, bal);
  assert.ok(Math.abs(at.assets - exp.assets.assets) < 1, `assets ${at.assets}`);
  assert.ok(Math.abs(at.liabilities - exp.assets.liabilities) < 1, `liabilities ${at.liabilities}`);
  assert.ok(Math.abs(at.net - exp.assets.net) < 1, `net ${at.net}`);

  const g = data.groups.find((x) => x.name === exp.group.name);
  const gsum = data.assets.filter((a) => a.groupId === g.id && a.status !== 'archived').reduce((s, a) => s + (bal.get(a.id) || 0), 0);
  assert.equal(Math.round(gsum), exp.group.total);
});
