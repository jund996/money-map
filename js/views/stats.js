// 통계 tab: share by category, budgets, totals by description.
import * as store from '../store.js';
import { state, catName, sortedCategories } from '../store.js';
import { periodRange, periodOf, shiftMonth, won, todayYmd, parseYmd, parseAmount, addDays } from '../util.js';
import { inRange, totals, categoryBreakdown, byDay, normKey } from '../calc.js';
import { esc, sheet, toast } from '../ui.js';
import { monthNav, periodNote, donut, PALETTE, dayGroupHtml } from './common.js';
import { icon } from '../ui.js';

const VIEWS = [['stats', '통계'], ['budget', '예산'], ['content', '내용']];
const UNITS = [['week', '주별'], ['month', '월별'], ['year', '연별'], ['range', '기간']];

/** Monday of the week that holds date s. */
export function weekStartOf(s) {
  const dow = parseYmd(s).getDay();
  return addDays(s, -((dow + 6) % 7));
}

/** First and last day of the ledger year y, honouring the month start day. */
export function yearRange(y, startDay = 1) {
  return { start: periodRange(y, 1, startDay).start, end: periodRange(y, 12, startDay).end };
}

const md = (s) => `${Number(s.slice(5, 7))}.${Number(s.slice(8, 10))}`;
const ymdDots = (s) => `${s.slice(0, 4)}.${md(s)}`;

/** Date range the 통계 and 내용 views cover for the chosen unit. */
export function statsRange(ui) {
  const sd = state.settings.monthStartDay;
  const unit = ui.statsView === 'budget' ? 'month' : ui.statsPeriod || 'month';
  if (unit === 'week') {
    if (!ui.statsWeek) {
      const mr = periodRange(ui.year, ui.month, sd);
      const today = todayYmd();
      ui.statsWeek = weekStartOf(today >= mr.start && today <= mr.end ? today : mr.start);
    }
    return { unit, start: ui.statsWeek, end: addDays(ui.statsWeek, 6) };
  }
  if (unit === 'year') return { unit, ...yearRange(ui.year, sd) };
  if (unit === 'range') {
    if (!ui.statsRange) {
      const today = todayYmd();
      ui.statsRange = { start: periodRange(...Object.values(shiftMonth(ui.year, ui.month, -2)), sd).start, end: today };
    }
    return { unit, ...ui.statsRange };
  }
  return { unit: 'month', ...periodRange(ui.year, ui.month, sd) };
}

function navHtml(ui, r) {
  if (r.unit === 'month') return `<div class="topbar-row"><span style="width:40px"></span>${monthNav(ui)}<span style="width:40px"></span></div>${periodNote(r)}`;
  let label, arrows = true;
  if (r.unit === 'week') label = `${ymdDots(r.start)} ~ ${md(r.end)}`;
  else if (r.unit === 'year') label = `${ui.year}년`;
  else { label = `${ymdDots(r.start)} ~ ${ymdDots(r.end)}`; arrows = false; }
  const sub = r.unit === 'year' && state.settings.monthStartDay > 1 ? `<div class="sub" style="text-align:center;font-size:12px">${ymdDots(r.start)} ~ ${ymdDots(r.end)}</div>` : '';
  const btn = (act, ic, lbl) => arrows ? `<button class="icon-btn" data-act="${act}" aria-label="${lbl}">${ic}</button>` : '';
  return `<div class="topbar-row"><span style="width:40px"></span><div class="month-nav">
      ${btn('sprev', icon.left, '이전')}
      <button class="label" data-act="${r.unit === 'range' ? 'pickRange' : 'noop'}" style="${r.unit === 'range' ? 'font-size:15px' : ''}">${label}</button>
      ${btn('snext', icon.right, '다음')}
    </div><span style="width:40px"></span></div>${sub}`;
}

export function render(ui) {
  const range = statsRange(ui);
  const list = inRange(state.tx, range.start, range.end);
  let body;
  if (ui.statsView === 'budget') body = budget(ui, list, range);
  else if (ui.statsView === 'content') body = content(ui, list);
  else body = stats(ui, list, range);
  const unitLabel = UNITS.find(([k]) => k === range.unit)[1];
  const unitBtn = ui.statsView === 'budget' ? '' : `<button class="dd" data-act="unitMenu" aria-label="기간 단위">${unitLabel}<span class="caret">${icon.down}</span></button>`;
  const html = `<header class="topbar">
      <div class="topbar-row"><div class="seg" style="flex:1;margin:0">${VIEWS.map(([k, l]) => `<button class="${ui.statsView === k ? 'on' : ''}" data-act="sview" data-v="${k}">${l}</button>`).join('')}</div>${unitBtn}</div>
      ${navHtml(ui, range)}
    </header>${body}`;
  return { html, actions };
}

function typeToggle(ui) {
  return `<div class="chips" style="padding:4px 16px 0">
    <button class="chip ${ui.statsType === 'expense' ? 'on' : ''}" data-act="stype" data-t="expense">지출</button>
    <button class="chip ${ui.statsType === 'income' ? 'on' : ''}" data-act="stype" data-t="income">수입</button></div>`;
}

/** Months covered by a range, for a per-month average (at least 1). */
function monthsIn(r) {
  const end = r.end > todayYmd() && r.start <= todayYmd() ? todayYmd() : r.end;
  const days = Math.round((parseYmd(end) - parseYmd(r.start)) / 86400000) + 1;
  return Math.max(1, days / (365.25 / 12));
}

function stats(ui, list, range) {
  const cb = categoryBreakdown(list, ui.statsType);
  const top = cb.rows.slice(0, 8);
  const rest = cb.rows.slice(8);
  const chartRows = rest.length ? [...top, { amount: rest.reduce((s, r) => s + r.amount, 0) }] : top;
  const rows = cb.rows.map((r, i) => `<div class="li" data-act="catDetail" data-c="${esc(r.categoryId)}">
      <div class="l" style="display:flex;align-items:center"><span class="pct num" style="background:${PALETTE[Math.min(i, 8) % PALETTE.length]}">${Math.round(r.pct)}%</span>${esc(catName(r.categoryId))}</div>
      <div class="r num">${won(r.amount)}</div></div>`).join('');
  const kind = ui.statsType === 'income' ? '수입' : '지출';
  const avg = (range.unit === 'year' || range.unit === 'range') && cb.total
    ? `<div class="li"><div class="l">한 달 평균</div><div class="r num">${won(cb.total / monthsIn(range))}</div></div>` : '';
  const sumRow = cb.total ? `<div class="li"><div class="l"><b>${kind} 합계</b></div><div class="r num"><b>${won(cb.total)}</b></div></div>${avg}` : '';
  return `${typeToggle(ui)}<div class="card"><div class="donut-wrap">${donut(chartRows, cb.total)}</div>
    ${sumRow}${rows || '<div class="empty">이 기간에는 내역이 없어요.</div>'}</div>`;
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
    <div class="r num ${ui.statsType === 'income' ? 'inc' : 'exp'}">${won(r.amount)}</div></div>`).join('') || '<div class="empty">이 기간에는 내역이 없어요.</div>'}</div>`;
}

/** The six periods ending with the current one, for the category bar chart. */
function series(ui, r) {
  const sd = state.settings.monthStartDay;
  const out = [];
  for (let i = 5; i >= 0; i--) {
    if (r.unit === 'week') {
      const s0 = addDays(r.start, -7 * i);
      out.push({ label: md(s0), start: s0, end: addDays(s0, 6) });
    } else if (r.unit === 'year') {
      const y = ui.year - i;
      out.push({ label: String(y), ...yearRange(y, sd) });
    } else {
      const p = shiftMonth(ui.year, ui.month, -i);
      out.push({ label: `${p.month}월`, ...periodRange(p.year, p.month, sd) });
    }
  }
  return out;
}

function catDetail(ui, cid) {
  const range = statsRange(ui);
  const match = (e) => e.type === ui.statsType && (e.categoryId || 'none') === cid;
  const list = inRange(state.tx, range.start, range.end).filter(match);
  const total = list.reduce((s, e) => s + e.amount, 0);
  let chart = '';
  if (range.unit !== 'range') {
    const bars = series(ui, range).map((p) => ({ label: p.label, amount: inRange(state.tx, p.start, p.end).filter(match).reduce((s, e) => s + e.amount, 0) }));
    const max = Math.max(...bars.map((m) => m.amount), 1);
    const unitName = { week: '6주', month: '6개월', year: '6년' }[range.unit];
    chart = `<div class="card" style="margin-top:0"><h3>최근 ${unitName}</h3>
      <div style="display:grid;grid-template-columns:repeat(6,1fr);gap:6px;align-items:end;height:120px;padding:8px 14px">
        ${bars.map((m, i) => `<div style="text-align:center;font-size:11px"><div style="height:${Math.round((m.amount / max) * 80)}px;background:${i === 5 ? 'var(--accent)' : 'var(--line)'};border-radius:5px 5px 0 0"></div>
          <div class="sub" style="margin-top:4px">${m.label}</div></div>`).join('')}
      </div>
      <div class="li"><div class="l">${unitName} 평균</div><div class="r num">${won(bars.reduce((s, m) => s + m.amount, 0) / 6)}</div></div></div>`;
  } else {
    chart = `<div class="card" style="margin-top:0"><div class="li"><div class="l">${ymdDots(range.start)} ~ ${ymdDots(range.end)} 합계</div><div class="r num">${won(total)}</div></div>
      <div class="li"><div class="l">한 달 평균</div><div class="r num">${won(total / monthsIn(range))}</div></div></div>`;
  }
  sheet(catName(cid === 'none' ? null : cid), (body) => {
    body.innerHTML = chart + byDay(list).map(dayGroupHtml).join('');
  }, { full: true });
}

function pickRange(ui) {
  const r = statsRange(ui);
  const today = todayYmd();
  const sd = state.settings.monthStartDay;
  const cur = periodOf(today, sd);
  const back = (n) => ({ start: periodRange(...Object.values(shiftMonth(cur.year, cur.month, -(n - 1))), sd).start, end: today });
  const presets = [
    ['이번 달', back(1)], ['최근 3개월', back(3)], ['최근 6개월', back(6)], ['최근 1년', back(12)],
    ['올해', { start: yearRange(cur.year, sd).start, end: today }], ['작년', yearRange(cur.year - 1, sd)],
  ];
  const first = state.tx.reduce((m, e) => (e.date && e.date < m ? e.date : m), today);
  presets.push(['전체', { start: first, end: today }]);
  sheet('기간 고르기', (body, close) => {
    body.innerHTML = `<div class="form">
      <div class="chips">${presets.map(([l], i) => `<button class="chip" data-p="${i}">${l}</button>`).join('')}</div>
      <div class="fields">
        <div class="field"><label>시작</label><input type="date" name="start" value="${r.start}"></div>
        <div class="field"><label>끝</label><input type="date" name="end" value="${r.end}"></div>
      </div>
      <button class="btn" data-ok>보기</button></div>`;
    const [a, b] = body.querySelectorAll('input');
    body.querySelectorAll('[data-p]').forEach((btn) => btn.onclick = () => { const p = presets[btn.dataset.p][1]; a.value = p.start; b.value = p.end; });
    body.querySelector('[data-ok]').onclick = () => {
      let s0 = a.value, e0 = b.value;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(s0) || !/^\d{4}-\d{2}-\d{2}$/.test(e0)) { toast('날짜를 골라 주세요'); return; }
      if (s0 > e0) [s0, e0] = [e0, s0];
      ui.statsRange = { start: s0, end: e0 };
      close(); ui.rerender();
    };
  });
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

function shift(ui, d) {
  const r = statsRange(ui);
  if (r.unit === 'week') {
    ui.statsWeek = addDays(r.start, 7 * d);
    Object.assign(ui, periodOf(ui.statsWeek, state.settings.monthStartDay));
  } else if (r.unit === 'year') ui.year += d;
  ui.rerender();
}

const actions = {
  sview: (t, ui) => { ui.statsView = t.dataset.v; ui.rerender(); },
  stype: (t, ui) => { ui.statsType = t.dataset.t; ui.rerender(); },
  catDetail: (t, ui) => catDetail(ui, t.dataset.c),
  unitMenu: (t, ui) => {
    const cur = statsRange(ui).unit;
    sheet('기간 단위', (body, close) => {
      body.innerHTML = `<div class="menu">${UNITS.map(([k, l]) => `<button class="menu-item ${k === cur ? 'on' : ''}" data-u="${k}">${l}${k === cur ? '<span class="check">✓</span>' : ''}</button>`).join('')}</div>`;
      body.querySelectorAll('[data-u]').forEach((b) => b.onclick = () => { close(); actions.sunit(b, ui); });
    });
  },
  sunit: (t, ui) => {
    const u = t.dataset.u;
    if (u === 'week' && ui.statsPeriod !== 'week') ui.statsWeek = null;
    ui.statsPeriod = u;
    if (u === 'range' && !ui.statsRange) { statsRange(ui); pickRange(ui); }
    ui.rerender();
  },
  sprev: (t, ui) => shift(ui, -1),
  snext: (t, ui) => shift(ui, 1),
  pickRange: (t, ui) => pickRange(ui),
  noop: () => {},
  editBudget: () => editBudget(),
};
