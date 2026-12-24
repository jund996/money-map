// 실제 지출로 보기: the switch on each screen and the list of entries it leaves out.
import * as store from '../store.js';
import { state, catName, realOut, DEFAULT_SETTINGS, shownTx } from '../store.js';
import { won } from '../util.js';
import { esc, sheet, toast } from '../ui.js';
import { WHY_LABEL, BIG_DEFAULT } from '../real.js';
import { openEntry } from './entry.js';

const SCREEN = { ledger: '가계부', stats: '통계', budget: '예산' };
const md = (s) => `${Number(s.slice(5, 7))}/${Number(s.slice(8, 10))}`;
const BIGS = [[500000, '50만원'], [1000000, '100만원'], [2000000, '200만원'], [3000000, '300만원'], [0, '빼지 않기']];

export async function toggleReal(screen) {
  const cur = { ...DEFAULT_SETTINGS.realView, ...(state.settings.realView || {}) };
  cur[screen] = !cur[screen];
  await store.saveSettings({ realView: cur });
  toast(cur[screen] ? `${SCREEN[screen]}에서 돌려받은 돈과 큰 일회성 지출을 빼고 봐요` : `${SCREEN[screen]}에서 모든 내역을 그대로 봐요`);
}

/** Sheet with the entries between start and end that 실제 지출로 보기 leaves out. */
export function realList(start, end) {
  sheet('빼고 보는 내역', (body) => {
    const draw = () => {
      const x = realOut();
      const byId = new Map(state.tx.map((e) => [e.id, e]));
      const list = shownTx().filter((e) => e.date >= start && e.date <= end && x.has(e.id))
        .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
      const big = state.settings.realBig ?? BIG_DEFAULT;
      const groups = ['back', 'big', 'mark'].map((w) => ({ w, items: list.filter((e) => x.get(e.id).why === w) })).filter((g) => g.items.length);
      const row = (e) => {
        const r = x.get(e.id);
        const pair = r.pairId && byId.get(r.pairId);
        const how = pair ? (e.type === 'expense' ? ` · ${md(pair.date)}에 돌려받음` : ` · ${md(pair.date)} 지출을 돌려받은 돈`) : '';
        return `<div class="li real-row"><div class="l" data-open="${esc(e.id)}">${esc(e.content || catName(e.categoryId))}<div class="s">${md(e.date)} · ${esc(catName(e.categoryId))}${how}</div></div>
          <div class="r"><div class="num ${e.type === 'income' ? 'inc' : 'exp'}">${e.type === 'income' ? '+' : ''}${won(e.amount)}</div><button class="chip sm" data-keep="${esc(e.id)}">포함하기</button></div></div>`;
      };
      body.innerHTML = `<div class="real-sheet">
        <p class="note">실제 지출로 보기를 켜면 아래 내역을 수입·지출 합계에서 빼요. 자산 잔액은 그대로예요.</p>
        ${groups.map((g) => `<div class="card"><h3>${WHY_LABEL[g.w]} <span class="h3-note">${g.items.length}건</span></h3>${g.items.map(row).join('')}</div>`).join('') || '<div class="empty">이 기간에는 빼는 내역이 없어요.</div>'}
        <div class="card"><h3>큰 일회성 지출 기준</h3>
          <div class="chips" style="padding:4px 14px 8px">${BIGS.map(([v, l]) => `<button class="chip ${v === big ? 'on' : ''}" data-big="${v}">${l}</button>`).join('')}</div>
          <div class="coach-legend" style="padding:0 16px 10px">이 금액 이상인 지출을 빼요. 월세나 대출처럼 6개월 넘게 나오는 분류는 빼지 않아요.</div></div>
        <p class="note">같은 금액을 4개월 안에 돌려받은 지출과 그 수입은 자동으로 빠져요. 자동으로 안 잡힌 내역은 내역을 열어 '실제 지출'에서 빼기를 고르세요.</p>
      </div>`;
      body.querySelectorAll('[data-keep]').forEach((b) => b.onclick = async () => {
        const e = byId.get(b.dataset.keep);
        await store.saveTx({ ...e, real: 'keep' });
        toast('이 내역은 합계에 넣어서 볼게요');
        draw();
      });
      body.querySelectorAll('[data-big]').forEach((b) => b.onclick = async () => {
        await store.saveSettings({ realBig: Number(b.dataset.big) });
        draw();
      });
      body.querySelectorAll('[data-open]').forEach((b) => b.onclick = () => { const e = byId.get(b.dataset.open); if (e) openEntry(e); });
    };
    draw();
    body._redraw = draw;
  }, { full: true });
}
