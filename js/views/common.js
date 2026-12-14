// Pieces shared by several screens.
import { state, assetName, catName } from '../store.js';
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
  return `<div class="row" data-act="edit" data-id="${esc(e.id)}">
    <div class="cat">${esc(cat)}</div>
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
