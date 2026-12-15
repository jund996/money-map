// 예산 tab: the budget coach and a check-up of the month (what is off, where to cut back).
import { monthNav, periodNote } from './common.js';
import { state } from '../store.js';
import { periodRange, periodOf, shiftMonth, todayYmd } from '../util.js';
import { coachView, checkView, autoBudget, editPlan, editCat, editTotal, addCat } from './coach.js';

const VIEWS = [['coach', '예산 코치'], ['check', '점검']];

export function render(ui) {
  const v = ui.budgetView || 'coach';
  const body = v === 'check' ? checkView(ui) : coachView(ui);
  const html = `<header class="topbar">
      <div class="topbar-row"><span style="width:40px"></span>${monthNav(ui)}<span style="width:40px"></span></div>
      ${periodNote(periodRange(ui.year, ui.month, state.settings.monthStartDay))}
      <div class="seg">${VIEWS.map(([k, l]) => `<button class="${v === k ? 'on' : ''}" data-act="bview" data-v="${k}">${l}</button>`).join('')}</div>
    </header>${body}`;
  return { html, actions };
}

const actions = {
  bview: (t, ui) => { ui.budgetView = t.dataset.v; ui.rerender(); window.scrollTo(0, 0); },
  autoBudget: (t, ui) => autoBudget(ui),
  autoBudgetNext: (t, ui) => { const n = periodOf(todayYmd(), state.settings.monthStartDay); autoBudget(ui, shiftMonth(n.year, n.month, 1)); },
  editBudget: (t, ui) => editPlan(ui),
  editCat: (t, ui) => editCat(ui, t.dataset.c),
  editTotal: (t, ui) => editTotal(ui),
  addCat: (t, ui) => addCat(ui),
};
