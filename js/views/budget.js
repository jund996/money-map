// 예산 tab: the budget coach and a check-up of the month (what is off, where to cut back).
import { monthNav, periodNote, realBar } from './common.js';
import { state } from '../store.js';
import { periodRange, periodOf, shiftMonth, todayYmd } from '../util.js';
import { coachView, checkView, autoBudget, editPlan, editCat, editTotal, addCat, setMonth } from './coach.js';
import { editLump, lumpList } from './lump.js';
import { fixedView, fixedItem, fixedHidden } from './fixed.js';

const VIEWS = [['coach', '예산 코치'], ['check', '점검'], ['fixed', '고정지출']];

export function render(ui) {
  const v = ui.budgetView || 'coach';
  const seg = `<div class="seg">${VIEWS.map(([k, l]) => `<button class="${v === k ? 'on' : ''}" data-act="bview" data-v="${k}">${l}</button>`).join('')}</div>`;
  // 고정지출 is read from all past payments up to today, so it has no month to pick.
  if (v === 'fixed') {
    return { html: `<header class="topbar"><div class="topbar-row"><h1>고정지출·구독</h1></div>${seg}</header>${fixedView()}`, actions };
  }
  const body = v === 'check' ? checkView(ui) : coachView(ui);
  const html = `<header class="topbar">
      <div class="topbar-row"><span style="width:40px"></span>${monthNav(ui)}<span style="width:40px"></span></div>
      ${periodNote(periodRange(ui.year, ui.month, state.settings.monthStartDay))}
      ${seg}
    </header>${realBar('budget', yearBack(ui), '최근 1년')}${body}`;
  return { html, actions };
}

/** The year up to the chosen month: what the coach reads its usual month from. */
function yearBack(ui) {
  const sd = state.settings.monthStartDay;
  const a = shiftMonth(ui.year, ui.month, -12);
  return { start: periodRange(a.year, a.month, sd).start, end: periodRange(ui.year, ui.month, sd).end };
}

const actions = {
  bview: (t, ui) => { ui.budgetView = t.dataset.v; ui.rerender(); window.scrollTo(0, 0); },
  autoBudget: (t, ui) => autoBudget(ui),
  autoBudgetNext: (t, ui) => { const n = periodOf(todayYmd(), state.settings.monthStartDay); autoBudget(ui, shiftMonth(n.year, n.month, 1)); },
  editBudget: (t, ui) => editPlan(ui),
  editCat: (t, ui) => editCat(ui, t.dataset.c),
  editTotal: (t, ui) => editTotal(ui),
  addCat: (t, ui) => addCat(ui),
  setMonth: (t, ui) => setMonth(ui),
  editLump: (t, ui) => editLump(ui),
  fixedItem: (t) => fixedItem(t.dataset.k),
  fixedHidden: () => fixedHidden(),
  lumpList: (t, ui) => lumpList(ui, `${ui.year}-${String(ui.month).padStart(2, '0')}`),
};
