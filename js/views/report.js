// 월간 리포트 sheet: last month's spending, net worth and investment results on one screen.
import * as store from '../store.js';
import { state, catName, shownTx } from '../store.js';
import { won, todayYmd } from '../util.js';
import { monthReport, reportMonth, shiftYm } from '../report.js';
import { esc, sheet } from '../ui.js';
import { eok } from './assets.js';

const sign = (v) => (v > 0 ? '+' : v < 0 ? '-' : '');
const tone = (v, goodUp = true) => (!v ? 'mut' : (v > 0) === goodUp ? 'inc' : 'exp');
const label = (ym) => `${ym.slice(0, 4)}년 ${Number(ym.slice(5))}월`;
const md = (s) => `${Number(s.slice(5, 7))}/${Number(s.slice(8, 10))}`;

/** "지난달보다 12만 더" / "덜" for spending. */
function vsLine(cur, prev, what = '지난달') {
  if (!prev) return '';
  const d = cur - prev;
  if (Math.abs(d) < 10000) return `${what}과 비슷해요`;
  return `${what}보다 ${eok(Math.abs(d))} ${d > 0 ? '더 썼어요' : '덜 썼어요'}`;
}

/** The banner on the 내역 tab during the first week of a month, until the report is opened. */
export function reportBanner() {
  const today = todayYmd();
  if (Number(today.slice(8, 10)) > 7 || !state.tx.length) return '';
  const ym = reportMonth(today);
  if (state.settings.reportSeen === ym) return '';
  return `<div class="banner"><span>${Number(ym.slice(5))}월 리포트가 나왔어요.</span><span class="banner-acts"><button data-act="openReport">보기</button><button class="banner-x" data-act="reportDismiss" aria-label="안내 닫기">×</button></span></div>`;
}
export const reportActions = {
  openReport: () => openReport(),
  reportDismiss: async (t, ui) => { await store.saveSettings({ reportSeen: reportMonth(todayYmd()) }); ui.rerender?.(); },
};

export function openReport(ym0) {
  const today = todayYmd();
  let ym = ym0 || reportMonth(today);
  const newest = reportMonth(today);
  if (state.settings.reportSeen !== newest) store.saveSettings({ reportSeen: newest });
  sheet('월간 리포트', (body) => {
    const draw = () => {
      const r = monthReport({ tx: shownTx(), assets: state.assets, invest: state.invest, ym, today });
      const cats = r.cats.slice(0, 5);
      const inv = r.invest;
      body.innerHTML = `<div class="seg" style="margin:4px 10px 8px;display:flex;align-items:center;justify-content:space-between">
          <button class="btn-text" data-m="-1">‹ 이전</button><b>${label(ym)}</b><button class="btn-text" data-m="1" ${ym >= newest ? 'disabled style="visibility:hidden"' : ''}>다음 ›</button></div>
        <div class="sumstrip num">
          <div><div class="k">수입</div><div class="v inc">${won(r.income)}</div></div>
          <div><div class="k">지출</div><div class="v exp">${won(r.expense)}</div></div>
          <div><div class="k">남은 돈</div><div class="v ${tone(r.saved)}">${sign(r.saved)}${won(Math.abs(r.saved))}</div></div>
        </div>
        <div class="card"><h3>지출 <span class="h3-note">${r.count}건</span></h3>
          ${r.expense || r.prevExpense ? `<div class="li"><div class="l">${esc(vsLine(r.expense, r.prevExpense) || '지난달 기록이 없어요')}<div class="s">지난달 ${won(r.prevExpense)}원${r.avg3 != null ? ` · 앞선 석 달 평균 ${won(r.avg3)}원` : ''}</div></div></div>` : '<div class="li mut">이 달 기록이 없어요.</div>'}
          ${cats.map((c) => { const d = c.amount - c.prev; return `<div class="li"><div class="l">${esc(catName(c.categoryId === 'none' ? null : c.categoryId))}<div class="s">${Math.round(c.pct)}% · 지난달 ${won(c.prev)}원</div></div>
            <div class="r"><div class="num">${won(c.amount)}</div>${c.prev || c.amount ? `<div class="s num ${tone(d, false)}" style="font-size:11px">${sign(d)}${won(Math.abs(d))}</div>` : ''}</div></div>`; }).join('')}
        </div>
        <div class="card"><h3>순자산</h3>
          ${r.net ? `<div class="li"><div class="l">${label(shiftYm(ym, -1))} 말 → ${label(ym)} 말<div class="s">${eok(r.net.start)} → ${eok(r.net.end)}</div></div><div class="r num ${tone(r.net.change)}">${sign(r.net.change)}${eok(Math.abs(r.net.change))}</div></div>
            ${r.net.investIn ? '<div class="li"><div class="l"><div class="s">이 달부터 투자 평가액을 더해서 그만큼 크게 늘어 보여요.</div></div></div>' : ''}` : '<div class="li mut">아직 계산할 기록이 없어요.</div>'}
        </div>
        <div class="card"><h3>투자 · 본인</h3>
          ${inv ? `<div class="li"><div class="l">평가액<div class="s">${md(inv.from)} ${eok(inv.start)} → ${md(inv.to)} ${eok(inv.end)}</div></div><div class="r num ${tone(inv.change)}">${sign(inv.change)}${eok(Math.abs(inv.change))}</div></div>
            ${inv.pl ? `<div class="li"><div class="l">평가손익 변화<div class="s">넣은 돈을 빼고 오르내린 금액이에요.</div></div><div class="r num ${tone(inv.pl.change)}">${sign(inv.pl.change)}${eok(Math.abs(inv.pl.change))}</div></div>
              ${Math.abs(inv.change - inv.pl.change) >= 10000 ? `<div class="li"><div class="l"><div class="s">평가액 변화 중 ${eok(Math.abs(inv.change - inv.pl.change))}은 ${inv.change - inv.pl.change > 0 ? '새로 넣은 돈' : '계좌에서 빼낸 돈'}이에요.</div></div></div>` : ''}` : '<div class="li"><div class="l"><div class="s">평가손익 기록이 쌓이면 넣은 돈과 오른 돈을 나눠 보여 줘요.</div></div></div>'}
            ${inv.partial ? `<div class="li"><div class="l"><div class="s">투자 기록이 ${md(inv.from)}부터 있어서 그날부터 셌어요.</div></div></div>` : ''}` : '<div class="li mut">이 달 투자 기록이 없어요.</div>'}
        </div>
        <div class="form"><p class="note">달력 기준 한 달(1일~말일)이에요. 지출과 수입에 계좌 사이 이체는 들어가지 않아요. 순자산은 자산 탭 순자산 추이와 같은 방식이고, 투자는 딸 계좌를 빼고 셌어요.</p></div>`;
      body.querySelectorAll('[data-m]').forEach((b) => b.addEventListener('click', () => {
        const next = shiftYm(ym, Number(b.dataset.m));
        if (next > newest) return;
        ym = next; draw();
      }));
    };
    draw();
  }, { full: true });
}
