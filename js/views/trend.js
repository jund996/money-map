// 통계 › 트렌드: monthly spending by category group over 12 months, with the change on the same month a year before.
import * as store from '../store.js';
import { state, catName, viewTx, derived } from '../store.js';
import { periodOf, periodRange, shiftMonth, todayYmd } from '../util.js';
import { esc, sheet, toast } from '../ui.js';
import { GROUPS, groupOf } from '../groups.js';
import { trendSeries } from '../trend.js';

const pad = (n) => String(n).padStart(2, '0');
const ymKey = (y, m) => `${y}-${pad(m)}`;
const manw = (v) => Math.round(v / 10000).toLocaleString('ko-KR');
const pct = (r) => `${r > 0 ? '+' : ''}${(r * 100).toFixed(Math.abs(r) < 0.1 ? 1 : 0)}%`;
const groupName = (id) => GROUPS.find((g) => g.id === id)?.name || '기타';
const groupMap = () => state.settings.catGroups || {};
const hasFinal = (w) => { const c = (w || '').trim().slice(-1).charCodeAt(0); return c >= 0xac00 && c <= 0xd7a3 && (c - 0xac00) % 28 !== 0; };
const eul = (w) => `${w}${hasFinal(w) ? '을' : '를'}`;
const euro = (w) => { const c = (w || '').trim().slice(-1).charCodeAt(0); const f = c >= 0xac00 && c <= 0xd7a3 ? (c - 0xac00) % 28 : 0; return `${w}${f && f !== 8 ? '으로' : '로'}`; };

/** The group of an entry's category. */
function keyOf(e) {
  return groupOf(derived().catById.get(e.categoryId) || { id: e.categoryId, name: catName(e.categoryId) }, groupMap());
}

/** Two lines over 12 months: spending (top band, values in 만원) and the change on a year before (bottom band, %). */
function lineChart(months, vals, yoy, partial) {
  const W = 360, x0 = 20, x1 = 340, step = (x1 - x0) / 11;
  const X = (i) => x0 + i * step;
  const band = (list, top, bottom) => {
    const nums = list.filter((v) => v != null);
    if (!nums.length) return () => null;
    let lo = Math.min(...nums), hi = Math.max(...nums);
    if (hi === lo) { hi += 1; lo -= 1; }
    return (v) => (v == null ? null : bottom - ((v - lo) / (hi - lo)) * (bottom - top));
  };
  const Y = band(vals, 26, 84);
  const Z = band(yoy, 118, 160);
  const path = (ys) => {
    let d = '', on = false;
    ys.forEach((y, i) => { if (y == null) { on = false; return; } d += `${on ? 'L' : 'M'}${X(i).toFixed(1)},${y.toFixed(1)}`; on = true; });
    return d;
  };
  const ys = vals.map(Y), zs = yoy.map(Z);
  const dots = (arr, cls) => arr.map((y, i) => (y == null ? '' : `<circle class="${cls}" cx="${X(i).toFixed(1)}" cy="${y.toFixed(1)}" r="2.2"/>`)).join('');
  const vLabels = vals.map((v, i) => `<text class="tv" x="${X(i).toFixed(1)}" y="${(ys[i] - 6).toFixed(1)}">${manw(v)}</text>`).join('');
  const zLabels = yoy.map((r, i) => (r == null ? '' : `<text class="tz ${r > 0 ? 'up' : 'down'}" x="${X(i).toFixed(1)}" y="${(zs[i] + 12).toFixed(1)}">${pct(r)}</text>`)).join('');
  const zero = Z(0);
  const zeroLine = zero != null && zero >= 118 && zero <= 160 ? `<line class="zl" x1="${x0}" x2="${x1}" y1="${zero}" y2="${zero}"/>` : '';
  const xLabels = months.map((k, i) => {
    const m = Number(k.slice(5));
    const t = i === 0 || m === 1 ? `${k.slice(2, 4)}.${m}` : `${m}월`;
    return `<text class="tx" x="${X(i).toFixed(1)}" y="188">${t}${partial && i === 11 ? '*' : ''}</text>`;
  }).join('');
  return `<svg class="tchart" viewBox="0 0 ${W} 196" preserveAspectRatio="xMidYMid meet" role="img" aria-label="월별 지출과 작년 대비 증감률">
    ${zeroLine}<path class="lz" d="${path(zs)}"/><path class="lv" d="${path(ys)}"/>${dots(zs, 'dz')}${dots(ys, 'dv')}${vLabels}${zLabels}${xLabels}</svg>`;
}

function card(name, s, months, partial, prevFull, extra = '') {
  const last = s.vals[11];
  const y = s.yoy[11];
  const sum = s.vals.reduce((t, v) => t + v, 0);
  const prevSum = s.prev.reduce((t, v) => t + v, 0);
  const full = prevFull && prevSum > 0;
  const yr = full ? (sum - prevSum) / prevSum : null;
  const tag = y == null ? '' : `<span class="yoy ${y > 0 ? 'up' : 'down'}">${pct(y)}</span>`;
  return `<div class="card trend-card"><div class="trend-head"><span class="tname">${esc(name)}</span>
      <span class="tnow"><span class="num">${Number(months[11].slice(5))}월 ${manw(last)}만원</span>${tag}</span></div>
    ${lineChart(months, s.vals, s.yoy, partial)}
    <div class="s">최근 12달 ${manw(sum)}만원${yr != null ? ` · 그 전 12달보다 <b class="${yr > 0 ? 'up' : 'down'}">${pct(yr)}</b>` : ''}${extra}</div></div>`;
}

export function trendView(ui) {
  const sd = state.settings.monthStartDay;
  const tx = viewTx('stats');
  const first = state.tx.reduce((m, e) => (!m || e.date < m ? e.date : m), '');
  const fp = first ? periodOf(first, sd) : null;
  const t = trendSeries(tx, { year: ui.year, month: ui.month, startDay: sd, keyOf, first: fp ? ymKey(fp.year, fp.month) : null });
  const p0 = shiftMonth(ui.year, ui.month, -23);
  const prevFull = !!fp && ymKey(fp.year, fp.month) <= ymKey(p0.year, p0.month);
  const r = periodRange(ui.year, ui.month, sd);
  const today = todayYmd();
  const partial = today >= r.start && today <= r.end;
  // Top categories of each group over the 12 months.
  const start = periodRange(...Object.values(shiftMonth(ui.year, ui.month, -11)), sd).start;
  const byCat = new Map();
  for (const e of tx) {
    if (e.type !== 'expense' || e.date < start || e.date > r.end) continue;
    const c = e.categoryId || 'none';
    byCat.set(c, (byCat.get(c) || 0) + e.amount);
  }
  const tops = new Map();
  for (const [c, v] of [...byCat].sort((a, b) => b[1] - a[1])) {
    const g = keyOf({ categoryId: c === 'none' ? null : c });
    if (!tops.has(g)) tops.set(g, []);
    if (tops.get(g).length < 3) tops.get(g).push(catName(c === 'none' ? null : c));
  }
  const groups = [...t.series].map(([g, s]) => ({ g, s, sum: s.vals.reduce((a, v) => a + v, 0) }))
    .filter((x) => x.sum > 0).sort((a, b) => b.sum - a.sum);
  const legend = `<div class="trend-legend"><span><i class="lv"></i>지출 (만원)</span><span><i class="lz"></i>작년 같은 달 대비</span>${partial ? `<span class="mut">* ${Number(today.slice(8))}일까지</span>` : ''}</div>`;
  return `${legend}${card('전체 지출', t.total, t.months, partial, prevFull)}
    ${groups.map((x) => card(groupName(x.g), x.s, t.months, partial, prevFull, tops.get(x.g)?.length ? ` · ${tops.get(x.g).map(esc).join(', ')}` : '')).join('')}
    <div class="form"><button class="btn ghost" data-act="editGroups">분류 묶음 고치기</button>
    <p class="note">분류를 성격이 비슷한 묶음으로 모아서 보여 줘요. 묶음을 바꾸려면 위 버튼을 누르세요.</p></div>`;
}

/** Move categories between groups. */
export function editGroups(ui) {
  let moving = null;
  sheet('분류 묶음 고치기', (body) => {
    const draw = () => {
      const map = groupMap();
      const cats = state.categories.filter((c) => c.type === 'expense').sort((a, b) => a.order - b.order);
      const by = new Map(GROUPS.map((g) => [g.id, []]));
      for (const c of cats) by.get(groupOf(c, map)).push(c);
      const bar = moving ? `<div class="group-move"><div class="note"><b>${esc(eul(catName(moving)))}</b> 어느 묶음으로 옮길까요?</div>
        <div class="chips">${GROUPS.map((g) => `<button class="chip sm ${groupOf(cats.find((c) => c.id === moving), map) === g.id ? 'on' : ''}" data-g="${g.id}">${esc(g.name)}</button>`).join('')}
        <button class="chip sm" data-cancel>취소</button></div></div>` : '<p class="note" style="padding:0 16px">옮길 분류를 누르세요.</p>';
      body.innerHTML = `${bar}${GROUPS.map((g) => `<div class="card"><h3>${esc(g.name)} <span class="h3-note">${by.get(g.id).length}개</span></h3>
        <div class="chips" style="padding:4px 12px 10px">${by.get(g.id).map((c) => `<button class="chip sm ${c.id === moving ? 'on' : ''}" data-c="${esc(c.id)}">${esc(c.name)}</button>`).join('') || '<span class="mut">비어 있어요</span>'}</div></div>`).join('')}
        <div class="form"><button class="btn ghost" data-reset>처음 묶음으로 되돌리기</button></div>`;
      body.querySelectorAll('[data-c]').forEach((b) => b.onclick = () => { moving = b.dataset.c; draw(); body.closest('.sheet-body')?.scrollTo?.(0, 0); });
      body.querySelectorAll('[data-g]').forEach((b) => b.onclick = async () => {
        await store.saveSettings({ catGroups: { ...groupMap(), [moving]: b.dataset.g } });
        toast(`${eul(catName(moving))} ${euro(groupName(b.dataset.g))} 옮겼어요`);
        moving = null; draw(); ui?.rerender?.();
      });
      body.querySelector('[data-cancel]')?.addEventListener('click', () => { moving = null; draw(); });
      body.querySelector('[data-reset]').onclick = async () => {
        await store.saveSettings({ catGroups: {} });
        moving = null; draw(); ui?.rerender?.(); toast('처음 묶음으로 되돌렸어요');
      };
    };
    draw();
  }, { full: true });
}
