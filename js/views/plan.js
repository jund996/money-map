// Planning cards on the 자산 tab: 연금 세액공제 한도, and (added over time) 부채 상환, 카드 결제 예정, 목표 저축, 증여 한도.
import * as store from '../store.js';
import { state, derived, assetName, catName } from '../store.js';
import { won, todayYmd, parseAmount, uid } from '../util.js';
import { esc, sheet, toast, confirmBox } from '../ui.js';
import { pensionStatus, SAVING_MAX, TOTAL_MAX } from '../pension.js';
import { findRegular, START_WORDS, LOAN_WORDS } from '../fixed.js';
import { loanRows, payoff, METHODS } from '../loans.js';
import { cardPlan } from '../cardplan.js';
import { goalStatus } from '../goals.js';
import { giftStatus, MINOR_LIMIT } from '../gift.js';
import { investSummary, OWNER } from '../invest.js';
import { isCardAsset } from '../store.js';

const md = (s) => `${Number(s.slice(5, 7))}/${Number(s.slice(8, 10))}`;
/** 6,000,000 -> "600만", 1,485,000 -> "148.5만" */
export function man(v) {
  const m = Math.round(Math.abs(v) / 1000) / 10;
  return `${v < 0 ? '-' : ''}${m.toLocaleString('ko-KR', { maximumFractionDigits: 1 })}만`;
}
const pbar = (v, max, cls = '') => `<div class="pbar ${cls}"><i style="width:${Math.max(0, Math.min(100, max ? (v / max) * 100 : 0)).toFixed(1)}%"></i></div>`;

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

// ---- 부채 상환 ----
const loans = () => state.settings.loans || [];
const LOANISH = /대출|이자|할부|캐피탈|상환|리스|오토론|론$/;

/** Regular payments that could pay a loan: loan-like names first, then other fixed costs. */
function loanCandidates() {
  const r = findRegular(state.tx, { today: todayYmd(), catName, assetName });
  const all = [...r.items, ...r.hidden].filter((x) => x.cadence === 'month' && x.kind === 'fixed');
  const score = (x) => (x.loan || START_WORDS.test(x.name) || LOANISH.test(`${x.name} ${catName(x.categoryId)}`) ? 0 : 1);
  const seen = new Set();
  return all.sort((a, b) => score(a) - score(b) || b.monthly - a.monthly).filter((x) => !seen.has(x.group) && seen.add(x.group));
}

function loanState(loan) {
  const { rows, balance } = loanRows(loan, state.tx);
  const last = rows[rows.length - 1] || null;
  const pay = last ? last.e.amount : Number(loan.monthly) || 0;
  return { rows, balance, last, po: payoff(loan, balance, pay, todayYmd()) };
}

const ym = (s) => (s ? `${s.slice(0, 4)}년 ${Number(s.slice(5, 7))}월` : '');

export function loanCard() {
  const list = loans();
  if (!list.length) {
    const c = loanCandidates().filter((x) => x.loan || START_WORDS.test(x.name) || LOANISH.test(`${x.name} ${catName(x.categoryId)}`));
    if (!c.length) return '';
    return `<div class="card asset-group" data-act="loans"><div class="li"><div class="l">대출·할부 남은 원금을 저절로 줄여 볼까요?<div class="s">${esc(c.slice(0, 2).map((x) => x.name).join(', '))} 같은 상환이 보여요. 남은 원금과 금리를 한 번 넣으면 낼 때마다 원금이 줄어요.</div></div><div class="r">›</div></div></div>`;
  }
  return `<div class="card asset-group" data-act="loans"><div class="grp-head"><span>부채 상환</span><span class="num exp">${won(-list.reduce((s, l) => s + loanState(l).balance, 0))}</span></div>
    ${list.map((l) => {
      const st = loanState(l);
      const sub = [st.last ? `${md(st.last.e.date)} 원금 ${won(st.last.principal)} · 이자 ${won(st.last.interest)}` : '아직 상환 기록 없음', st.po.end ? `${ym(st.po.end)} 완납 예상` : ''].filter(Boolean).join(' · ');
      return `<div class="li"><div class="l">${esc(l.name)}<div class="s">${esc(sub)}</div></div><div class="r num">${won(st.balance)}</div></div>`;
    }).join('')}</div>`;
}

export function loansSheet() {
  sheet('부채 상환', (body) => {
    const draw = () => {
      const list = loans();
      body.innerHTML = `${list.map((l) => {
        const st = loanState(l);
        const paid = st.rows.reduce((s, r) => s + r.principal, 0), interest = st.rows.reduce((s, r) => s + r.interest, 0);
        return `<div class="card"><div class="grp-head"><span>${esc(l.name)}</span><span class="num">${won(st.balance)}원 남음</span></div>
          ${pbar(Math.max(0, (Number(l.start?.balance) || 0) - st.balance), Number(l.start?.balance) || 1)}
          <div class="li"><div class="l"><div class="s">${esc(METHODS[l.method] || '')} · 연 ${Number(l.rate) || 0}% · ${md(l.start.date)} 원금 ${won(l.start.balance)}원에서 시작${st.po.end ? ` · ${ym(st.po.end)} 완납 예상` : ''}</div></div></div>
          <div class="li"><div class="l"><div class="s">그 뒤 ${st.rows.length}번 상환 · 원금 ${won(paid)}원 · 이자 ${won(interest)}원</div></div></div>
          ${st.rows.slice(-6).reverse().map((r) => `<div class="li"><div class="l">${md(r.e.date)} ${esc(r.e.content || '')}<div class="s">원금 ${won(r.principal)} · 이자 ${won(r.interest)}</div></div><div class="r num">${won(r.e.amount)}</div></div>`).join('')}
          <div class="li"><button class="mini-btn" data-edit="${esc(l.id)}">고치기</button><button class="mini-btn" data-del="${esc(l.id)}">연결 끊기</button></div></div>`;
      }).join('')}
        <div class="form"><button class="btn" data-add>대출·할부 연결하기</button>
        <p class="note">연결한 고정지출이 나갈 때마다 남은 원금 × 금리 ÷ 12를 이자로, 나머지를 원금으로 나눠요. 원금만큼 대출 자산의 부채가 저절로 줄어요("원금 상환" 잔액 수정). 은행이 이자를 날짜 수로 계산하면 몇백 원쯤 다를 수 있어요. 만기 일시 상환은 이자만 내니 원금이 그대로예요.</p></div>`;
      body.querySelector('[data-add]').onclick = () => loanEdit(null);
      body.querySelectorAll('[data-edit]').forEach((b) => b.onclick = () => loanEdit(loans().find((l) => l.id === b.dataset.edit)));
      body.querySelectorAll('[data-del]').forEach((b) => b.onclick = async () => {
        const l = loans().find((x) => x.id === b.dataset.del);
        if (!l || !(await confirmBox(`${l.name} 연결을 끊을까요? 지금까지 만든 "원금 상환" 기록은 지우고, 대출 자산과 시작 잔액은 남겨요.`, '끊기', true))) return;
        await store.saveSettings({ loans: loans().filter((x) => x.id !== l.id) });
        draw();
      });
    };
    const off = store.onChange(draw);
    draw();
    const obs = new MutationObserver(() => { if (!body.isConnected) { off(); obs.disconnect(); } });
    obs.observe(document.body, { childList: true });
  }, { full: true });
}

function loanEdit(old) {
  const cands = loanCandidates();
  const debts = state.assets.filter((a) => a.status !== 'archived' && !isCardAsset(a) && !/현금/.test(a.name) && ((derived().balances.get(a.id) || 0) < 0 || LOAN_WORDS.test(a.name) || /할부|캐피탈/.test(a.name)));
  sheet(old ? '대출·할부 고치기' : '대출·할부 연결하기', (body, close) => {
    const x = old || {};
    body.innerHTML = `<div class="form"><div class="fields">
        <div class="field"><label>상환 내역</label><select data-f="match">${cands.map((c) => `<option value="${esc(c.group)}" data-name="${esc(c.name)}" data-last="${esc(c.last)}" data-amt="${c.amount}" ${c.group === x.match ? 'selected' : ''}>${esc(c.name)} · 매달 ${won(c.amount)}원 · 마지막 ${md(c.last)}</option>`).join('')}${x.match && !cands.some((c) => c.group === x.match) ? `<option value="${esc(x.match)}" selected>지금 연결된 내역</option>` : ''}</select></div>
        <div class="field"><label>이름</label><input data-f="name" value="${esc(x.name || '')}" placeholder="예: 자동차 할부"></div>
        <div class="field"><label>남은 원금</label><input class="num" inputmode="numeric" data-f="balance" value="${x.start?.balance ?? ''}" placeholder="예: 25,000,000"></div>
        <div class="field"><label>기준일</label><input type="date" data-f="date" value="${esc(x.start?.date || '')}"></div>
        <div class="field"><label>연 금리 %</label><input inputmode="decimal" data-f="rate" value="${x.rate ?? ''}" placeholder="예: 5.9 (무이자는 0)"></div>
        <div class="field"><label>상환 방식</label><select data-f="method">${Object.entries(METHODS).map(([k, v]) => `<option value="${k}" ${k === (x.method || 'equal') ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
        <div class="field"><label>만기</label><input type="month" data-f="end" value="${esc(x.endDate || '')}"></div>
        <div class="field"><label>부채 자산</label><select data-f="asset"><option value="">새로 만들기</option>${debts.map((a) => `<option value="${esc(a.id)}" ${a.id === x.assetId ? 'selected' : ''}>${esc(a.name)} (${won(derived().balances.get(a.id) || 0)})</option>`).join('')}</select></div>
      </div>
      <p class="note">남은 원금은 기준일에 남아 있던 원금이에요(은행 앱이나 상환 스케줄표의 "대출 잔액"). 기준일 다음 날부터 나간 상환을 원금과 이자로 나눠요. 비워 두면 마지막 상환일로 잡아요.</p>
      <button class="btn" data-save>저장</button></div>`;
    const sel = body.querySelector('[data-f="match"]');
    const fill = () => {
      const o = sel.selectedOptions[0];
      const n = body.querySelector('[data-f="name"]'), d = body.querySelector('[data-f="date"]');
      if (!old && o?.dataset.name) n.value = o.dataset.name.replace(/\s*상환$/, '');
      if (!old && o?.dataset.last) d.value = o.dataset.last;
    };
    if (!old) fill();
    sel.addEventListener('change', fill);
    body.querySelector('[data-save]').onclick = async () => {
      const v = (k) => body.querySelector(`[data-f="${k}"]`).value.trim();
      const balance = parseAmount(v('balance')), rate = Number(v('rate'));
      if (!v('match')) return toast('상환 내역을 골라 주세요');
      if (!v('name')) return toast('이름을 넣어 주세요');
      if (!(balance > 0)) return toast('남은 원금을 넣어 주세요');
      if (!Number.isFinite(rate) || v('rate') === '') return toast('금리를 넣어 주세요 (무이자는 0)');
      const date = v('date') || todayYmd();
      let assetId = v('asset');
      if (!assetId) {
        let g = state.groups.find((gr) => /대출|부채/.test(gr.name));
        if (!g) g = await store.saveItem('groups', { name: '대출', order: state.groups.length + 1 });
        assetId = (await store.saveItem('assets', { name: v('name'), groupId: g.id, status: 'active', order: state.assets.filter((a) => a.groupId === g.id).length + 1 })).id;
      }
      const id = old?.id || uid();
      // The loan account's balance on the starting day becomes −남은 원금 (one 잔액 수정, replaced when the loan is edited).
      const before = state.tx.filter((e) => !(e.auto === 'loan-open' && e.loanId === id) && e.date <= date)
        .reduce((s, e) => s + (e.type === 'transfer' ? (e.toAssetId === assetId ? e.amount : 0) - (e.assetId === assetId ? e.amount : 0) : e.assetId === assetId ? (e.type === 'expense' ? -e.amount : e.amount) : 0), 0);
      const openOld = state.tx.find((e) => e.auto === 'loan-open' && e.loanId === id);
      const diff = Math.round(-balance - before);
      const save = [], remove = [];
      if (diff) save.push({ ...(openOld || {}), type: 'adjust', amount: diff, assetId, date, time: '00:00', content: `${v('name')} 원금 (시작)`, memo: `${date} 남은 원금 ${won(balance)}원`, auto: 'loan-open', loanId: id });
      else if (openOld) remove.push(openOld.id);
      await store.applyAuto(save, remove);
      const loan = { id, name: v('name'), match: v('match'), assetId, method: v('method'), rate, start: { date, balance }, endDate: v('end') || undefined };
      await store.saveSettings({ loans: [...loans().filter((l) => l.id !== id), loan] });
      close(); toast('연결했어요. 상환이 나갈 때마다 원금이 줄어요');
    };
  }, { full: true });
}

// ---- 카드 결제 예정 ----
function plan() {
  const cards = state.assets.filter((a) => a.status !== 'archived' && a.status !== 'hidden' && isCardAsset(a));
  const withDay = cards.filter((a) => a.card?.payDay);
  const tx = store.shownTx();
  return { p: cardPlan(withDay, tx, todayYmd(), derived().balances, assetName, cards.filter((a) => !a.card?.payDay)), any: cards.length };
}

export function cardPlanCard() {
  const { p } = plan();
  if (!p.rows.length || !(p.total || p.open)) return '';
  const today = todayYmd();
  const due = p.rows.filter((r) => r.due > 0);
  const short = p.banks.filter((b) => b.short > 0);
  const nextOpen = p.rows.filter((r) => r.open > 0).map((r) => r.openDate).sort()[0];
  return `<div class="card asset-group" data-act="cardPlan"><div class="grp-head"><span>카드 결제 예정</span><span class="num">${won(p.total)}</span></div>
    ${due.slice(0, 3).map((r) => `<div class="li"><div class="l">${md(r.dueDate)} ${esc(r.name)}${r.dueDate < today ? ' <span class="tag warn">결제 기록 없음</span>' : ''}</div><div class="r num">${won(r.due)}</div></div>`).join('')}
    ${due.length > 3 ? `<div class="li"><div class="l"><div class="s">그 밖에 ${due.length - 3}장</div></div></div>` : ''}
    <div class="li"><div class="l"><div class="s">${p.open ? `지금 쓰는 중 ${won(p.open)}원 · ${md(nextOpen)} 결제` : '이번 주기엔 아직 쓴 돈이 없어요'}${short.length ? ` · <span class="exp">${esc(short.map((b) => `${b.name} ${man(b.short)}원 모자람`).join(', '))}</span>` : ''}</div></div><div class="r">›</div></div></div>`;
}

export function cardPlanSheet() {
  sheet('카드 결제 예정', (body) => {
    const { p } = plan();
    const today = todayYmd();
    body.innerHTML = `<div class="sumstrip num">
        <div><div class="k">결제 예정</div><div class="v">${won(p.total)}</div></div>
        <div><div class="k">지금 쓰는 중</div><div class="v">${won(p.open)}</div></div></div>
      ${p.banks.length ? `<div class="card"><h3>출금 통장</h3>${p.banks.map((b) => `<div class="li"><div class="l">${esc(b.name)}<div class="s">잔액 ${won(b.balance)}원 · 빠져나갈 돈 ${won(b.need)}원</div></div><div class="r num ${b.short ? 'exp' : 'inc'}">${b.short ? `${won(b.short)} 모자람` : '충분'}</div></div>`).join('')}</div>` : ''}
      <div class="card">${p.rows.map((r) => `<div class="li"><div class="l">${esc(r.name)}<div class="s">${r.due > 0 ? `${md(r.dueDate)} ${won(r.due)}원${r.dueDate < today ? ' (결제일 지남, 결제 기록 없음)' : ''} · ` : ''}이번 주기 ${won(r.open)}원 → ${md(r.openDate)} 결제${r.bankId ? ` · ${esc(assetName(r.bankId))}에서` : ' · 출금 통장 없음'}</div></div><div class="r num">${won(r.due)}</div></div>`).join('')}</div>
      <div class="form"><p class="note">결제 예정은 지난 정산일까지 쓰고 아직 갚지 않은 금액이에요. 지금 쓰는 중인 금액은 다음 결제일에 나가요. 할부는 이 앱에 들어온 금액 그대로 세요(카드사가 나눠 청구하는 할부 회차는 따로 알 수 없어요). 출금 통장은 자산 정보에서 카드마다 고를 수 있어요.${p.noDay ? ` 결제일이 없는 카드 ${p.noDay}장은 빠졌어요.` : ''}</p></div>`;
  }, { full: true });
}

// ---- 목표 저축 ----
const goals = () => state.settings.goals || [];
const gStatus = (g) => goalStatus(g, store.shownTx(), state.invest, todayYmd());

function goalLine(g, st) {
  if (st.done) return '목표 금액을 모았어요';
  const parts = [];
  if (g.due && st.months > 0) parts.push(`${ym(g.due)}까지 매달 ${man(st.need)}원`);
  else if (g.due) parts.push(`${ym(g.due)}이 지났어요 · ${man(st.left)}원 남음`);
  else parts.push(`${man(st.left)}원 남음`);
  if (st.pace != null) parts.push(st.pace > 0 ? `최근 월 ${man(st.pace)}원씩 늘어 ${st.eta ? `${ym(st.eta)} 예상` : ''}` : '최근 3달 늘지 않았어요');
  return parts.join(' · ');
}

export function goalCard() {
  const list = goals();
  if (!list.length) {
    if (!state.tx.length && !state.invest) return '';
    return `<div class="card asset-group" data-act="goals"><div class="li"><div class="l">목표 저축을 만들어 볼까요?<div class="s">여행, 딸 교육자금처럼 목표 금액과 날짜를 정하고 통장·투자 계좌를 묶으면, 잔액을 따라 저절로 채워져요.</div></div><div class="r">›</div></div></div>`;
  }
  return `<div class="card asset-group" data-act="goals"><div class="grp-head"><span>목표 저축</span><span class="r">›</span></div>
    ${list.map((g) => {
      const st = gStatus(g);
      return `<div class="li"><div class="l">${esc(g.name)} <span class="s">${man(st.now)} / ${man(st.target)}</span>${pbar(st.now, st.target, st.done ? '' : st.late ? 'warn' : '')}<div class="s" style="margin-top:4px">${esc(goalLine(g, st))}</div></div></div>`;
    }).join('')}</div>`;
}

export function goalsSheet() {
  sheet('목표 저축', (body) => {
    const draw = () => {
      const list = goals();
      body.innerHTML = `${list.map((g) => {
        const st = gStatus(g);
        const names = [...(g.assets || []).map((id) => assetName(id)), ...(g.invest || []).map((id) => (state.invest?.accounts || []).find((a) => a.id === id)?.name || id)];
        return `<div class="card"><div class="grp-head"><span>${esc(g.name)}</span><span class="num">${won(st.now)} / ${won(st.target)}</span></div>
          <div class="li"><div class="l">${pbar(st.now, st.target, st.late ? 'warn' : '')}<div class="s" style="margin-top:4px">${esc(goalLine(g, st))}</div><div class="s">묶은 계좌: ${esc(names.join(', ') || '없음')}</div></div></div>
          <div class="li"><button class="mini-btn" data-edit="${esc(g.id)}">고치기</button><button class="mini-btn" data-del="${esc(g.id)}">지우기</button></div></div>`;
      }).join('')}
      <div class="form"><div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px">
        <button class="btn ghost" data-new="trip" style="margin:0">여행</button>
        <button class="btn ghost" data-new="edu" style="margin:0">딸 교육자금</button>
        <button class="btn ghost" data-new="" style="margin:0">다른 목표</button></div>
      <p class="note">목표에 묶은 통장·투자 계좌의 잔액이 그대로 모은 금액이 돼요. 한 계좌를 여러 목표에 묶으면 겹쳐서 세요. 속도는 최근 3달 동안 늘어난 금액으로 셌어요(투자 계좌는 시세 변동도 들어가요).</p></div>`;
      body.querySelectorAll('[data-new]').forEach((b) => b.onclick = () => goalEdit(null, b.dataset.new));
      body.querySelectorAll('[data-edit]').forEach((b) => b.onclick = () => goalEdit(goals().find((g) => g.id === b.dataset.edit)));
      body.querySelectorAll('[data-del]').forEach((b) => b.onclick = async () => {
        const g = goals().find((x) => x.id === b.dataset.del);
        if (!g || !(await confirmBox(`${g.name} 목표를 지울까요? 계좌와 내역은 그대로예요.`, '지우기', true))) return;
        await store.saveSettings({ goals: goals().filter((x) => x.id !== g.id) });
      });
    };
    const off = store.onChange(draw);
    draw();
    const obs = new MutationObserver(() => { if (!body.isConnected) { off(); obs.disconnect(); } });
    obs.observe(document.body, { childList: true });
  }, { full: true });
}

function goalEdit(old, kind = '') {
  const inv = investSummary(state.invest);
  const accs = inv?.accounts || [];
  // Savings sit in accounts with money in them: cards, loans and other debts are left out.
  const assets = state.assets.filter((a) => a.status !== 'archived' && a.status !== 'hidden' && !isCardAsset(a) && !LOAN_WORDS.test(a.name) && !/할부|캐피탈/.test(a.name) && (derived().balances.get(a.id) || 0) >= 0);
  const x = old || {
    name: kind === 'trip' ? '여행' : kind === 'edu' ? '딸 교육자금' : '',
    assets: kind === 'trip' ? assets.filter((a) => /여행/.test(a.name)).map((a) => a.id) : [],
    invest: kind === 'edu' ? accs.filter((a) => a.owner === 'daughter').map((a) => a.id) : [],
  };
  sheet(old ? '목표 고치기' : '목표 만들기', (body, close) => {
    const bal = derived().balances;
    body.innerHTML = `<div class="form"><div class="fields">
        <div class="field"><label>이름</label><input data-f="name" value="${esc(x.name || '')}" placeholder="예: 여름 가족여행"></div>
        <div class="field"><label>목표 금액</label><input class="num" inputmode="numeric" data-f="target" value="${x.target ?? ''}" placeholder="예: 5,000,000"></div>
        <div class="field"><label>언제까지</label><input type="month" data-f="due" value="${esc(x.due || '')}"></div></div></div>
      <div class="card"><h3>묶을 계좌 <span class="h3-note">잔액이 모은 금액이 돼요</span></h3>
        ${accs.map((a) => `<label class="li"><input type="checkbox" data-inv="${esc(a.id)}" ${(x.invest || []).includes(a.id) ? 'checked' : ''} style="width:18px;height:18px;margin:0"><div class="l">${esc(a.name)} <span class="s">투자 · ${OWNER[a.owner] || ''}</span></div><div class="r num">${won(a.value)}</div></label>`).join('')}
        ${assets.map((a) => `<label class="li"><input type="checkbox" data-as="${esc(a.id)}" ${(x.assets || []).includes(a.id) ? 'checked' : ''} style="width:18px;height:18px;margin:0"><div class="l">${esc(a.name)}</div><div class="r num">${won(bal.get(a.id) || 0)}</div></label>`).join('')}
      </div>
      <div class="form"><p class="note">목표만을 위한 통장이 없으면 새로 만들어 이체해 두는 게 가장 정확해요.</p><button class="btn" data-save>저장</button></div>`;
    body.querySelector('[data-save]').onclick = async () => {
      const name = body.querySelector('[data-f="name"]').value.trim();
      const target = parseAmount(body.querySelector('[data-f="target"]').value);
      if (!name) return toast('이름을 넣어 주세요');
      if (!(target > 0)) return toast('목표 금액을 넣어 주세요');
      const g = {
        id: old?.id || uid(), name, target, due: body.querySelector('[data-f="due"]').value || undefined,
        assets: [...body.querySelectorAll('[data-as]:checked')].map((c) => c.dataset.as),
        invest: [...body.querySelectorAll('[data-inv]:checked')].map((c) => c.dataset.inv),
      };
      if (!g.assets.length && !g.invest.length) return toast('계좌를 하나 이상 골라 주세요');
      await store.saveSettings({ goals: [...goals().filter((y) => y.id !== g.id), g] });
      close(); toast('목표를 저장했어요');
    };
  }, { full: true });
}

// ---- 딸 증여 한도 ----
const childAccs = () => (state.invest?.accounts || []).filter((a) => a.owner === 'daughter');
const gSet = () => state.settings.gift || null;
const ymd2 = (s) => `${s.slice(0, 4)}년 ${Number(s.slice(5, 7))}월 ${Number(s.slice(8, 10))}일`;

export function giftCard() {
  const g = gSet();
  if (!g) {
    if (!childAccs().length) return '';
    return `<div class="card asset-group" data-act="gift"><div class="li"><div class="l">딸 증여 한도를 챙겨 볼까요?<div class="s">미성년 자녀는 부모에게 10년 동안 ${man(MINOR_LIMIT)}원까지 증여세 없이 받을 수 있어요. 지금까지 준 돈만 한 번 넣으면 그 뒤로는 딸 계좌에 들어간 돈을 저절로 더해요.</div></div><div class="r">›</div></div></div>`;
  }
  const st = giftStatus(g, store.shownTx(), state.invest, childAccs().map((a) => a.id), todayYmd());
  return `<div class="card asset-group" data-act="gift"><div class="grp-head"><span>딸 증여 한도</span><span class="num">${man(st.used)} / ${man(MINOR_LIMIT)}</span></div>
    <div class="li"><div class="l">${st.over ? `한도를 ${won(st.over)}원 넘었어요` : `${man(st.left)}원 더 줄 수 있어요`}${pbar(st.used, MINOR_LIMIT, st.over ? 'bad' : st.left < 2_000_000 ? 'warn' : '')}<div class="s" style="margin-top:4px">${esc(`${ymd2(st.start)}부터 ${ymd2(st.end)}까지 10년 한도`)}</div></div><div class="r">›</div></div></div>`;
}

export function giftSheet() {
  sheet('딸 증여 한도', (body, close) => {
    const g = gSet();
    const accs = childAccs();
    const inv = investSummary(state.invest);
    const paidIn = (inv?.accounts || []).filter((a) => a.owner === 'daughter').reduce((s, a) => s + (Number(a.cost) || a.holdings.reduce((t, h) => t + (Number(h.cost) || 0), 0)), 0);
    const st = g ? giftStatus(g, store.shownTx(), state.invest, accs.map((a) => a.id), todayYmd()) : null;
    const assets = state.assets.filter((a) => a.status !== 'archived' && !isCardAsset(a));
    body.innerHTML = `${st ? `<div class="sumstrip num">
        <div><div class="k">준 돈</div><div class="v">${won(st.used)}</div></div>
        <div><div class="k">남은 한도</div><div class="v ${st.over ? 'exp' : 'inc'}">${won(st.left)}</div></div></div>
      <div class="card"><div class="li"><div class="l">처음에 넣은 금액<div class="s">${md(g.asOf)}까지 준 돈</div></div><div class="r num">${won(st.before)}</div></div>
        ${st.gifts.slice(-10).reverse().map((x) => `<div class="li"><div class="l">${md(x.date)} ${esc(x.what)}</div><div class="r num">${won(x.amount)}</div></div>`).join('')}
        ${st.gifts.length ? '' : '<div class="li"><div class="l"><div class="s">그 뒤로 들어간 돈은 아직 없어요.</div></div></div>'}</div>` : ''}
      <div class="form"><div class="fields">
        <div class="field"><label>지금까지 준 돈</label><input class="num" inputmode="numeric" data-f="before" value="${g ? g.before : ''}" placeholder="${paidIn ? `딸 계좌 매입금액 ${won(paidIn)}` : '예: 5,000,000'}"></div>
        <div class="field"><label>처음 준 날</label><input type="date" data-f="start" value="${esc(g?.start || '')}"></div>
        <div class="field"><label>딸 통장</label><div>${assets.map((a) => `<label class="chip" style="display:inline-block;margin:2px"><input type="checkbox" data-as="${esc(a.id)}" ${(g?.assets || []).includes(a.id) ? 'checked' : ''}> ${esc(a.name)}</label>`).join('') || '<span class="s">없음</span>'}</div></div>
        <div class="field"><label>더 찾을 말</label><input data-f="words" value="${esc(g?.words || '')}" placeholder="예: 세뱃돈 (쉼표로 여러 개)"></div></div>
        ${paidIn && !g ? `<button class="btn ghost" data-fill>딸 투자 계좌 매입금액 ${won(paidIn)}원으로 채우기</button>` : ''}
        <button class="btn" data-save>저장</button>
        <p class="note">미성년 자녀가 부모에게 받는 돈은 10년 동안 합쳐 ${man(MINOR_LIMIT)}원까지 증여세가 없어요. 아빠와 엄마가 준 돈은 한 사람이 준 것처럼 합쳐 세요(국세청 상속·증여 세금상식). 10년은 처음 준 날부터 세요. 저장한 날 다음 날부터는 딸 통장으로 들어간 이체, 내용이나 메모에 "증여"(또는 더 찾을 말)가 있는 내역, 체결 알림으로 본 딸 투자 계좌에 새로 넣은 돈을 저절로 더해요. 계좌 안에서 생긴 수익과 배당은 준 돈이 아니라서 세지 않아요. 지금까지 준 돈을 모르면 딸 계좌의 매입금액이 가까운 값이에요.</p></div>`;
    body.querySelector('[data-fill]')?.addEventListener('click', () => { body.querySelector('[data-f="before"]').value = paidIn; });
    body.querySelector('[data-save]').onclick = async () => {
      const before = parseAmount(body.querySelector('[data-f="before"]').value || '0');
      if (!Number.isFinite(before) || before < 0) return toast('지금까지 준 돈을 넣어 주세요 (없으면 0)');
      const next = {
        before, asOf: g?.asOf || todayYmd(), start: body.querySelector('[data-f="start"]').value || g?.start || undefined,
        assets: [...body.querySelectorAll('[data-as]:checked')].map((c) => c.dataset.as),
        words: body.querySelector('[data-f="words"]').value.trim() || undefined,
      };
      await store.saveSettings({ gift: next });
      close(); toast('저장했어요');
    };
  }, { full: true });
}
