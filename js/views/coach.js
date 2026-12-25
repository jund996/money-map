// 예산 코치 (통계 › 예산): where this month stands, what to watch, and a budget built from past spending.
import * as store from '../store.js';
import { state, catName, sortedCategories, viewTx, shownTx, realOn, realOut as realOutMap, lumpOn, lumpCats, instIds } from '../store.js';
import { lumpNow } from './lump.js';
import { won, todayYmd, parseAmount, periodOf, shiftMonth } from '../util.js';
import { esc, sheet, toast } from '../ui.js';
import { LEVELS, levelOf, monthlyExpense, history, suggest, pace, streak, ymKey, baseOf, roundBudget, checkup, overview, steadyDue, steadyLast } from '../coach.js';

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

const nowPeriod = () => periodOf(todayYmd(), state.settings.monthStartDay);

function context(ui) {
  const sd = state.settings.monthStartDay;
  const mx = monthlyExpense(viewTx('budget'), sd);
  const now = nowPeriod();
  const h = history(mx, ui.year, ui.month, ymKey(now.year, now.month));
  return { sd, mx, h, fixed: fixedSet(h) };
}

// ---- Budgets by month ----
// Each budget row carries month 'YYYY-MM'. A month without its own rows uses the latest earlier month's,
// so a budget carries on until a new one is made. Rows from before this change have no month and count
// as the base for months that have nothing earlier.

/** The budget rows that apply to a month: { list, own, from } (from = the month they were made for). */
export function budgetsFor(year, month) {
  const r = rawBudgetsFor(year, month);
  // A category moved to 목돈 예산 is no longer part of the monthly budget: hide its row here
  // (its amount stays in the total as part of 그 밖의 분류 until the budget is saved again).
  const lump = lumpCats();
  return lump.size ? { ...r, list: r.list.filter((b) => !b.categoryId || !lump.has(b.categoryId)) } : r;
}

function rawBudgetsFor(year, month) {
  const k = ymKey(year, month);
  const own = state.budgets.filter((b) => b.month === k);
  if (own.length) return { list: own, own: true, from: k };
  const earlier = [...new Set(state.budgets.map((b) => b.month).filter((m) => m && m < k))].sort().pop();
  if (earlier) return { list: state.budgets.filter((b) => b.month === earlier), own: false, from: earlier };
  // Rows from before budgets were kept by month belong to the month in progress.
  const legacy = state.budgets.filter((b) => !b.month);
  const now = nowPeriod();
  const nowK = ymKey(now.year, now.month);
  return { list: legacy, own: legacy.length > 0 && k === nowK, from: legacy.length && k > nowK ? nowK : null };
}

const totalOf = (list) => list.find((b) => !b.categoryId)?.amount || 0;
const monthOf = (k) => Number(k.slice(5));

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

function hero(ui, p, bf = {}) {
  const t = p.total;
  const st = t.status;
  const pill = st ? `<span class="pill ${TONE[st]}">${LABEL[st]}</span>` : '';
  const lk = coachSettings().plans?.[ymKey(ui.year, ui.month)]?.level;
  const level = lk ? ` · ${levelOf(lk).label}` : '';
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
  const dueList = t.due || [];
  const dueNote = dueList.length ? ` · 아직 안 나간 ${dueList.map((d) => `${esc(d.content || catName(d.categoryId))} ${man(d.amount)}(${d.day}일쯤)`).join(', ')}도 월말 예상에 넣었어요` : '';
  const note = p.current ? `<div class="coach-legend">세로선은 오늘까지 쓰면 딱 맞는 금액이에요 · ${p.totalDays - p.left}일째 / ${p.totalDays}일${dueNote}</div>` : '';
  return `<div class="card coach-hero">
    <div class="coach-top"><span class="coach-title">${ui.month}월 예산${bf.own === false && bf.from ? ` · ${monthOf(bf.from)}월 예산 이어 쓰는 중` : level}</span>${pill}</div>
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
  const plans = {};
  for (let i = 1; i <= 36; i++) {
    const q = shiftMonth(ui.year, ui.month, -i);
    const t = totalOf(budgetsFor(q.year, q.month).list);
    if (t) plans[ymKey(q.year, q.month)] = { total: t };
  }
  const n = streak(ctx.mx, plans, ui.year, ui.month);
  items.push(['연속 달성', n ? `${n}개월째` : '이번 달이 첫 도전', n ? 'good' : '']);
  return `<div class="card"><h3>이번 달 기록</h3><div class="coach-stats">${items.map(([l, v, tone]) => `<div><small>${l}</small><b class="${tone}">${esc(v)}</b></div>`).join('')}</div></div>`;
}

/** 6,500,000 -> "6.5백" (백만원 단위, 차트용으로 짧게). */
const baek = (v) => `${(Math.round(v / 100000) / 10).toLocaleString('ko-KR', { maximumFractionDigits: 1 })}백`;

function historyCard(ui, p, ctx) {
  const keys = [];
  for (let i = 6; i >= 0; i--) { const q = shiftMonth(ui.year, ui.month, -i); keys.push([q, ymKey(q.year, q.month)]); }
  const vals = keys.map(([q, k]) => ({ q, k, v: ctx.mx.get(k)?.total || 0, plan: totalOf(budgetsFor(q.year, q.month).list) }));
  const max = Math.max(1, ...vals.map((x) => Math.max(x.v, x.plan))) * 1.15;
  const pastKept = vals.slice(0, 6).filter((x) => x.plan && x.v > 0 && x.v <= x.plan).length;
  const pastPlanned = vals.slice(0, 6).filter((x) => x.plan).length;
  const bars = vals.map((x, i) => {
    const cur = i === vals.length - 1;
    const over = x.plan > 0 && x.v > x.plan;
    return `<div class="hb ${cur ? 'cur' : ''}"><div class="hb-col"><i class="${over ? 'bad' : 'good'}" style="height:${(x.v / max) * 100}%"></i>
      ${x.plan ? `<u style="bottom:${(x.plan / max) * 100}%"></u>` : ''}<em class="${over ? 'exp' : ''}" style="bottom:${(x.v / max) * 100}%">${baek(x.v)}</em></div>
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
    <div class="coach-legend" style="padding:0 10px 8px">막대 위는 그달 쓴 돈, 오른쪽 숫자는 예산 가로선이에요. 백은 백만원이에요.${pastPlanned ? ` 예산을 세운 지난 ${pastPlanned}달 중 ${pastKept}번 예산 안에서 썼어요.` : ''}</div></div>`;
}

// ---- 한눈에 보기: this month's real spending against the monthly budget, and the lump budget ----

const mw = (v) => `${Math.round(v / 10000).toLocaleString('ko-KR')}만원`;
const ym = (k) => `${k.slice(2, 4)}.${Number(k.slice(5))}`;

/** One line over the month's figure: what went to 목돈 this month, by category, biggest first. */
function lumpOutLine(k, sd) {
  if (!lumpOn()) return '';
  const cats = lumpCats();
  const x = realOn('budget') ? realOutMap() : null;
  const inst = instIds();
  const by = new Map();
  let sum = 0;
  for (const e of shownTx()) {
    if (e.type !== 'expense' || !cats.has(e.categoryId || 'none') || (x && x.has(e.id)) || inst.has(e.id)) continue;
    const p = periodOf(e.date, sd);
    if (ymKey(p.year, p.month) !== k) continue;
    const c = e.categoryId || 'none';
    by.set(c, (by.get(c) || 0) + e.amount);
    sum += e.amount;
  }
  if (!sum) return '<div class="now-lump mut">목돈으로 뺀 지출은 아직 없어요</div>';
  const parts = [...by].sort((a, b) => b[1] - a[1]).map(([c, v]) => `${esc(catName(c === 'none' ? null : c))} ${man(v)}`);
  return `<div class="now-lump">목돈으로 뺀 ${man(sum)}: ${parts.join(' · ')}</div>`;
}

/** One line over the month's figure: installment payments this month, which the monthly budget leaves out. */
function instLine(k, sd) {
  const inst = instIds();
  if (!inst.size) return '';
  const rows = [];
  for (const e of shownTx()) {
    if (!inst.has(e.id)) continue;
    const p = periodOf(e.date, sd);
    if (ymKey(p.year, p.month) === k) rows.push(e);
  }
  if (!rows.length) return '';
  const sum = rows.reduce((t, e) => t + e.amount, 0);
  const names = rows.sort((a, b) => b.amount - a.amount).map((e) => esc(e.content || catName(e.categoryId))).join(' · ');
  return `<div class="now-lump">고정 할부금 ${man(sum)}은 예산과 따로 봐요: ${names}</div>`;
}

function nowCard(ui, ctx, bf, p) {
  const M = ui.month;
  const k = ymKey(ui.year, ui.month);
  const spent = ctx.mx.get(k)?.total || 0;
  const limit = totalOf(bf.list);
  let monthSub;
  const fc = p?.current ? p.total.forecast : null;
  if (!limit) monthSub = '월 예산을 정하면 여기서 남은 돈을 바로 볼 수 있어요.';
  else if (spent > limit) monthSub = `${mw(spent - limit)} 넘었어요.`;
  else monthSub = `${mw(limit - spent)} 남았어요.`;
  if (limit && fc != null) monthSub += fc > limit ? ` 이 속도면 월말 ${mw(fc)}으로 ${mw(fc - limit)} 넘겨요.` : ` 이 속도면 월말 ${mw(fc)}이에요.`;
  const lumpLine = lumpOutLine(k, ctx.sd) + instLine(k, ctx.sd);
  const monthBlk = `<div class="now-blk">
    <div class="now-top"><span>${M}월 실지출${lumpOn() || instIds().size ? ` <small>${[lumpOn() ? '목돈' : '', instIds().size ? '할부금' : ''].filter(Boolean).join('·')} 빼고</small>` : ''}</span><button class="chip sm" data-act="setMonth">${limit ? '예산 고치기' : '예산 정하기'}</button></div>
    ${lumpLine}
    <div class="now-amt"><b class="num ${limit && spent > limit ? 'exp' : ''}">${won(spent)}</b>${limit ? `<span class="mut num"> / ${won(limit)}</span>` : ''}</div>
    ${limit ? pbar(spent, limit, p?.current ? p.total.expected : null, p?.total?.status || (spent > limit ? 'over' : 'track')) : ''}
    <div class="s">${esc(monthSub)}</div></div>`;

  const L = lumpNow(k);
  let lumpBlk;
  if (!L) {
    lumpBlk = `<div class="now-blk"><div class="now-top"><span>목돈 예산</span><button class="chip sm" data-act="editLump">정하기</button></div>
      <div class="s">선물, 여행처럼 가끔 크게 나가는 돈은 1년 목돈 예산으로 따로 모아 보면 월 예산이 훨씬 지키기 쉬워져요.</div></div>`;
  } else {
    const c = L.cycle;
    const usedPct = L.yearly > 0 ? Math.min(100, (L.spent / L.yearly) * 100) : 0;
    const accPct = L.yearly > 0 ? Math.min(100, (L.accrued / L.yearly) * 100) : 0;
    const tone = L.spent > L.yearly ? 'bad' : L.spent > L.accrued ? 'warn' : 'good';
    const lead = !c.elapsed ? `${Number(c.from.slice(5))}월부터 쌓이기 시작해요.`
      : L.left >= 0 ? `쌓인 ${mw(L.accrued)} 중 ${mw(L.spent)} 썼고, ${mw(L.left)}이 남아 있어요.`
        : `쌓인 ${mw(L.accrued)}보다 ${mw(-L.left)} 당겨 썼어요. 남은 ${12 - c.elapsed}달은 목돈을 아끼면 맞출 수 있어요.`;
    const tops = L.byCat.slice(0, 3).map(([cat, v]) => `${esc(catName(cat))} ${mw(v)}`).join(' · ');
    lumpBlk = `<div class="now-blk" data-act="lumpList">
      <div class="now-top"><span>목돈 예산 <small>${ym(c.from)}~${ym(c.to)} · ${c.elapsed}/12달</small></span><button class="chip sm" data-act="editLump">고치기</button></div>
      <div class="now-amt"><b class="num ${L.spent > L.yearly ? 'exp' : ''}">${won(L.spent)}</b><span class="mut num"> / 1년 ${won(L.yearly)}</span></div>
      <div class="pbar ${tone}"><i style="width:${usedPct}%"></i><u style="left:${accPct}%"></u></div>
      <div class="coach-grid three now-grid">
        <div><small>지금까지 쌓인 돈</small><b class="num">${mw(L.accrued)}</b></div>
        <div><small>${L.left >= 0 ? '쓸 수 있는 돈' : '당겨 쓴 돈'}</small><b class="num ${L.left < 0 ? 'exp' : ''}">${mw(Math.abs(L.left))}</b></div>
        <div><small>1년 남은 돈</small><b class="num ${L.yearLeft < 0 ? 'exp' : ''}">${mw(L.yearLeft)}</b></div></div>
      <div class="s">${esc(lead)}</div>
      ${tops ? `<div class="s mut">${tops} · 누르면 내역</div>` : ''}</div>`;
  }

  // The whole year at once: 12 monthly budgets plus the lump budget, against what has gone out so far.
  let yearLine = '';
  if (L && limit && L.cycle.elapsed) {
    // Up to today: earlier months in full, this month by the share of its days gone (lump money the same way).
    const w = p?.current ? p.w : 1;
    let planYear = L.yearly, planSoFar = Math.round((L.yearly / 12) * (L.cycle.elapsed - 1 + w)), used = L.spent;
    L.cycle.months.forEach((mk, i) => {
      const t = totalOf(budgetsFor(Number(mk.slice(0, 4)), Number(mk.slice(5))).list) || limit;
      planYear += t;
      if (i < L.cycle.elapsed) { planSoFar += i === L.cycle.elapsed - 1 ? Math.round(t * w) : t; used += ctx.mx.get(mk)?.total || 0; }
    });
    const gap = planSoFar - used;
    yearLine = `<div class="now-year"><div class="now-top"><span>1년 전체 계획</span><span class="num">${mw(planYear)}</span></div>
      <div class="s">월 예산 12달과 목돈을 더한 금액이에요. ${p?.current ? '오늘까지' : `${M}월까지`} 계획은 ${mw(planSoFar)}이고 실제로는 ${mw(used)} 썼어요 · <b class="${gap < 0 ? 'exp' : 'good'}">${gap < 0 ? `${mw(-gap)} 초과` : `${mw(gap)} 여유`}</b></div></div>`;
  }
  return `<div class="card now-card"><h3>한눈에 보기 <span class="h3-note">${realOn('budget') ? '실제 지출 기준' : '모든 지출 기준'}</span></h3>${monthBlk}${lumpBlk}${yearLine}</div>`;
}

/** A quick sheet for the month's total (the monthly real-spending budget). Category budgets stay as they are. */
export function setMonth(ui) {
  const bf = budgetsFor(ui.year, ui.month);
  const M = ui.month;
  const cats = bf.list.filter((b) => b.categoryId).map((b) => [b.categoryId, Math.round(b.amount)]);
  const catSum = cats.reduce((t, [, v]) => t + v, 0);
  let amount = totalOf(bf.list) || 0;
  const QUICK = [3000000, 3500000, 4000000, 4500000];
  sheet(`${M}월 실지출 예산`, (body, close) => {
    const draw = () => {
      body.innerHTML = `<div class="form">
        <p class="note">${lumpOn() ? '목돈 예산에 넣은 분류와 큰 일회성 지출은 빼고, ' : ''}할부금은 따로 보고, 관리비·보험료 같은 고정비까지 포함해서 한 달에 쓸 돈이에요. 정하면 다음 달에도 그대로 이어져요.</p>
        <div class="field"><label>${M}월 예산</label><input inputmode="numeric" data-amt value="${amount || ''}" placeholder="예: 3500000"></div>
        <div class="chips">${QUICK.map((v) => `<button class="chip sm ${v === amount ? 'on' : ''}" data-v="${v}">${mw(v)}</button>`).join('')}</div>
        ${catSum ? `<p class="note">분류별 예산 ${mw(catSum)}은 그대로 두고 남는 금액이 그 밖의 분류 예산이 돼요. 이보다 적게 정하면 분류별 예산도 같은 비율로 줄여요.</p>` : ''}
        <button class="btn" data-save>이대로 저장</button>
        <button class="btn ghost" data-full>분류별로 자세히 정하기</button></div>`;
      const amt = body.querySelector('[data-amt]');
      amt.oninput = () => { amount = Math.max(0, parseAmount(amt.value) || 0); };
      body.querySelectorAll('[data-v]').forEach((b) => b.onclick = () => { amount = Number(b.dataset.v); draw(); });
      body.querySelector('[data-save]').onclick = async () => {
        if (!(amount > 0)) return toast('예산을 넣어 주세요');
        // Below the category budgets: shrink them in the same ratio as the total, so the rest keeps its share.
        const old = totalOf(bf.list) || catSum;
        const fit = amount < catSum ? cats.map(([c, v]) => [c, roundBudget((v * amount) / old)]) : cats;
        await saveBudgets(ui.year, ui.month, amount, fit, { level: null });
        close(); toast(`${M}월 실지출 예산을 ${mw(amount)}으로 정했어요`);
        ui?.rerender?.();
      };
      body.querySelector('[data-full]').onclick = () => { close(); editPlan(ui); };
    };
    draw();
  });
}

export function coachView(ui) {
  const ctx = context(ui);
  const bf = budgetsFor(ui.year, ui.month);
  const budgets = bf.list;
  const M = ui.month;
  const now = nowPeriod();
  const k = ymKey(ui.year, ui.month), nowK = ymKey(now.year, now.month);
  const next = shiftMonth(now.year, now.month, 1);
  const hasTotal = budgets.some((b) => !b.categoryId);
  const due = steadyDue({ tx: viewTx('budget'), all: shownTx(), catName, year: ui.year, month: ui.month, startDay: ctx.sd, today: todayYmd(), fixed: ctx.fixed });
  const p = hasTotal ? pace({ mx: ctx.mx, h: ctx.h, year: ui.year, month: ui.month, startDay: ctx.sd, today: todayYmd(), budgets, fixed: ctx.fixed, tx: viewTx('budget'), due }) : null;
  const top = nowCard(ui, ctx, bf, p);
  const buttons = `<div class="form"><button class="btn" data-act="autoBudget">${M}월 예산 자동으로 짜기</button>
    <button class="btn ghost" data-act="editBudget">${bf.own ? `${M}월 예산 고치기` : `${M}월 예산 직접 정하기`}</button>
    ${k === nowK ? `<button class="btn ghost" data-act="autoBudgetNext">${next.month}월 예산 미리 짜기</button>` : ''}</div>`;
  if (!hasTotal) {
    const lead = k < nowK ? `${M}월은 예산을 짜지 않은 달이에요.` : `지난 지출을 보고 ${M}월 예산을 짜 드려요. 바짝 절약, 조금 절약, 평소대로, 넉넉하게 중에서 고르면 돼요.`;
    return top + `<div class="card coach-hero"><div class="coach-top"><span class="coach-title">${M}월 예산</span></div>
      <div class="coach-msg">${lead}</div>
      <div class="coach-legend">예산은 달마다 따로 저장돼요. 정하면 이 화면에서 지금 페이스, 월말 예상, 오늘 더 써도 되는 돈을 알려 드려요.</div></div>${buttons}`;
  }
  // A month that is using an earlier month's budget gets a nudge to make its own.
  let renew = '';
  if (!bf.own && k >= nowK) {
    const was = bf.from ? `지금은 ${monthOf(bf.from)}월 예산을 그대로 이어서 쓰고 있어요.` : '';
    const lead = k === nowK ? `${M}월이 시작됐어요. ${was} ${M}월에 맞춰 예산을 새로 짜 볼까요?` : `${M}월 예산을 미리 짜 둘 수 있어요. ${was}`;
    renew = `<div class="card coach-renew"><div class="coach-msg">${lead.replace(/\s+/g, ' ').trim()}</div>
      <button class="btn" data-act="autoBudget">${M}월 예산 짜기</button></div>`;
  }
  return top + renew + hero(ui, p, bf) + catCard(p) + recordCard(ui, p, ctx) + historyCard(ui, p, ctx) + buttons;
}

/** Save the budget for one month (replacing that month's rows only), and note it in the month's plan. */
async function saveBudgets(year, month, total, cats, patch = {}) {
  const k = ymKey(year, month);
  const now = nowPeriod();
  const nowK = ymKey(now.year, now.month);
  // Rows from before budgets were kept by month stand for the month in progress.
  const legacy = state.budgets.filter((b) => !b.month);
  if (legacy.length) {
    const keepLegacy = k !== nowK && !state.budgets.some((b) => b.month === nowK);
    for (const b of legacy) {
      if (keepLegacy) await store.saveItem('budgets', { ...b, month: nowK });
      else await store.deleteItem('budgets', b.id);
    }
  }
  const keep = new Set();
  const old = new Map(state.budgets.filter((b) => b.month === k).map((b) => [b.categoryId || '', b]));
  const put = async (c, amount) => {
    keep.add(c);
    await store.saveItem('budgets', { ...(old.get(c) || {}), categoryId: c || null, amount, month: k });
  };
  await put('', total);
  for (const [c, v] of cats) if (v > 0) await put(c, v);
  for (const [c, b] of old) if (!keep.has(c)) await store.deleteItem('budgets', b.id);
  const cs = coachSettings();
  await store.saveSettings({ coach: { ...cs, ...patch, plans: { ...(cs.plans || {}), [k]: { total, level: 'level' in patch ? patch.level : cs.level ?? null } } } });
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
  if (r.steady) return `지난달 정기 지출(할부금 등) ${won(r.steady)} 포함 · 월평균 ${won(r.detail?.level ?? r.usual)}`;
  if (r.fixed) return `최근 6개월 ${won(r.usual)}`;
  const d = r.detail;
  if (!d || !h.years.length) return `월평균 ${won(r.usual)}`;
  const tag = d.season >= 1.2 ? `<span class="tag warn">${M}월엔 평소의 ${times(d.season)}</span>` : d.season <= 0.8 ? `<span class="tag good">${M}월엔 평소의 ${times(d.season)}</span>` : '';
  return `월평균 ${won(d.level)} · 작년 ${M}월 ${won(d.years[0] || 0)} ${tag}`;
}

export function autoBudget(ui, target = null) {
  const today = target || { year: ui.year, month: ui.month };
  const ctx = context({ year: today.year, month: today.month });
  const { h } = ctx;
  let level = coachSettings().level || 'firm';
  const fixed = new Set(ctx.fixed);
  sheet(`${today.month}월 예산 자동으로 짜기`, (body, close) => {
    const draw = () => {
      if (h.months.length < 3) {
        body.innerHTML = `<div class="form"><p class="note">예산을 짜려면 지난 3개월 이상의 지출 기록이 필요해요. 기록이 쌓이면 다시 눌러 주세요.</p></div>`;
        return;
      }
      const steady = steadyLast({ tx: viewTx('budget'), year: today.year, month: today.month, startDay: ctx.sd });
      const s = suggest(h, level, fixed, steady);
      const M = today.month;
      const steadyRows = s.rows.filter((r) => r.steady > 0);
      const basisNote = basisText(h, M);
      const baseLine = (r) => baseText(h, M, r);
      const row = (key, name, sub, amount) => `<div class="li auto-row"><div class="l">${name}<div class="s">${sub}</div></div>
        <input inputmode="numeric" data-a="${esc(key)}" value="${Math.round(amount)}"></div>`;
      body.innerHTML = `<div class="form">
        <p class="note">${basisNote}</p>
        <div class="seg levels">${LEVELS.map((l) => `<button class="${l.k === level ? 'on' : ''}" data-l="${l.k}">${l.label}</button>`).join('')}</div>
        <p class="note">${esc(levelOf(level).desc)}. 고정비는 줄이지 않아요. 분류 옆 고정 표시를 누르면 고정비인지 바꿀 수 있어요.${steadyRows.length ? ` 지난달 나간 할부금 같은 정기 지출(${steadyRows.map((r) => `${esc(catName(r.categoryId))} ${man(r.steady)}`).join(', ')})은 줄이지 않고 그대로 넣었어요.` : ''}</p></div>
        <div class="card">${s.rows.map((r) => row(r.categoryId,
          `${esc(catName(r.categoryId))} <button class="tag fixbtn ${r.fixed ? 'on' : ''}" data-fx="${esc(r.categoryId)}">고정</button>`, baseLine(r), r.amount)).join('')}
        ${row('__rest', '그 밖의 분류', `예상 ${won(s.restUsual)}`, s.rest)}
        <div class="li"><div class="l"><b>${today.month}월 전체 예산</b><div class="s">예상 지출 ${won(s.monthBase)}</div></div><b class="num" data-total></b></div></div>
        <div class="form"><button class="btn" data-save>${today.month}월 예산으로 저장</button>
        <p class="note">예산은 달마다 따로 저장돼요. 다음 달 예산을 짜기 전까지는 이 예산을 이어서 써요.</p></div>`;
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
        await saveBudgets(today.year, today.month, total, cats, { level, fixed: [...fixed] });
        close(); toast(target ? `${today.month}월 예산을 저장했어요. 위에서 ${today.month}월로 넘기면 볼 수 있어요` : `${today.month}월은 ${levelOf(level).label} 예산으로 가요`);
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
  const today = { year: ui.year, month: ui.month };
  const bf = budgetsFor(today.year, today.month);
  const ctx = context({ year: today.year, month: today.month });
  const { h } = ctx;
  const M = today.month;
  const fixed = new Set(ctx.fixed);
  const cs = coachSettings();
  let level = cs.level || null;
  const spentNow = ctx.mx.get(ymKey(today.year, today.month))?.cats || new Map();
  const spentTotal = ctx.mx.get(ymKey(today.year, today.month))?.total || 0;
  const tb = bf.list.find((b) => !b.categoryId);
  const vals = new Map(bf.list.filter((b) => b.categoryId).map((b) => [b.categoryId, Math.round(b.amount)]));
  let rest = Math.max(0, Math.round((tb?.amount || 0) - [...vals.values()].reduce((t, v) => t + v, 0)));
  let picking = !!opts.pick;
  let focus = opts.focus || null;
  const hasHistory = h.months.length >= 3;
  let monthBase = h.usualTotal;
  for (const c of fixed) monthBase += (h.recent.get(c) || 0) - (h.usual.get(c) || 0);
  // A regular payment that started lately (an installment) adds to the month on top of the usual.
  const steady = steadyLast({ tx: viewTx('budget'), year: today.year, month: today.month, startDay: ctx.sd });
  for (const [c, v] of steady) if (!fixed.has(c) && v > baseOf(h, c, fixed)) monthBase += v;
  const restUsual = () => Math.max(0, monthBase - [...vals.keys()].reduce((t, c) => t + baseOf(h, c, fixed), 0));
  const suggestFor = (c) => roundBudget(fixed.has(c) ? baseOf(h, c, fixed) : baseOf(h, c, fixed) * (1 - (level ? levelOf(level).cut : 0)));

  sheet(bf.own ? `${M}월 예산 고치기` : `${M}월 예산 직접 정하기`, (body, close) => {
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
          <div class="s">${M}월 지금까지 <span class="${over ? 'exp' : ''}">${won(used)}</span></div></div>
          <input inputmode="numeric" data-a="${esc(c)}" value="${vals.get(c) || 0}"><button class="rm" data-rm="${esc(c)}" aria-label="${esc(catName(c))} 예산 빼기">×</button></div>`;
      };
      const lump = lumpCats();
      const free = sortedCategories('expense').filter((c) => !c.hidden && !vals.has(c.id) && !lump.has(c.id));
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
        ${!bf.own && bf.from ? `<p class="note">${monthOf(bf.from)}월 예산을 불러왔어요. 저장하면 ${M}월 예산으로 따로 남아요.</p>` : ''}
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
        await saveBudgets(today.year, today.month, total, [...vals], { fixed: [...fixed], ...(level ? { level } : {}) });
        close(); toast(bf.own ? `${M}월 예산을 고쳤어요` : `${M}월 예산을 정했어요`);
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

// ---- 점검: what is off this month and where to cut back ----

/** '이에요' after a final consonant, '예요' after a vowel. */
const iyeyo = (w) => {
  const ch = (w || '').trim().slice(-1).charCodeAt(0);
  if (ch >= 0xac00 && ch <= 0xd7a3) return (ch - 0xac00) % 28 ? '이에요' : '예요';
  return '이에요';
};
const md = (ymd) => `${Number(ymd.slice(5, 7))}/${Number(ymd.slice(8, 10))}`;

export function checkView(ui) {
  const ctx = context(ui);
  const M = ui.month;
  const bf = budgetsFor(ui.year, ui.month);
  const p = pace({ mx: ctx.mx, h: ctx.h, year: ui.year, month: ui.month, startDay: ctx.sd, today: todayYmd(), budgets: bf.list, fixed: ctx.fixed, tx: viewTx('budget') });
  const card = (msg) => `<div class="card coach-hero"><div class="coach-top"><span class="coach-title">${M}월 점검</span></div><div class="coach-msg">${msg}</div></div>`;
  if (!p.current && !p.past) return card('아직 시작 전인 달이에요. 달이 시작되면 쓰는 대로 점검해 드려요.');
  if (ctx.h.months.length < 3) return card('점검하려면 지난 3개월 이상의 지출 기록이 필요해요.');
  const c = checkup({ mx: ctx.mx, h: ctx.h, p, year: ui.year, month: ui.month, tx: viewTx('budget'), fixed: ctx.fixed, startDay: ctx.sd, today: todayYmd() });
  const now = p.current;
  const shown = c.problems.slice(0, 5);
  const base = p.total ? p.total.limit : c.usualTotal;
  const gap = c.forecastTotal - base;
  const against = p.total ? '예산' : '평소';
  let head = gap > 0
    ? `${M}월은 ${now ? '이 속도면 ' : ''}${against}보다 ${man(gap)} 더 ${now ? '쓰게 돼요' : '썼어요'}.`
    : `${M}월은 ${against}보다 ${man(-gap)} 덜 ${now ? '쓸 것 같아요' : '썼어요'}.`;
  if (gap > 0 && c.problems[0]) { const n = catName(c.problems[0].row.categoryId); head += ` 가장 큰 원인은 ${n}${iyeyo(n)}.`; }
  const tone = gap > base * 0.1 ? 'bad' : gap > 0 ? 'warn' : 'good';
  const hero = `<div class="card coach-hero"><div class="coach-top"><span class="coach-title">${M}월 점검</span>
      <span class="pill ${tone}">${tone === 'good' ? '양호' : tone === 'warn' ? '주의' : '위험'}</span></div>
    <div class="coach-msg">${esc(head)}</div>
    <div class="coach-grid">
      <div><small>${now ? '월말 예상' : '쓴 돈'}</small><b class="num ${gap > 0 ? 'exp' : ''}">${won(c.forecastTotal)}</b></div>
      <div><small>${p.total ? `${M}월 예산` : '평소 한 달'}</small><b class="num">${won(base)}</b></div>
      <div><small>눈여겨볼 점</small><b class="num">${shown.length + c.often.length + (c.small.n >= 15 ? 1 : 0)}개</b></div></div></div>`;

  // 눈여겨볼 점
  const issue = (name, tag, toneT, lines) => `<div class="li check-row"><div class="l"><div class="coach-row"><span>${name}</span>${tag ? `<span class="tag ${toneT}">${tag}</span>` : ''}</div>
    ${lines.filter(Boolean).map((l) => `<div class="s">${l}</div>`).join('')}</div></div>`;
  const items = shown.map((pr) => {
    const x = pr.row;
    const name = esc(catName(x.categoryId));
    let tag, toneT, line;
    if (pr.kind === 'over') { tag = '초과'; toneT = 'bad'; line = `예산 ${won(x.limit)}원을 ${man(pr.amount)} 넘었어요.`; }
    else if (pr.kind === 'pace') { tag = '주의'; toneT = 'warn'; line = `이 속도면 월말 ${man(x.forecast)}, 예산보다 ${man(pr.amount)} 더 써요.`; }
    else if (pr.kind === 'new') { tag = '평소엔 없던 지출'; toneT = 'warn'; line = `${now ? '이 속도면 ' : ''}${man(x.forecast)}을 ${now ? '쓰게 돼요' : '썼어요'}. 평소엔 거의 안 쓰던 분류예요.`; }
    else { tag = '평소보다 많음'; toneT = 'warn'; line = `${now ? '이 속도면 월말 ' : ''}${man(x.forecast)}, 평소 한 달 ${man(x.usual)}보다 ${man(pr.amount)} 많아요.`; }
    const big = pr.big.map((e) => `${md(e.date)} '${esc(e.content || catName(x.categoryId))}' ${won(e.amount)}원 한 건이 컸어요. 자주 있는 지출이 아니면 크게 걱정하지 않아도 돼요.`);
    return issue(name, tag, toneT, [line, ...big]);
  });
  for (const x of c.often) {
    items.push(issue(esc(catName(x.categoryId)), '잦음', 'warn',
      [`이번 달 벌써 ${x.count}번이에요. ${now ? `이 속도면 ${Math.round(x.countForecast)}번, ` : ''}평소엔 한 달 ${Math.round(x.avgCount)}번이에요.`]));
  }
  if (c.small.n >= 15) items.push(issue('1만원 안 되는 지출', '자잘한 지출', 'warn', [`${now ? '이번 달 지금까지 ' : ''}${c.small.n}건, 합계 ${won(c.small.sum)}원이에요. 하나하나는 작아도 모이면 커요.`]));
  const issues = `<div class="card"><h3>눈여겨볼 점</h3>${items.length ? items.join('') : '<div class="li"><div class="l"><div class="s">크게 눈에 띄는 문제는 없어요. 지금처럼 가면 돼요.</div></div></div>'}</div>`;

  // 이렇게 줄여 보세요
  const cutRows = c.cuts.map((cu) => {
    const x = cu.row;
    const name = esc(catName(x.categoryId));
    const goal = x.limit != null ? '예산' : '평소';
    let line;
    if (cu.kind === 'habit') line = `평소 한 달 ${man(x.usual)}. 10%만 줄여도 한 달 ${man(cu.save)}, 1년이면 ${man(cu.save * 12)} 아껴요.`;
    else if (!now) line = `다음 달엔 ${goal}만큼만 쓰면 ${man(cu.save)} 아낄 수 있어요.`;
    else if (cu.daily > 0) line = `남은 ${p.left + 1}일 동안 하루 ${man(cu.daily)} 안쪽으로 쓰면 ${goal} 수준에 맞춰요. 이대로 가는 것보다 ${man(cu.save)} 아껴요.`;
    else line = `이미 ${goal}만큼 썼어요. 남은 ${p.left + 1}일은 꼭 필요할 때만 쓰면 ${man(cu.save)}까지 아낄 수 있어요.`;
    return `<div class="li check-row"><div class="l"><div class="coach-row"><span>${name}</span><span class="num good">${man(cu.save)}${cu.kind === 'habit' ? '/월' : ''}</span></div><div class="s">${line}</div></div></div>`;
  }).join('');
  const cuts = cutRows ? `<div class="card"><h3>이렇게 줄여 보세요 <span class="h3-note">오른쪽은 아낄 수 있는 돈</span></h3>${cutRows}</div>` : '';

  const places = c.places.length ? `<div class="card"><h3>${M}월에 많이 쓴 곳 <span class="h3-note">고정비 빼고</span></h3>${c.places.map((x) => `<div class="li"><div class="l">${esc(x.name)}<div class="s">${esc(catName(x.categoryId))} · ${x.n}건</div></div><div class="r num exp">${won(x.sum)}</div></div>`).join('')}</div>` : '';

  const fx = c.fixed;
  const fixedCard = fx.rows.length ? `<div class="card"><h3>고정비 <span class="h3-note">한 달 ${man(fx.total)} · 지출의 ${Math.round(fx.share * 100)}%</span></h3>
    ${fx.rows.map((x) => `<div class="li"><div class="l">${esc(catName(x.categoryId))}</div><div class="r num">${won(x.usual)}</div></div>`).join('')}
    <div class="coach-legend" style="padding:6px 16px 10px">고정비는 한 번 줄이면 매달 아껴져요. 안 쓰는 구독이나 더 싼 요금제가 있는지 확인해 보세요.</div></div>` : '';

  const good = c.good.length ? `<div class="card"><h3>잘하고 있어요</h3>${c.good.map((x) => `<div class="li"><div class="l">${esc(catName(x.categoryId))}<div class="s">평소 한 달 ${man(x.usual)}보다 ${man(x.usual - x.forecast)} 덜 ${now ? '쓸 것 같아요' : '썼어요'}</div></div><span class="tag good">절약</span></div>`).join('')}</div>` : '';

  return overviewCard(ctx) + hero + issues + cuts + places + fixedCard + good;
}

/** 지난 1년 지출 진단: the whole year at a glance, with the main problems and what to try. */
function overviewCard(ctx) {
  const now = nowPeriod();
  const o = overview({ mx: ctx.mx, tx: viewTx('budget'), startDay: ctx.sd, nowYear: now.year, nowMonth: now.month, fixed: ctx.fixed, nameOf: catName });
  if (!o) return '';
  const names = (rows) => rows.map((r) => catName(r.categoryId)).join(', ');
  const pct = (v) => `${Math.round(v * 100)}%`;
  const found = [];
  if (o.big.share >= 0.2 && o.big.n) {
    found.push({ t: '큰 지출 몇 건이 평균을 끌어올려요',
      a: `100만원 넘는 지출 ${o.big.n}건이 1년 지출의 ${pct(o.big.share)}예요${o.big.cats.length ? `(주로 ${esc(names(o.big.cats))})` : ''}. 이것만 빼면 한 달 평균이 ${man(o.avg)}에서 ${man(o.big.avgWithout)}으로 내려가요.`,
      b: `목돈 지출은 생활비와 나눠서, 1년 계획으로 미리 모아 두는 게 좋아요.${realOn('budget') ? '' : ' 위쪽 "실제 지출로 보기"를 켜면 이런 지출을 빼고 볼 수 있어요.'}` });
  }
  if (o.back.share >= 0.03) {
    const parts = [];
    if (o.back.pairs) parts.push(`같은 금액을 나중에 돌려받은 지출 ${o.back.pairs}건(${man(o.back.pairSum)})`);
    if (o.back.refunds) parts.push(`환불·환급으로 들어온 돈 ${o.back.refunds}건(${man(o.back.refundSum)})`);
    found.push({ t: '돌려받은 돈이 지출에 그대로 남아 있어요',
      a: `${parts.join('과 ')}이 있어요. 실제로 쓴 돈은 1년 지출보다 최대 ${pct(o.back.share)} 적어요.`,
      b: realOn('budget') ? '돌려받은 돈의 원래 지출 내역을 열어 \'실제 지출\'에서 빼기를 고르면 합계에서 빠져요.' : '위쪽 "실제 지출로 보기"를 켜면 같은 금액을 돌려받은 지출은 자동으로 빠져요.' });
  }
  if (o.growth && o.growth.rate >= 0.1) {
    const ups = o.growth.ups.slice(0, 2);
    found.push({ t: `1년 전보다 ${pct(o.growth.rate)} 더 썼어요`,
      a: `${man(o.growth.prevTotal)}에서 ${man(o.total)}으로 늘었어요.${ups.length ? ` 많이 늘어난 건 ${ups.map((u) => `${esc(catName(u.categoryId))}(+${man(u.diff)})`).join(', ')}이에요.` : ''}`,
      b: ups.length ? `${esc(catName(ups[0].categoryId))}${ups[0].after > 0 ? '부터' : ''} 예산을 따로 정해 두면 늘어나는 걸 막을 수 있어요.` : '늘어난 분류부터 예산을 정해 보세요.' });
  }
  if (o.etc.share >= 0.08) {
    found.push({ t: `'기타'로 적은 지출이 ${pct(o.etc.share)}예요`,
      a: `1년에 ${man(o.etc.sum)}이 어디에 쓰였는지 분류로는 안 보여요. 줄일 곳을 찾기 어려워져요.`,
      b: '기타에 자주 적는 내용은 새 분류로 만들어 두세요.' });
  }
  const top = o.top[0];
  if (found.length < 4 && top && top.share >= 0.12 && !o.big.cats.some((c) => c.categoryId === top.categoryId)) {
    const n = catName(top.categoryId);
    found.push({ t: `${esc(n)}${iyeyo(n) === '이에요' ? '이' : '가'} 지출에서 가장 커요`, a: `1년 지출의 ${pct(top.share)}, 한 달 ${man(top.sum / o.keys.length)} 꼴이에요.`, b: `${esc(n)} 예산을 정해서 페이스를 지켜보세요.` });
  }
  if (found.length < 4 && o.fixed.share >= 0.3) {
    found.push({ t: `고정비가 지출의 ${pct(o.fixed.share)}예요`, a: `매달 ${man(o.fixed.monthly)} 정도가 고정으로 나가요.`, b: '안 쓰는 구독이나 더 싼 요금제가 있는지 확인해 보세요.' });
  }
  const first = (k) => `${Number(k.slice(2, 4))}년 ${Number(k.slice(5, 7))}월`;
  const head = o.median < o.avg * 0.85
    ? `한 달 평균 ${man(o.avg)}이지만, 보통 달은 ${man(o.median)} 정도 써요. 큰 지출이 있는 달이 평균을 끌어올려요.`
    : `한 달 평균 ${man(o.avg)}, 보통 달은 ${man(o.median)} 정도 써요.`;
  const rows = found.slice(0, 4).map((f, i) => `<div class="li check-row"><div class="l"><div class="coach-row"><span>${i + 1}. ${f.t}</span></div>
    <div class="s">${f.a}</div><div class="s ov-tip">${f.b}</div></div></div>`).join('');
  return `<div class="card ov-card"><h3>지난 1년 지출 진단 <span class="h3-note">${first(o.keys[0])} ~ ${first(o.keys[o.keys.length - 1])}${realOn('budget') ? ' · 실제 지출 기준' : ''}${lumpOn() ? ' · 목돈 빼고' : ''}</span></h3>
    <div class="coach-msg ov-head">${esc(head)}</div>
    ${rows || '<div class="li"><div class="l"><div class="s">1년 전체로 보면 크게 눈에 띄는 문제는 없어요.</div></div></div>'}</div>`;
}
