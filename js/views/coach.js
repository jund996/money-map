// 예산 코치 (통계 › 예산): where this month stands, what to watch, and a budget built from past spending.
import * as store from '../store.js';
import { state, catName, sortedCategories } from '../store.js';
import { won, todayYmd, parseAmount, periodOf, shiftMonth } from '../util.js';
import { esc, sheet, toast } from '../ui.js';
import { LEVELS, levelOf, monthlyExpense, history, suggest, pace, streak, ymKey, baseOf, roundBudget } from '../coach.js';

const TONE = { calm: 'good', track: 'good', ok: 'good', warn: 'warn', risk: 'bad', over: 'bad' };
const LABEL = { calm: '여유', track: '순항', ok: '달성', warn: '주의', risk: '위험', over: '초과' };
const ORDER = { over: 0, risk: 1, warn: 2, track: 3, calm: 4, ok: 5 };

/** 1,234,567 -> "123만원"; small amounts stay in won. */
export function man(v) {
  const a = Math.abs(Math.round(v));
  return a >= 10000 ? `${Math.round(a / 10000).toLocaleString('ko-KR')}만원` : `${won(a)}원`;
}

const coachSettings = () => state.settings.coach || {};

function fixedSet(h) {
  const saved = coachSettings().fixed;
  return new Set(Array.isArray(saved) ? saved : h.autoFixed);
}

function context(ui) {
  const sd = state.settings.monthStartDay;
  const mx = monthlyExpense(state.tx, sd);
  const h = history(mx, ui.year, ui.month);
  return { sd, mx, h, fixed: fixedSet(h) };
}

const watch = (cats) => {
  if (!cats.length) return '';
  const names = cats.slice(0, 2).map((c) => catName(c.categoryId)).join(', ');
  return ` 다만 ${names}${cats.length > 2 ? ` 외 ${cats.length - 2}개` : ''}는 조심해요.`;
};

function message(p) {
  const t = p.total;
  const gap = t.forecast - t.limit;
  const cats = p.cats.filter((c) => c.status === 'risk' || c.status === 'over').sort((a, b) => b.forecast / b.limit - a.forecast / a.limit);
  const hot = cats[0] ? `${catName(cats[0].categoryId)}부터 줄여 보면 좋아요.` : '';
  switch (t.status) {
    case 'over': return `예산을 ${man(t.spent - t.limit)} 넘었어요. 남은 ${p.left + 1}일은 꼭 필요한 데만 써 봐요.`;
    case 'risk': return `지금 속도면 월말에 예산보다 ${man(gap)} 더 쓰게 돼요. ${hot}`.trim();
    case 'warn': return `이 속도면 예산을 ${man(gap)} 넘겨요. 남은 기간 하루 ${man(t.todayLimit)} 안쪽이면 지킬 수 있어요.`;
    case 'track': return `예산 안에서 잘 가고 있어요. 지금 페이스만 지키면 돼요.${watch(cats)}`;
    case 'calm': return `이대로면 월말에 ${man(-gap)} 남아요. 아주 좋은 흐름이에요!${watch(cats)}`;
    case 'ok': return `예산보다 ${man(t.limit - t.spent)} 덜 썼어요. 잘 지켰어요!`;
    default: return '';
  }
}

function pbar(spent, limit, expected, status) {
  const pct = limit > 0 ? Math.min(100, (spent / limit) * 100) : 0;
  const mark = expected != null && limit > 0 ? `<u style="left:${Math.min(100, (expected / limit) * 100)}%"></u>` : '';
  return `<div class="pbar ${TONE[status] || ''}"><i style="width:${pct}%"></i>${mark}</div>`;
}

function hero(ui, p) {
  const t = p.total;
  const st = t.status;
  const pill = st ? `<span class="pill ${TONE[st]}">${LABEL[st]}</span>` : '';
  const level = coachSettings().level ? ` · ${levelOf(coachSettings().level).label}` : '';
  let grid;
  if (p.current) {
    const todayLeft = Math.max(0, t.todayLimit - t.todaySpent);
    grid = `<div class="coach-grid">
      <div><small>월말 예상</small><b class="num ${t.forecast > t.limit ? 'exp' : ''}">${won(t.forecast)}</b></div>
      <div><small>남은 예산</small><b class="num ${t.limit < t.spent ? 'exp' : ''}">${won(t.limit - t.spent)}</b></div>
      <div><small>오늘 더 써도 되는 돈</small><b class="num">${won(todayLeft)}</b></div></div>`;
  } else grid = `<div class="coach-grid two">
      <div><small>쓴 돈</small><b class="num">${won(t.spent)}</b></div>
      <div><small>${t.spent > t.limit ? '넘은 돈' : '남은 돈'}</small><b class="num ${t.spent > t.limit ? 'exp' : ''}">${won(Math.abs(t.limit - t.spent))}</b></div></div>`;
  const note = p.current ? `<div class="coach-legend">세로선은 오늘까지 쓰면 딱 맞는 금액이에요 · ${p.totalDays - p.left}일째 / ${p.totalDays}일</div>` : '';
  return `<div class="card coach-hero">
    <div class="coach-top"><span class="coach-title">${ui.month}월 예산${level}</span>${pill}</div>
    <div class="coach-msg">${p.current || p.past ? esc(message(p)) : '아직 시작 전인 달이에요.'}</div>
    <button class="coach-amt" data-act="editTotal"><b class="num">${won(t.spent)}</b><span class="num"> / ${won(t.limit)}</span><span class="edit-hint">수정</span></button>
    ${pbar(t.spent, t.limit, p.current ? t.expected : null, st)}${note}${grid}</div>`;
}

function paceRow(p, c) {
  let sub;
  if (!c.limit) sub = `예산 없이 ${man(c.spent)} 썼어요`;
  else if (c.status === 'over') sub = `${man(c.spent - c.limit)} 넘었어요`;
  else if (p.current && (c.status === 'risk' || c.status === 'warn')) sub = `이 속도면 월말 ${man(c.forecast)} (예산의 ${Math.round((c.forecast / c.limit) * 100)}%)`;
  else sub = `${man(c.limit - c.spent)} 남았어요`;
  const tag = c.status ? `<span class="tag ${TONE[c.status]}">${LABEL[c.status]}</span>` : '';
  const name = c.rest ? '그 밖의 분류 <span class="mut" style="font-size:11.5px">예산을 따로 정하지 않은 분류</span>'
    : `${esc(catName(c.categoryId))}${c.fixed ? ' <span class="tag">고정</span>' : ''}`;
  const act = c.rest ? 'data-act="editTotal"' : `data-act="editCat" data-c="${esc(c.categoryId)}"`;
  return `<div class="li coach-cat ${c.rest ? 'coach-rest' : ''}" ${act}><div class="l"><div class="coach-row"><span>${name}</span>
      <span class="num"><span class="${c.spent > c.limit ? 'exp' : ''}">${won(c.spent)}</span><span class="mut"> / ${won(c.limit)}</span></span></div>
    ${pbar(c.spent, c.limit, p.current ? c.expected : null, c.status)}<div class="s">${tag}${esc(sub)}</div></div></div>`;
}

function catCard(p) {
  if (!p.cats.length && !p.rest) return '';
  const rows = [...p.cats].sort((a, b) => (ORDER[a.status] ?? 9) - (ORDER[b.status] ?? 9) || b.usedPct - a.usedPct).map((c) => paceRow(p, c)).join('');
  return `<div class="card"><h3>분류별 페이스 <span class="h3-note">누르면 예산을 고칠 수 있어요</span></h3>${rows}
    ${p.rest ? paceRow(p, p.rest) : ''}
    <button class="li add-row" data-act="addCat">+ 분류 예산 추가</button></div>`;
}

function recordCard(ui, p, ctx) {
  const items = [];
  if (p.current || p.past) items.push(['무지출 날', `${p.noSpend}일`, p.noSpend ? 'good' : '']);
  if (p.current && p.prevSame != null && p.total) {
    const d = p.total.spent - p.prevSame;
    items.push(['지난달 같은 날보다', `${man(d)} ${d > 0 ? '더' : '덜'}`, d > 0 ? 'bad' : 'good']);
  }
  const plans = coachSettings().plans;
  const n = streak(ctx.mx, plans, ui.year, ui.month);
  items.push(['연속 달성', n ? `${n}개월째` : '이번 달이 첫 도전', n ? 'good' : '']);
  return `<div class="card"><h3>이번 달 기록</h3><div class="coach-stats">${items.map(([l, v, tone]) => `<div><small>${l}</small><b class="${tone}">${esc(v)}</b></div>`).join('')}</div></div>`;
}

/** 6,500,000 -> "6.5백" (백만원 단위, 차트용으로 짧게). */
const baek = (v) => `${(Math.round(v / 100000) / 10).toLocaleString('ko-KR', { maximumFractionDigits: 1 })}백`;

function historyCard(ui, p, ctx) {
  const plans = coachSettings().plans || {};
  const totalB = p.total?.limit || 0;
  const keys = [];
  for (let i = 6; i >= 0; i--) { const q = shiftMonth(ui.year, ui.month, -i); keys.push([q, ymKey(q.year, q.month)]); }
  const vals = keys.map(([q, k]) => ({ q, k, v: ctx.mx.get(k)?.total || 0, plan: plans[k]?.total ?? totalB }));
  const max = Math.max(1, ...vals.map((x) => Math.max(x.v, x.plan))) * 1.15;
  const pastKept = vals.slice(0, 6).filter((x) => x.v > 0 && x.v <= x.plan).length;
  const bars = vals.map((x, i) => {
    const cur = i === vals.length - 1;
    const over = x.v > x.plan;
    return `<div class="hb ${cur ? 'cur' : ''}"><div class="hb-col"><i class="${over ? 'bad' : 'good'}" style="height:${(x.v / max) * 100}%"></i>
      <u style="bottom:${(x.plan / max) * 100}%"></u><em class="${over ? 'exp' : ''}" style="bottom:${(x.v / max) * 100}%">${baek(x.v)}</em></div>
      <small>${x.q.month}월</small></div>`;
  }).join('');
  // Right-hand axis: the budget line's amount at its own height (one label per distinct budget, skipping ones that would overlap).
  const marks = [];
  for (const x of [...vals].reverse()) {
    if (!x.plan) continue;
    const pos = (x.plan / max) * 100;
    if (marks.every((m) => Math.abs(m.pos - pos) >= 9)) marks.push({ pos, v: x.plan });
  }
  const axis = `<div class="hb ax"><div class="hb-col">${marks.map((m) => `<em style="bottom:${m.pos}%">${baek(m.v)}</em>`).join('')}</div><small>&nbsp;</small></div>`;
  return `<div class="card"><h3>최근 6개월</h3><div class="hist">${bars}${axis}</div>
    <div class="coach-legend" style="padding:0 10px 8px">막대 위는 그달 쓴 돈, 오른쪽 숫자는 예산 가로선이에요. 백은 백만원이에요. 지난 6개월 중 ${pastKept}번 예산 안에서 썼어요${vals.slice(0, 6).some((x) => !plans[x.k]) ? ' (기록이 없는 달은 지금 예산 기준)' : ''}.</div></div>`;
}

export function coachView(ui) {
  const ctx = context(ui);
  const budgets = state.budgets;
  const buttons = `<div class="form"><button class="btn" data-act="autoBudget">예산 자동으로 짜기</button>
    <button class="btn ghost" data-act="editBudget">${budgets.some((b) => !b.categoryId) ? '예산 고치기' : '예산 직접 정하기'}</button></div>`;
  if (!budgets.some((b) => !b.categoryId)) {
    return `<div class="card coach-hero"><div class="coach-top"><span class="coach-title">예산 코치</span></div>
      <div class="coach-msg">지난 지출을 보고 이번 달 예산을 짜 드려요. 바짝 절약, 조금 절약, 평소대로, 넉넉하게 중에서 고르면 돼요.</div>
      <div class="coach-legend">예산을 정하면 이 화면에서 지금 페이스, 월말 예상, 오늘 더 써도 되는 돈을 알려 드려요.</div></div>${buttons}`;
  }
  const p = pace({ mx: ctx.mx, h: ctx.h, year: ui.year, month: ui.month, startDay: ctx.sd, today: todayYmd(), budgets, fixed: ctx.fixed, tx: state.tx });
  const now = periodOf(todayYmd(), ctx.sd);
  const isNow = now.year === ui.year && now.month === ui.month;
  const plans = coachSettings().plans || {};
  const renew = isNow && Object.keys(plans).length && !plans[ymKey(ui.year, ui.month)]
    ? `<div class="card coach-renew"><div class="coach-msg">${ui.month}월이 시작됐어요. ${ui.month}월에 맞춰 예산을 새로 짜 볼까요?</div>
      <button class="btn" data-act="autoBudget">${ui.month}월 예산 짜기</button></div>` : '';
  return renew + hero(ui, p) + catCard(p) + recordCard(ui, p, ctx) + historyCard(ui, p, ctx) + buttons;
}

/** Save a set of budgets for every month, and note it as this month's plan. */
async function saveBudgets(total, cats, patch = {}) {
  const keep = new Set();
  const old = new Map(state.budgets.map((b) => [b.categoryId || '', b]));
  const put = async (k, amount) => {
    keep.add(k);
    await store.saveItem('budgets', { ...(old.get(k) || {}), categoryId: k || null, amount });
  };
  await put('', total);
  for (const [c, v] of cats) if (v > 0) await put(c, v);
  for (const [k, b] of old) if (!keep.has(k)) await store.deleteItem('budgets', b.id);
  const p = periodOf(todayYmd(), state.settings.monthStartDay);
  const cs = coachSettings();
  await store.saveSettings({ coach: { ...cs, ...patch, plans: { ...(cs.plans || {}), [ymKey(p.year, p.month)]: { total, level: patch.level ?? cs.level ?? null } } } });
}

/** Called after the manual budget editor saves, so this month keeps a plan too. */
export async function notePlan() {
  const t = state.budgets.find((b) => !b.categoryId);
  if (!t) return;
  const p = periodOf(todayYmd(), state.settings.monthStartDay);
  const cs = coachSettings();
  await store.saveSettings({ coach: { ...cs, plans: { ...(cs.plans || {}), [ymKey(p.year, p.month)]: { total: t.amount, level: null } } } });
}

function basisText(h, M) {
  const ts = h.totalDetail.season;
  const seasonWord = !h.years.length ? '' : ts >= 1.05 ? ` ${M}월은 평소보다 ${Math.round((ts - 1) * 100)}% 더 쓰는 달이에요.`
    : ts <= 0.95 ? ` ${M}월은 평소보다 ${Math.round((1 - ts) * 100)}% 덜 쓰는 달이에요.` : ` ${M}월은 평소와 비슷하게 쓰는 달이에요.`;
  return h.years.length
    ? `최근 1년 월평균에 ${h.years.length > 1 ? '작년과 재작년' : '작년'} ${M}월에 얼마나 더 쓰거나 덜 썼는지를 반영했어요.${seasonWord} 고정비는 최근 6개월 금액으로 잡아요.`
    : `작년 ${M}월 기록이 없어서 최근 1년 월평균으로 잡았어요. 고정비는 최근 6개월 금액으로 잡아요.`;
}

const times = (x) => `${x >= 10 ? Math.round(x) : x.toFixed(1)}배`;

/** One line under a category: what it usually costs and how this month differs. */
function baseText(h, M, r) {
  if (r.fixed) return `최근 6개월 ${won(r.usual)}`;
  const d = r.detail;
  if (!d || !h.years.length) return `월평균 ${won(r.usual)}`;
  const tag = d.season >= 1.2 ? `<span class="tag warn">${M}월엔 평소의 ${times(d.season)}</span>` : d.season <= 0.8 ? `<span class="tag good">${M}월엔 평소의 ${times(d.season)}</span>` : '';
  return `월평균 ${won(d.level)} · 작년 ${M}월 ${won(d.years[0] || 0)} ${tag}`;
}

export function autoBudget(ui) {
  const today = periodOf(todayYmd(), state.settings.monthStartDay);
  const ctx = context({ year: today.year, month: today.month });
  const { h } = ctx;
  let level = coachSettings().level || 'firm';
  const fixed = new Set(ctx.fixed);
  sheet('예산 자동으로 짜기', (body, close) => {
    const draw = () => {
      if (h.months.length < 3) {
        body.innerHTML = `<div class="form"><p class="note">예산을 짜려면 지난 3개월 이상의 지출 기록이 필요해요. 기록이 쌓이면 다시 눌러 주세요.</p></div>`;
        return;
      }
      const s = suggest(h, level, fixed);
      const M = today.month;
      const basisNote = basisText(h, M);
      const baseLine = (r) => baseText(h, M, r);
      const row = (key, name, sub, amount) => `<div class="li auto-row"><div class="l">${name}<div class="s">${sub}</div></div>
        <input inputmode="numeric" data-a="${esc(key)}" value="${Math.round(amount)}"></div>`;
      body.innerHTML = `<div class="form">
        <p class="note">${basisNote}</p>
        <div class="seg levels">${LEVELS.map((l) => `<button class="${l.k === level ? 'on' : ''}" data-l="${l.k}">${l.label}</button>`).join('')}</div>
        <p class="note">${esc(levelOf(level).desc)}. 고정비는 줄이지 않아요. 분류 옆 고정 표시를 누르면 고정비인지 바꿀 수 있어요.</p></div>
        <div class="card">${s.rows.map((r) => row(r.categoryId,
          `${esc(catName(r.categoryId))} <button class="tag fixbtn ${r.fixed ? 'on' : ''}" data-fx="${esc(r.categoryId)}">고정</button>`, baseLine(r), r.amount)).join('')}
        ${row('__rest', '그 밖의 분류', `예상 ${won(s.restUsual)}`, s.rest)}
        <div class="li"><div class="l"><b>${today.month}월 전체 예산</b><div class="s">예상 지출 ${won(s.monthBase)}</div></div><b class="num" data-total></b></div></div>
        <div class="form"><button class="btn" data-save>이 예산으로 시작하기</button>
        <p class="note">달마다 지출이 달라서, 새 달이 시작되면 그 달 기준으로 다시 짜도록 알려 드려요.</p></div>`;
      const sumUp = () => {
        let t = 0;
        for (const i of body.querySelectorAll('[data-a]')) t += Math.max(0, parseAmount(i.value) || 0);
        body.querySelector('[data-total]').textContent = won(t);
        return t;
      };
      sumUp();
      body.querySelectorAll('[data-a]').forEach((i) => i.oninput = sumUp);
      body.querySelectorAll('[data-l]').forEach((b) => b.onclick = () => { level = b.dataset.l; draw(); });
      body.querySelectorAll('[data-fx]').forEach((b) => b.onclick = () => {
        const c = b.dataset.fx;
        if (fixed.has(c)) fixed.delete(c); else fixed.add(c);
        draw();
      });
      body.querySelector('[data-save]').onclick = async () => {
        const total = sumUp();
        if (!(total > 0)) return toast('예산을 넣어 주세요');
        const cats = [...body.querySelectorAll('[data-a]')].filter((i) => i.dataset.a !== '__rest').map((i) => [i.dataset.a, Math.max(0, parseAmount(i.value) || 0)]);
        await saveBudgets(total, cats, { level, fixed: [...fixed] });
        close(); toast(`${levelOf(level).label} 예산으로 시작해요`);
        ui.rerender();
      };
    };
    draw();
  }, { full: true });
}

// ---- Editing a budget after it is made ----
// Same layout as 예산 자동으로 짜기: each category shows what it usually costs and what this month has used,
// with the amount editable in place. 그 밖의 분류 is the part of the total no category budget covers.

/**
 * Open the budget editor.
 * opts.focus: a category id to jump to, or 'rest' for the 그 밖의 분류 row (used when the total is tapped).
 * opts.pick: open with the category picker showing.
 */
export function editPlan(ui, opts = {}) {
  const today = periodOf(todayYmd(), state.settings.monthStartDay);
  const ctx = context({ year: today.year, month: today.month });
  const { h } = ctx;
  const M = today.month;
  const fixed = new Set(ctx.fixed);
  const cs = coachSettings();
  let level = cs.level || null;
  const spentNow = ctx.mx.get(ymKey(today.year, today.month))?.cats || new Map();
  const spentTotal = ctx.mx.get(ymKey(today.year, today.month))?.total || 0;
  const tb = state.budgets.find((b) => !b.categoryId);
  const vals = new Map(state.budgets.filter((b) => b.categoryId).map((b) => [b.categoryId, Math.round(b.amount)]));
  let rest = Math.max(0, Math.round((tb?.amount || 0) - [...vals.values()].reduce((t, v) => t + v, 0)));
  let picking = !!opts.pick;
  let focus = opts.focus || null;
  const hasHistory = h.months.length >= 3;
  let monthBase = h.usualTotal;
  for (const c of fixed) monthBase += (h.recent.get(c) || 0) - (h.usual.get(c) || 0);
  const restUsual = () => Math.max(0, monthBase - [...vals.keys()].reduce((t, c) => t + baseOf(h, c, fixed), 0));
  const suggestFor = (c) => roundBudget(fixed.has(c) ? baseOf(h, c, fixed) : baseOf(h, c, fixed) * (1 - (level ? levelOf(level).cut : 0)));

  sheet(tb ? '예산 고치기' : '예산 직접 정하기', (body, close) => {
    const scroller = () => body.closest('.sheet-body') || body;
    const draw = () => {
      const keepTop = scroller().scrollTop;
      const order = [...vals.keys()].sort((a, b) => baseOf(h, b, fixed) - baseOf(h, a, fixed));
      const row = (c) => {
        const r = { categoryId: c, usual: baseOf(h, c, fixed), fixed: fixed.has(c), detail: h.detail.get(c) };
        const used = Math.round(spentNow.get(c) || 0);
        const over = used > (vals.get(c) || 0);
        return `<div class="li auto-row"><div class="l">${esc(catName(c))} <button class="tag fixbtn ${r.fixed ? 'on' : ''}" data-fx="${esc(c)}">고정</button>
          <div class="s">${baseText(h, M, r)}</div>
          <div class="s">이번 달 지금까지 <span class="${over ? 'exp' : ''}">${won(used)}</span></div></div>
          <input inputmode="numeric" data-a="${esc(c)}" value="${vals.get(c) || 0}"><button class="rm" data-rm="${esc(c)}" aria-label="${esc(catName(c))} 예산 빼기">×</button></div>`;
      };
      const free = sortedCategories('expense').filter((c) => !c.hidden && !vals.has(c.id));
      const picker = picking
        ? (free.length ? `<div class="grid-title">예산을 정할 분류</div><div class="pick-grid">${free.map((c) => `<button data-pick="${esc(c.id)}">${esc(c.name)}</button>`).join('')}</div>`
          : '<div class="empty">모든 분류에 예산이 있어요.</div>')
        : '';
      body.innerHTML = `<div class="form">
        ${hasHistory ? `<p class="note">${basisText(h, M)}</p>
        <div class="seg levels">${LEVELS.map((l) => `<button class="${l.k === level ? 'on' : ''}" data-l="${l.k}">${l.label}</button>`).join('')}</div>
        <p class="note">${level ? `${esc(levelOf(level).desc)}. ` : ''}강도를 누르면 아래 금액을 그 강도에 맞춰 다시 채워요. 금액은 하나씩 직접 고쳐도 돼요.</p>` : ''}
        </div>
        <div class="card">${order.map(row).join('')}
        <button class="li add-row" data-add>${picking ? '분류 고르기 닫기' : '+ 분류 예산 추가'}</button>${picker}
        <div class="li auto-row"><div class="l">그 밖의 분류<div class="s">예산을 따로 정하지 않은 분류 · 예상 ${won(restUsual())}</div></div>
          <input inputmode="numeric" data-a="__rest" value="${rest}"></div>
        <div class="li"><div class="l"><b>${M}월 전체 예산</b><div class="s">예상 지출 ${won(Math.max(0, monthBase))} · 지금까지 ${won(spentTotal)}</div></div><b class="num" data-total></b></div></div>
        <div class="form"><button class="btn" data-save>이대로 저장</button>
        <p class="note">× 를 누르면 그 분류 예산이 빠지고, 그 돈은 그 밖의 분류로 넘어가요. 전체 예산은 분류 예산과 그 밖의 분류를 더한 금액이에요.</p></div>`;
      const sumUp = () => {
        let t = 0;
        for (const i of body.querySelectorAll('[data-a]')) t += Math.max(0, parseAmount(i.value) || 0);
        body.querySelector('[data-total]').textContent = won(t);
        return t;
      };
      sumUp();
      body.querySelectorAll('[data-a]').forEach((i) => i.oninput = () => {
        const v = Math.max(0, parseAmount(i.value) || 0);
        if (i.dataset.a === '__rest') rest = v; else vals.set(i.dataset.a, v);
        sumUp();
      });
      body.querySelectorAll('[data-l]').forEach((b) => b.onclick = () => {
        level = b.dataset.l;
        for (const c of vals.keys()) vals.set(c, suggestFor(c));
        rest = roundBudget(restUsual() * (1 - levelOf(level).cut));
        draw();
      });
      body.querySelectorAll('[data-fx]').forEach((b) => b.onclick = () => {
        const c = b.dataset.fx;
        if (fixed.has(c)) fixed.delete(c); else fixed.add(c);
        draw();
      });
      body.querySelectorAll('[data-rm]').forEach((b) => b.onclick = () => {
        const c = b.dataset.rm;
        rest += vals.get(c) || 0;
        vals.delete(c);
        draw();
      });
      body.querySelector('[data-add]').onclick = () => { picking = !picking; draw(); };
      body.querySelectorAll('[data-pick]').forEach((b) => b.onclick = () => {
        const c = b.dataset.pick;
        const v = suggestFor(c);
        vals.set(c, v);
        rest = Math.max(0, rest - v);
        picking = false; focus = c;
        draw();
      });
      body.querySelector('[data-save]').onclick = async () => {
        const total = sumUp();
        if (!(total > 0)) return toast('예산을 넣어 주세요');
        await saveBudgets(total, [...vals], { fixed: [...fixed], ...(level ? { level } : {}) });
        close(); toast(tb ? '예산을 고쳤어요' : '예산을 정했어요');
        ui?.rerender?.();
      };
      scroller().scrollTop = keepTop;
      if (focus) {
        const key = focus === 'rest' ? '__rest' : focus;
        const input = [...body.querySelectorAll('[data-a]')].find((i) => i.dataset.a === key);
        focus = null;
        if (input) setTimeout(() => { input.scrollIntoView?.({ block: 'center' }); input.focus(); input.select?.(); }, 60);
      }
    };
    draw();
  }, { full: true });
}

export const editCat = (ui, categoryId) => editPlan(ui, { focus: categoryId });
export const editTotal = (ui) => editPlan(ui, { focus: 'rest' });
export const addCat = (ui) => editPlan(ui, { pick: true });
