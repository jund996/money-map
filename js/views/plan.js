// Planning cards on the 자산 tab: 연금 세액공제 한도, and (added over time) 부채 상환, 카드 결제 예정, 목표 저축, 증여 한도.
import * as store from '../store.js';
import { state } from '../store.js';
import { won, todayYmd } from '../util.js';
import { esc, sheet } from '../ui.js';
import { pensionStatus, SAVING_MAX, TOTAL_MAX } from '../pension.js';

const md = (s) => `${Number(s.slice(5, 7))}/${Number(s.slice(8, 10))}`;
/** 6,000,000 -> "600만", 1,485,000 -> "148.5만" */
export function man(v) {
  const m = Math.round(Math.abs(v) / 1000) / 10;
  return `${v < 0 ? '-' : ''}${m.toLocaleString('ko-KR', { maximumFractionDigits: 1 })}만`;
}
const pbar = (v, max, cls = '') => `<div class="pbar ${cls}"><i style="width:${Math.min(100, max ? (v / max) * 100 : 0).toFixed(1)}%"></i></div>`;

// ---- 연금 세액공제 한도 ----
const rateKey = () => state.settings.pensionRate || null;
const creditText = (c) => (rateKey() ? `${man(c[rateKey()])}원` : `${man(c.low)}원 또는 ${man(c.high)}원`);

export function pensionCard() {
  const s = pensionStatus(state.invest, todayYmd());
  if (!s) return '';
  const head = s.left > 0
    ? `${md(s.deadline)}까지 ${man(s.left)}원 더 넣을 수 있어요`
    : `올해 한도 ${man(TOTAL_MAX)}원을 다 채웠어요`;
  const sub = s.left > 0
    ? `더 넣으면 세금 ${creditText(s.more)} 더 돌려받아요 · ${s.daysLeft}일 남음`
    : `예상 세액공제 ${creditText(s.credit)}`;
  return `<div class="card asset-group" data-act="pension"><div class="grp-head"><span>연금 세액공제 · ${s.year}년</span><span class="num">${man(s.counted)} / ${man(TOTAL_MAX)}</span></div>
    <div class="li"><div class="l">${esc(head)}${pbar(s.counted, TOTAL_MAX, s.left > 0 ? 'warn' : '')}<div class="s" style="margin-top:4px">${esc(sub)}</div></div><div class="r">›</div></div></div>`;
}

export function pensionSheet() {
  sheet('연금 세액공제 한도', (body) => {
    const draw = () => {
      const s = pensionStatus(state.invest, todayYmd());
      if (!s) { body.innerHTML = '<div class="empty">올해 연금 납입 정보가 아직 없어요.</div>'; return; }
      const rk = rateKey();
      const src = s.asOf ? `미래에셋 연금납입내역 알림(${md(s.asOf)} 기준)${s.after ? `에 그 뒤 체결 알림으로 들어온 돈 ${won(s.after)}원을 더했어요` : ' 기준이에요'}.` : '체결 알림으로 들어온 돈만 셌어요.';
      body.innerHTML = `<div class="sumstrip num">
          <div><div class="k">공제 대상</div><div class="v">${won(s.counted)}</div></div>
          <div><div class="k">남은 한도</div><div class="v ${s.left > 0 ? 'exp' : 'inc'}">${won(s.left)}</div></div>
          <div><div class="k">남은 날</div><div class="v">${s.daysLeft}일</div></div></div>
        <div class="card">
          <div class="li"><div class="l">연금저축<div class="s">혼자서는 ${man(SAVING_MAX)}원까지 공제${s.saving > SAVING_MAX ? ` · ${won(s.saving - SAVING_MAX)}원은 공제 밖` : ''}</div>${pbar(Math.min(s.saving, SAVING_MAX), SAVING_MAX)}</div><div class="r num">${won(s.saving)}</div></div>
          <div class="li"><div class="l">IRP<div class="s">연금저축과 합쳐 ${man(TOTAL_MAX)}원까지</div></div><div class="r num">${won(s.irp)}</div></div>
          <div class="li"><div class="l"><b>합계</b>${pbar(s.counted, TOTAL_MAX, s.left > 0 ? 'warn' : '')}</div><div class="r num"><b>${won(s.paid)}</b></div></div>
          ${s.left > 0 ? `<div class="li"><div class="l">더 넣을 수 있는 돈<div class="s">${s.leftSaving > 0 ? `연금저축엔 ${won(s.leftSaving)}원까지, 나머지는 IRP로` : '연금저축은 한도가 찼으니 IRP로'} · ${s.year}년 12월 31일까지 들어가야 올해 몫이에요</div></div><div class="r num exp">${won(s.left)}</div></div>` : ''}
        </div>
        <div class="card"><h3>돌려받는 세금 <span class="h3-note">지방소득세 포함</span></h3>
          <div class="seg" style="margin:4px 10px 6px">
            <button data-r="low" class="${rk === 'low' ? 'on' : ''}">총급여 5,500만원 이하</button>
            <button data-r="high" class="${rk === 'high' ? 'on' : ''}">5,500만원 넘음</button></div>
          ${(rk ? [rk] : ['low', 'high']).map((k) => `<div class="li"><div class="l">${k === 'low' ? '16.5%' : '13.2%'}${rk ? '' : ` <span class="s">(${k === 'low' ? '총급여 5,500만원 이하' : '5,500만원 넘음'})</span>`}<div class="s">${s.left > 0 ? `한도를 채우면 ${won(s.credit[k] + s.more[k])}원` : '한도를 다 채웠어요'}</div></div><div class="r num inc">${won(s.credit[k])}</div></div>`).join('')}
        </div>
        <div class="form"><p class="note">${esc(src)} 다른 금융사 연금계좌는 셈하지 않았어요. 퇴직연금 DC에 직접 더 넣은 돈(추가납입)도 ${man(TOTAL_MAX)}원 한도에 들어가지만, 회사가 넣는 돈과 구분이 안 돼서 뺐어요. ISA 만기 금액을 연금계좌로 옮긴 해에는 옮긴 금액의 10%(최대 300만원)만큼 한도가 늘어요. 공제율은 총급여 5,500만원(종합소득 4,500만원) 이하면 15%, 넘으면 12%이고 지방소득세 10%가 더해져요(국세청 안내). 실제로 돌려받는 돈은 결정세액만큼까지예요.</p></div>`;
      body.querySelectorAll('[data-r]').forEach((b) => b.addEventListener('click', async () => {
        await store.saveSettings({ pensionRate: rateKey() === b.dataset.r ? null : b.dataset.r });
        draw();
      }));
    };
    draw();
  }, { full: true });
}
