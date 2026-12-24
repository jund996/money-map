// 예산 › 고정지출: subscriptions and fixed costs found from past payments (see fixed.js).
import * as store from '../store.js';
import { state, catName, assetName, shownTx } from '../store.js';
import { won, todayYmd } from '../util.js';
import { esc, sheet, toast } from '../ui.js';
import { findRegular } from '../fixed.js';
import { rowHtml } from './common.js';
import { openEntry } from './entry.js';

const md = (s) => `${Number(s.slice(5, 7))}/${Number(s.slice(8, 10))}`;
const mw = (v) => (v >= 10000 ? `${Math.round(v / 10000).toLocaleString('ko-KR')}만원` : `${won(v)}원`);
const hideSet = () => new Set(state.settings.fixedHide || []);

export function regular() {
  return findRegular(shownTx(), { today: todayYmd(), catName, assetName, hide: hideSet() });
}

function rowOf(x) {
  const when = x.cadence === 'month' ? `매달 ${Number(x.last.slice(8))}일쯤` : `매년 ${md(x.last)}쯤`;
  const sub = [when, assetName(x.assetId), x.active ? `다음 ${md(x.next)}` : `마지막 ${md(x.last)}`].filter(Boolean).join(' · ');
  const gapTag = x.missed.length ? `<span class="tag warn">${x.missed.slice(0, 2).map(md).join('·')}${x.missed.length > 2 ? ' 등' : ''} 기록 없음</span>` : '';
  const tag = gapTag + (x.fresh ? '<span class="tag good">새로 시작</span>' : '') + (x.change ? `<span class="tag ${x.change.to > x.change.from ? 'warn' : 'good'}">${x.change.to > x.change.from ? '올랐어요' : '내렸어요'} ${won(x.change.from)}→${won(x.change.to)}</span>` : '');
  return `<div class="li" data-act="fixedItem" data-k="${esc(x.key)}"><div class="l">${esc(x.name)} ${tag}<div class="s">${esc(sub)}</div></div>
    <div class="r"><div class="num">${won(x.amount)}</div>${x.cadence === 'year' ? `<div class="s num" style="font-size:11px">월 ${won(x.monthly)}</div>` : ''}</div></div>`;
}

function section(title, list, note = '') {
  if (!list.length) return '';
  const sum = list.reduce((t, x) => t + x.monthly, 0);
  return `<div class="card"><h3>${title} <span class="h3-note">${list.length}개 · 월 ${won(sum)}원${note}</span></h3>${list.map(rowOf).join('')}</div>`;
}

export function fixedView() {
  const r = regular();
  const on = r.items.filter((x) => x.active);
  const off = r.items.filter((x) => !x.active);
  if (!r.items.length && !r.hidden.length) {
    return `<div class="card coach-hero"><div class="coach-msg">아직 매달 반복되는 결제를 찾지 못했어요. 같은 이름으로 3달 넘게 나간 결제가 쌓이면 여기에 저절로 모여요.</div></div>`;
  }
  const up = r.upcoming;
  const upSum = up.reduce((t, x) => t + x.amount, 0);
  const hero = `<div class="card coach-hero">
    <div class="coach-top"><span class="coach-title">매달 나가는 돈</span></div>
    <div class="coach-amt"><b class="num">${won(r.monthly)}</b><span class="mut num"> 원 / 월</span></div>
    <div class="coach-grid three">
      <div><small>구독</small><b class="num">${mw(r.sub)}</b></div>
      <div><small>고정비</small><b class="num">${mw(r.fixed)}</b></div>
      <div><small>이번 달 남은 것</small><b class="num">${mw(upSum)}</b></div></div>
    <div class="coach-legend">지난 결제에서 같은 이름, 비슷한 금액으로 매달(또는 매년) 나간 것을 저절로 묶었어요. 매년 나가는 건 12로 나눠 월 금액에 넣었어요.</div></div>`;
  const upCard = up.length ? `<div class="card"><h3>이번 달 아직 안 나간 것 <span class="h3-note">${up.length}개 · ${won(upSum)}원</span></h3>
    ${up.map((x) => `<div class="li" data-act="fixedItem" data-k="${esc(x.key)}"><div class="l">${esc(x.name)}<div class="s">${md(x.next)}${x.late ? ' · 날짜가 지났어요' : '쯤'} · ${esc(assetName(x.assetId))}</div></div><div class="r num">${won(x.amount)}</div></div>`).join('')}</div>` : '';
  const hidden = r.hidden.length ? `<div class="form"><button class="btn ghost" data-act="fixedHidden">뺀 항목 ${r.hidden.length}개 보기</button></div>` : '';
  return hero + upCard
    + section('구독', on.filter((x) => x.kind === 'sub'))
    + section('고정비', on.filter((x) => x.kind === 'fixed'))
    + section('끊긴 것 같아요', off, ' · 최근에 안 나갔어요')
    + hidden;
}

/** One regular payment: its past entries, and leaving it out of the list. */
export function fixedItem(key) {
  const r = regular();
  const x = [...r.items, ...r.hidden].find((i) => i.key === key);
  if (!x) return;
  sheet(x.name, (body, close) => {
    const list = state.tx.filter((e) => x.ids.includes(e.id)).sort((a, b) => (b.date + (b.time || '')).localeCompare(a.date + (a.time || '')));
    const hidden = hideSet().has(x.group);
    body.innerHTML = `<div class="sumstrip num" style="grid-template-columns:1fr 1fr">
        <div><div class="k">${x.cadence === 'month' ? '매달' : '매년'}</div><div class="v">${won(x.amount)}</div></div>
        <div><div class="k">1년이면</div><div class="v">${won(x.monthly * 12)}</div></div></div>
      <div class="form"><p class="note">${esc(catName(x.categoryId))} · ${esc(assetName(x.assetId))} · ${x.months}번 기록됐어요${x.active ? ` · 다음은 ${md(x.next)}쯤` : ' · 최근에는 기록이 없어요'}</p>
      ${x.missed.length ? `<p class="note warn">${x.missed.map(md).join(', ')}에 나갔어야 하는데 앱에 기록이 없어요. 그날 알림이 앱으로 안 들어왔거나 다른 이름으로 저장됐을 수 있어요.</p>` : ''}</div>
      <div class="card">${list.map(rowHtml).join('')}</div>
      <div class="form"><button class="btn ghost" data-hide>${hidden ? '고정지출에 다시 넣기' : '고정지출이 아니에요 (목록에서 빼기)'}</button></div>`;
    body.querySelectorAll('[data-act="edit"]').forEach((row) => row.onclick = () => { const e = state.tx.find((t) => t.id === row.dataset.id); if (e) openEntry(e); });
    body.querySelector('[data-hide]').onclick = async () => {
      const s = hideSet();
      if (hidden) s.delete(x.group); else s.add(x.group);
      await store.saveSettings({ fixedHide: [...s] });
      close(); toast(hidden ? '다시 넣었어요' : '목록에서 뺐어요');
    };
  }, { full: true });
}

export function fixedHidden() {
  const r = regular();
  sheet('뺀 항목', (body) => {
    body.innerHTML = `<div class="form"><p class="note">고정지출이 아니라고 뺀 항목이에요. 누르면 다시 넣을 수 있어요.</p></div>
      <div class="card">${r.hidden.map(rowOf).join('')}</div>`;
    body.querySelectorAll('[data-act="fixedItem"]').forEach((row) => row.onclick = () => fixedItem(row.dataset.k));
  }, { full: true });
}
