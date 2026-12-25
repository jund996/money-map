// 목돈 예산 (예산 › 예산 코치): set it up, and list what it has been spent on.
import * as store from '../store.js';
import { state, catName, sortedCategories, outFor, lumpOn, shownTx, instIds } from '../store.js';
import { won, parseAmount, periodOf, shiftMonth, todayYmd } from '../util.js';
import { esc, sheet, toast } from '../ui.js';
import { LUMP_WORDS, lumpStatus, lumpPast } from '../lump.js';
import { openEntry } from './entry.js';

const pad = (n) => String(n).padStart(2, '0');
const ymKey = (y, m) => `${y}-${pad(m)}`;
const md = (s) => `${Number(s.slice(5, 7))}/${Number(s.slice(8, 10))}`;
const mk = (k) => `${k.slice(0, 4)}년 ${Number(k.slice(5))}월`;
const manwon = (v) => `${Math.round(v / 10000).toLocaleString('ko-KR')}만원`;
const AMOUNTS = [10000000, 15000000, 20000000, 30000000];

export const keyOf = (date) => { const p = periodOf(date, state.settings.monthStartDay); return ymKey(p.year, p.month); };
export const nowKey = () => keyOf(todayYmd());

/** Where 목돈 예산 stands for the ledger month k (no later than now), or null when it is not set. */
export function lumpNow(k) {
  if (!lumpOn()) return null;
  const L = state.settings.lump;
  const nk = nowKey();
  return lumpStatus({ tx: shownTx(), out: outFor('budget'), inst: instIds(), cats: new Set(L.cats || []), yearly: L.yearly, start: L.start || nk, nowK: k < nk ? k : nk, keyOf });
}

/** The setup sheet: the year's amount, the month it starts and the categories it covers. */
export function editLump(ui) {
  const L = state.settings.lump || {};
  const nk = nowKey();
  const cats = sortedCategories('expense').filter((c) => !c.hidden);
  const picked = new Set(L.cats?.length ? L.cats : cats.filter((c) => LUMP_WORDS.test(c.name)).map((c) => c.id));
  let amount = L.yearly || 0;
  let start = L.start || nk;
  const [ny, nm] = nk.split('-').map(Number);
  const starts = [];
  for (let i = -11; i <= 2; i++) { const q = shiftMonth(ny, nm, i); starts.push(ymKey(q.year, q.month)); }
  if (!starts.includes(start)) starts.unshift(start);

  sheet(lumpOn() ? '목돈 예산 고치기' : '목돈 예산 정하기', (body, close) => {
    const draw = () => {
      const past = lumpPast({ tx: shownTx(), out: outFor('budget'), inst: instIds(), cats: picked, nowK: nk, keyOf });
      body.innerHTML = `<div class="form">
        <p class="note">선물, 여행, 가구처럼 가끔 크게 나가는 돈은 월 예산에서 빼고 1년 단위 목돈 예산으로 따로 봐요. 매달 1/12씩 쌓이는 걸로 계산해요.</p>
        <div class="field"><label>1년 목돈 예산</label><input inputmode="numeric" data-amt value="${amount || ''}" placeholder="예: 15000000"></div>
        <div class="chips">${AMOUNTS.map((v) => `<button class="chip sm ${v === amount ? 'on' : ''}" data-v="${v}">${manwon(v)}</button>`).join('')}</div>
        <p class="note" data-month>${amount ? `한 달에 ${manwon(amount / 12)}씩 쌓여요.` : ''}</p>
        <div class="field"><label>시작하는 달</label><select data-start>${starts.map((k) => `<option value="${k}" ${k === start ? 'selected' : ''}>${mk(k)}</option>`).join('')}</select></div>
        <p class="note">이 달부터 12달을 한 해로 보고, 다음 해에는 다시 처음부터 쌓여요.</p></div>
        <div class="card"><h3>목돈으로 볼 분류 <span class="h3-note">${picked.size}개 · 누르면 넣고 빼요</span></h3>
        <div class="pick-grid lump-pick">${cats.map((c) => `<button class="${picked.has(c.id) ? 'on' : ''}" data-c="${esc(c.id)}">${esc(c.name)}</button>`).join('')}</div>
        <p class="note" style="padding:8px 12px">고른 분류의 지출과, 다른 분류라도 ${manwon(state.settings.realBig ?? 1000000)} 넘는 일회성 지출은 목돈에서 나가요. 할부금처럼 매달 나가는 돈은 월 예산에 남아요.<br>지난 12달 기준 이 기준으로 ${manwon(past.sum)}이 목돈이었어요${past.big ? ` (큰 일회성 지출 ${manwon(past.big)} 포함)` : ''}.</p></div>
        <div class="form"><button class="btn" data-save>이대로 저장</button>
        ${lumpOn() ? '<button class="btn ghost" data-off>목돈 예산 끄기</button>' : ''}</div>`;
      const amt = body.querySelector('[data-amt]');
      amt.oninput = () => { amount = Math.max(0, parseAmount(amt.value) || 0); body.querySelector('[data-month]').textContent = amount ? `한 달에 ${manwon(amount / 12)}씩 쌓여요.` : ''; };
      body.querySelectorAll('[data-v]').forEach((b) => b.onclick = () => { amount = Number(b.dataset.v); draw(); });
      body.querySelector('[data-start]').onchange = (ev) => { start = ev.target.value; };
      body.querySelectorAll('[data-c]').forEach((b) => b.onclick = () => {
        const c = b.dataset.c;
        if (picked.has(c)) picked.delete(c); else picked.add(c);
        draw();
      });
      body.querySelector('[data-save]').onclick = async () => {
        if (!(amount > 0)) return toast('1년 목돈 예산을 넣어 주세요');
        await store.saveSettings({ lump: { yearly: amount, cats: [...picked], start } });
        close(); toast(`목돈 예산을 1년 ${manwon(amount)}으로 정했어요`);
        ui?.rerender?.();
      };
      const off = body.querySelector('[data-off]');
      if (off) off.onclick = async () => {
        await store.saveSettings({ lump: { ...(state.settings.lump || {}), yearly: 0 } });
        close(); toast('목돈 예산을 껐어요. 모든 지출을 월 예산으로 봐요');
        ui?.rerender?.();
      };
    };
    draw();
  }, { full: true });
}

/** What the lump budget has gone on this cycle, biggest first. */
export function lumpList(ui, k) {
  const s = lumpNow(k);
  if (!s) return editLump(ui);
  sheet(`목돈에서 쓴 돈 · ${mk(s.cycle.from)}부터`, (body) => {
    const rows = s.items.map((e) => `<div class="li" data-open="${esc(e.id)}"><div class="l">${esc(e.content || catName(e.categoryId))}
      <div class="s">${md(e.date)} · ${esc(catName(e.categoryId))}</div></div><div class="r num exp">${won(e.amount)}</div></div>`).join('');
    body.innerHTML = `<div class="card"><h3>분류별</h3>${s.byCat.map(([c, v]) => `<div class="li"><div class="l">${esc(catName(c))}</div><div class="r num">${won(v)}</div></div>`).join('') || '<div class="empty">아직 목돈에서 쓴 돈이 없어요.</div>'}</div>
      ${rows ? `<div class="card"><h3>내역 <span class="h3-note">${s.items.length}건</span></h3>${rows}</div>` : ''}
      <div class="form"><button class="btn ghost" data-edit>목돈 예산 고치기</button></div>`;
    body.querySelectorAll('[data-open]').forEach((r) => r.onclick = () => openEntry(state.tx.find((e) => e.id === r.dataset.open)));
    body.querySelector('[data-edit]').onclick = () => editLump(ui);
  }, { full: true });
}
