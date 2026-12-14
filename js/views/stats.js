// 통계 tab: share by category, budgets, totals by description.
import * as store from '../store.js';
import { state, catName, sortedCategories } from '../store.js';
import { periodRange, shiftMonth, won, todayYmd, parseYmd, parseAmount } from '../util.js';
import { inRange, totals, categoryBreakdown, byDay, normKey } from '../calc.js';
import { esc, sheet, toast } from '../ui.js';
import { monthNav, periodNote, donut, PALETTE, dayGroupHtml } from './common.js';

const VIEWS = [['stats', '통계'], ['budget', '예산'], ['content', '내용']];

export function render(ui) {
  const range = periodRange(ui.year, ui.month, state.settings.monthStartDay);
  const list = inRange(state.tx, range.start, range.end);
  let body;
  if (ui.statsView === 'budget') body = budget(ui, list, range);
  else if (ui.statsView === 'content') body = content(ui, list);
  else body = stats(ui, list);
  const html = `<header class="topbar">
      <div class="topbar-row"><span style="width:40px"></span>${monthNav(ui)}<span style="width:40px"></span></div>
      ${periodNote(range)}
      <div class="seg">${VIEWS.map(([k, l]) => `<button class="${ui.statsView === k ? 'on' : ''}" data-act="sview" data-v="${k}">${l}</button>`).join('')}</div>
    </header>${body}`;
  return { html, actions };
}

function typeToggle(ui) {
  return `<div class="chips" style="padding:4px 16px 0">
    <button class="chip ${ui.statsType === 'expense' ? 'on' : ''}" data-act="stype" data-t="expense">지출</button>
    <button class="chip ${ui.statsType === 'income' ? 'on' : ''}" data-act="stype" data-t="income">수입</button></div>`;
}

function stats(ui, list) {
  const cb = categoryBreakdown(list, ui.statsType);
  const top = cb.rows.slice(0, 8);
  const rest = cb.rows.slice(8);
  const chartRows = rest.length ? [...top, { amount: rest.reduce((s, r) => s + r.amount, 0) }] : top;
  const rows = cb.rows.map((r, i) => `<div class="li" data-act="catDetail" data-c="${esc(r.categoryId)}">
      <div class="l" style="display:flex;align-items:center"><span class="pct num" style="background:${PALETTE[Math.min(i, 8) % PALETTE.length]}">${Math.round(r.pct)}%</span>${esc(catName(r.categoryId))}</div>
      <div class="r num">${won(r.amount)}</div></div>`).join('');
  return `${typeToggle(ui)}<div class="card"><div class="donut-wrap">${donut(chartRows, cb.total)}</div>
    ${rows || '<div class="empty">이 달에는 내역이 없어요.</div>'}</div>`;
}

function budget(ui, list, range) {
  const spent = categoryBreakdown(list, 'expense');
  const byCat = new Map(spent.rows.map((r) => [r.categoryId, r.amount]));
  const today = todayYmd();
  const inPeriod = today >= range.start && today <= range.end;
  const daysLeft = inPeriod ? Math.round((parseYmd(range.end) - parseYmd(today)) / 86400000) + 1 : 0;
  const bar = (used, limit) => {
    const pct = limit > 0 ? (used / limit) * 100 : 0;
    return `<div class="bar ${pct > 100 ? 'over' : ''}"><i style="width:${Math.min(pct, 100)}%"></i></div>`;
  };
  const total = state.budgets.find((b) => !b.categoryId);
  const cats = state.budgets.filter((b) => b.categoryId).sort((a, b) => b.amount - a.amount);
  let html = '';
  if (total) {
    const left = total.amount - spent.total;
    html += `<div class="card"><div class="li" style="display:block">
      <div style="display:flex;justify-content:space-between"><b>전체 예산</b><span class="num">${won(spent.total)} / ${won(total.amount)}</span></div>
      ${bar(spent.total, total.amount)}
      <div class="sub" style="font-size:13px;margin-top:6px">${left >= 0 ? `${won(left)}원 남았어요` : `${won(-left)}원 넘었어요`}${inPeriod && left > 0 ? ` · 하루 ${won(left / daysLeft)}원씩 쓸 수 있어요` : ''}</div></div></div>`;
  }
  if (cats.length) {
    html += `<div class="card"><h3>분류별 예산</h3>${cats.map((b) => {
      const used = byCat.get(b.categoryId) || 0;
      return `<div class="li" style="display:block"><div style="display:flex;justify-content:space-between"><span>${esc(catName(b.categoryId))}</span>
        <span class="num ${used > b.amount ? 'exp' : ''}">${won(used)} / ${won(b.amount)}</span></div>${bar(used, b.amount)}</div>`;
    }).join('')}</div>`;
  }
  if (!total && !cats.length) html += '<div class="empty">아직 예산이 없어요. 한 달에 쓸 돈을 정해 두면 얼마나 남았는지 보여 드려요.</div>';
  return html + '<div class="form"><button class="btn ghost" data-act="editBudget">예산 정하기</button></div>';
}

function content(ui, list) {
  const m = new Map();
  for (const e of list) {
    if (e.type !== ui.statsType) continue;
    const k = normKey(e.content || '') || '(내용 없음)';
    const cur = m.get(k) || { label: e.content || '(내용 없음)', amount: 0, count: 0 };
    cur.amount += e.amount; cur.count += 1;
    m.set(k, cur);
  }
  const rows = [...m.values()].sort((a, b) => b.amount - a.amount).slice(0, 60);
  return `${typeToggle(ui)}<div class="card">${rows.map((r) => `<div class="li"><div class="l">${esc(r.label)}<div class="s">${r.count}건</div></div>
    <div class="r num ${ui.statsType === 'income' ? 'inc' : 'exp'}">${won(r.amount)}</div></div>`).join('') || '<div class="empty">이 달에는 내역이 없어요.</div>'}</div>`;
}

function catDetail(ui, cid) {
  const sd = state.settings.monthStartDay;
  const range = periodRange(ui.year, ui.month, sd);
  const match = (e) => e.type === ui.statsType && (e.categoryId || 'none') === cid;
  const list = inRange(state.tx, range.start, range.end).filter(match);
  const months = [];
  for (let i = 5; i >= 0; i--) {
    const p = shiftMonth(ui.year, ui.month, -i);
    const r = periodRange(p.year, p.month, sd);
    months.push({ label: `${p.month}월`, amount: inRange(state.tx, r.start, r.end).filter(match).reduce((s, e) => s + e.amount, 0) });
  }
  const max = Math.max(...months.map((m) => m.amount), 1);
  sheet(catName(cid === 'none' ? null : cid), (body) => {
    body.innerHTML = `<div class="card" style="margin-top:0"><h3>최근 6개월</h3>
      <div style="display:grid;grid-template-columns:repeat(6,1fr);gap:6px;align-items:end;height:120px;padding:8px 14px">
        ${months.map((m, i) => `<div style="text-align:center;font-size:11px"><div style="height:${Math.round((m.amount / max) * 80)}px;background:${i === 5 ? 'var(--accent)' : 'var(--line)'};border-radius:5px 5px 0 0"></div>
          <div class="sub" style="margin-top:4px">${m.label}</div></div>`).join('')}
      </div>
      <div class="li"><div class="l">6개월 평균</div><div class="r num">${won(months.reduce((s, m) => s + m.amount, 0) / 6)}</div></div></div>
      ${byDay(list).map(dayGroupHtml).join('')}`;
  }, { full: true });
}

function editBudget() {
  sheet('예산 정하기', (body, close) => {
    const cur = new Map(state.budgets.map((b) => [b.categoryId || '', b]));
    const cats = sortedCategories('expense');
    body.innerHTML = `<div class="form"><p class="note">매달 같은 예산이 적용돼요. 비워 두면 그 분류는 예산이 없어요.</p>
      <div class="fields"><div class="field"><label>전체</label><input inputmode="numeric" data-b="" value="${cur.get('') ? Math.round(cur.get('').amount) : ''}" placeholder="0"></div></div>
      <div class="fields">${cats.map((c) => `<div class="field"><label style="font-size:13px">${esc(c.name)}</label><input inputmode="numeric" data-b="${esc(c.id)}" value="${cur.get(c.id) ? Math.round(cur.get(c.id).amount) : ''}" placeholder="0"></div>`).join('')}</div>
      <button class="btn" data-save>저장</button></div>`;
    body.querySelector('[data-save]').onclick = async () => {
      for (const inp of body.querySelectorAll('[data-b]')) {
        const k = inp.dataset.b;
        const v = parseAmount(inp.value);
        const old = cur.get(k);
        if (Number.isFinite(v) && v > 0) await store.saveItem('budgets', { ...(old || {}), categoryId: k || null, amount: v });
        else if (old) await store.deleteItem('budgets', old.id);
      }
      close(); toast('예산을 저장했어요');
    };
  }, { full: true });
}

const actions = {
  sview: (t, ui) => { ui.statsView = t.dataset.v; ui.rerender(); },
  stype: (t, ui) => { ui.statsType = t.dataset.t; ui.rerender(); },
  catDetail: (t, ui) => catDetail(ui, t.dataset.c),
  editBudget: () => editBudget(),
};
