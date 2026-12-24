// Pieces shared by several screens.
import { state, assetName, catName, realOn, realOut, takeSynced, shownTx } from '../store.js';
import { won, weekday } from '../util.js';
import { esc, icon } from '../ui.js';

export function monthNav(ui) {
  return `<div class="month-nav">
    <button class="icon-btn" data-act="prevMonth" aria-label="이전 달">${icon.left}</button>
    <button class="label" data-act="pickMonth">${ui.year}년 ${ui.month}월</button>
    <button class="icon-btn" data-act="nextMonth" aria-label="다음 달">${icon.right}</button>
  </div>`;
}

export function periodNote(range) {
  if (state.settings.monthStartDay <= 1) return '';
  const f = (s) => `${Number(s.slice(5, 7))}.${Number(s.slice(8, 10))}`;
  return `<div class="sub" style="text-align:center;font-size:12px">${f(range.start)} ~ ${f(range.end)}</div>`;
}

export function sumStrip(t) {
  return `<div class="sumstrip num">
    <div><div class="k">수입</div><div class="v inc">${won(t.income)}</div></div>
    <div><div class="k">지출</div><div class="v exp">${won(t.expense)}</div></div>
    <div><div class="k">합계</div><div class="v">${won(t.income - t.expense)}</div></div>
  </div>`;
}

/**
 * 실제 지출로 보기 switch for a screen, with how many entries in [start, end] it leaves out.
 * label: how the count is described, e.g. '이번 달' or '최근 1년'.
 */
export function realBar(screen, range, label = '') {
  const on = realOn(screen);
  const x = realOut();
  let n = 0, sum = 0;
  for (const e of shownTx()) {
    if (e.date < range.start || e.date > range.end) continue;
    const r = x.get(e.id);
    if (!r) continue;
    n++;
    if (e.type === 'expense') sum += e.amount;
  }
  const what = n ? `${label ? label + ' ' : ''}${n}건${sum ? ` · ${sum >= 10000 ? Math.round(sum / 10000).toLocaleString('ko-KR') + '만원' : won(sum) + '원'}` : ''} ${on ? '빼는 중' : '뺄 수 있음'}` : `${label ? label + ' ' : ''}뺄 내역 없음`;
  return `<div class="realbar ${on ? 'on' : ''}">
    <button class="switch ${on ? 'on' : ''}" data-act="realView" data-screen="${screen}" role="switch" aria-checked="${on}" aria-label="실제 지출로 보기"><i></i></button>
    <span class="rl" data-act="realView" data-screen="${screen}">실제 지출로 보기</span>
    <button class="rn" data-act="realList" data-screen="${screen}" data-s="${range.start}" data-e="${range.end}">${what} ›</button></div>`;
}

let dimIds = null;
/** Rows drawn after this show a 제외 tag when their id is in ids (null: none). */
export function dimRows(ids) { dimIds = ids; }

export function rowHtml(e) {
  let cat, title, meta, cls = '', amt = won(e.amount);
  const memo = e.memo ? ' · ' + e.memo.replace(/\s+/g, ' ') : '';
  if (e.type === 'transfer') {
    cat = '이체';
    title = e.content || `${assetName(e.assetId)} → ${assetName(e.toAssetId)}`;
    meta = `${assetName(e.assetId)} → ${assetName(e.toAssetId)}${memo}`;
  } else if (e.type === 'adjust') {
    cat = '잔액 수정';
    title = e.content || '잔액 수정';
    meta = assetName(e.assetId) + memo;
    cls = e.amount >= 0 ? 'inc' : 'exp';
  } else {
    cat = catName(e.categoryId);
    title = e.content || cat;
    meta = assetName(e.assetId) + memo;
    cls = e.type === 'income' ? 'inc' : 'exp';
  }
  const out = !!dimIds && dimIds.has(e.id);
  return `<div class="row ${out ? 'out' : ''}" data-act="edit" data-id="${esc(e.id)}">
    <div class="cat">${esc(cat)}${out ? '<span class="out-tag">제외</span>' : ''}</div>
    <div class="main"><div class="title">${esc(title)}</div><div class="meta">${esc(meta)}</div></div>
    <div class="amt num ${cls}">${amt}</div>
  </div>`;
}

export function dayGroupHtml(g) {
  const [, m, d] = g.date.split('-');
  const wd = weekday(g.date);
  const wcls = wd === '일' ? 'sun' : wd === '토' ? 'sat' : '';
  return `<div class="day">
    <div class="day-head"><div class="d"><b>${Number(d)}</b><span class="wd ${wcls}">${Number(m)}월 · ${wd}요일</span></div>
      <div class="t num">${g.income ? `<span class="inc">${won(g.income)}</span>` : ''}${g.expense ? `<span class="exp">${won(g.expense)}</span>` : ''}</div></div>
    ${g.items.map(rowHtml).join('')}
  </div>`;
}

/** Month picker sheet body. */
export function pickMonthHtml(ui) {
  let html = '<div class="form"><div class="chips" style="justify-content:center">';
  for (let y = ui.year - 3; y <= ui.year + 1; y++) html += `<button class="chip ${y === ui.year ? 'on' : ''}" data-y="${y}">${y}</button>`;
  html += '</div><div style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px">';
  for (let m = 1; m <= 12; m++) html += `<button class="chip ${m === ui.month ? 'on' : ''}" data-m="${m}" style="text-align:center">${m}월</button>`;
  return html + '</div><button class="btn ghost" data-today style="margin-top:14px">이번 달로</button></div>';
}

export const PALETTE = ['#12a594', '#3e7bfa', '#f5a524', '#e5484d', '#8e4ec6', '#0ea5e9', '#ec4899', '#84cc16', '#a8a29e'];

/** Donut chart SVG for [{amount}] rows (already sorted). */
export function donut(rows, total, size = 180) {
  const r = size / 2 - 14, c = 2 * Math.PI * r, cx = size / 2;
  let off = 0, segs = '';
  if (!total) return `<svg width="${size}" height="${size}"><circle cx="${cx}" cy="${cx}" r="${r}" fill="none" stroke="var(--line)" stroke-width="22"/></svg>`;
  rows.forEach((row, i) => {
    const len = (row.amount / total) * c;
    if (len <= 0) return;
    segs += `<circle cx="${cx}" cy="${cx}" r="${r}" fill="none" stroke="${PALETTE[i % PALETTE.length]}" stroke-width="22"
      stroke-dasharray="${Math.max(len - 1.5, 0.5)} ${c}" stroke-dashoffset="${-off}" transform="rotate(-90 ${cx} ${cx})"/>`;
    off += len;
  });
  return `<svg width="${size}" height="${size}" role="img" aria-label="분류별 비율">${segs}
    <text x="${cx}" y="${cx - 4}" text-anchor="middle" font-size="12" fill="var(--sub)">합계</text>
    <text x="${cx}" y="${cx + 16}" text-anchor="middle" font-size="15" font-weight="700" fill="var(--text)">${won(total)}</text></svg>`;
}

/** One line about balances the last save set from a bank notification, or ''. */
export function syncedNote() {
  const s = takeSynced();
  if (!s.length) return '';
  return s.map((x) => `${x.name} 잔액을 알림대로 ${won(x.balance)}원으로 맞췄어요 (${x.diff > 0 ? '+' : ''}${won(x.diff)})`).join('\n');
}
