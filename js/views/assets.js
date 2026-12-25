// 자산 tab: totals, groups with balances, one asset's history, editing assets and groups.
import * as store from '../store.js';
import { state, derived, isCardGroup } from '../store.js';
import { won, parseAmount, todayYmd } from '../util.js';
import { assetTotals, effects, cardBill } from '../calc.js';
import { netSeries } from '../networth.js';
import { investSummary, countedIds, profitOf, OWNER } from '../invest.js';
import { allocation, leanNote, KINDS } from '../alloc.js';
import { rebalance, DEFAULT_BAND } from '../rebalance.js';
import { divPlan } from '../divs.js';
import { isCardGroup as cardGroup } from '../store.js';
import { esc, sheet, toast, confirmBox } from '../ui.js';
import { inboxConf, sendPick } from '../inbox.js';
import { rowHtml } from './common.js';
import { openEntry } from './entry.js';
import { pensionCard, pensionSheet, loanCard, loansSheet, cardPlanCard, cardPlanSheet, goalCard, goalsSheet, giftCard, giftSheet } from './plan.js';

export function render(ui) {
  const { balances, groupById } = derived();
  const t = assetTotals(state.assets, balances);
  // 투자 평가액 counts as an asset, the same way the 순자산 추이 card counts it.
  const inv = investSummary(state.invest);
  if (inv) { const v = inv.sum(countedIds(state.invest, withDaughter())); t.assets += v; t.net += v; }
  const groups = [...state.groups].sort((a, b) => a.order - b.order);
  // Assets set to "숨기기" stay out of this list until "숨긴 자산 보기" is on, and out of every total, list and chart.
  const show = (a) => a.status === 'archived' ? ui.showArchived : a.status !== 'hidden' || ui.showHidden;
  let body = '';
  const sections = [...groups, { id: null, name: '그룹 없음' }];
  for (const g of sections) {
    const inGroup = state.assets.filter((a) => (a.groupId || null) === g.id);
    const items = inGroup.filter(show).sort((a, b) => a.order - b.order);
    if (!items.length) continue;
    const counted = inGroup.filter((a) => a.status !== 'archived' && a.status !== 'hidden' && a.includeInTotal !== false);
    if (isCardGroup(g)) { body += cardGroupHtml(g, items, counted, balances); continue; }
    const sum = counted.reduce((s, a) => s + (balances.get(a.id) || 0), 0);
    body += `<div class="card asset-group"><div class="grp-head"><span>${esc(g.name)}</span><span class="num ${sum < 0 ? 'exp' : ''}">${won(sum)}</span></div>
      ${items.map((a) => {
        const v = balances.get(a.id) || 0;
        const sub = subLine(a, linkedTo(a.name));
        return `<div class="li" data-act="asset" data-id="${esc(a.id)}"><div class="l">${esc(a.name)}${sub ? `<div class="s">${esc(sub)}</div>` : ''}</div>
          <div class="r num ${v < 0 ? 'exp' : v > 0 ? 'inc' : 'mut'}">${won(v)}</div></div>`;
      }).join('')}</div>`;
  }
  const archived = state.assets.filter((a) => a.status === 'archived').length;
  const hidden = state.assets.filter((a) => a.status === 'hidden').length;
  const html = `<header class="topbar"><div class="topbar-row"><h1>자산</h1><div style="display:flex;gap:6px"><button class="mini-btn" data-act="pickHidden">숨길 자산</button><button class="mini-btn" data-act="newAsset">자산 추가</button></div></div></header>
    <div class="sumstrip num">
      <div><div class="k">자산</div><div class="v inc">${won(t.assets)}</div></div>
      <div><div class="k">부채</div><div class="v exp">${won(t.liabilities)}</div></div>
      <div><div class="k">합계</div><div class="v">${won(t.net)}</div></div>
    </div>
    ${cardPlanCard()}
    ${netCard()}
    ${investCard(inv)}
    ${pensionCard()}
    ${loanCard()}
    ${goalCard()}
    ${allocCard(inv)}
    ${divCard(inv)}
    ${giftCard()}
    ${body}
    ${hidden || archived ? '<div class="form">' : ''}
    ${hidden ? `<button class="btn ghost" data-act="toggleHidden">${ui.showHidden ? '숨긴 자산 가리기' : `숨긴 자산 ${hidden}개 보기`}</button>` : ''}
    ${archived ? `<div><button class="btn ghost" data-act="toggleArchived">${ui.showArchived ? '삭제한 자산 숨기기' : `삭제한 자산 ${archived}개 보기`}</button></div>` : ''}
    ${hidden || archived ? '</div>' : ''}`;
  return { html, actions };
}

function subLine(a, extra = '') {
  return [a.status === 'hidden' ? '숨김' : '', a.status === 'archived' ? '삭제한 자산' : '', extra, a.includeInTotal === false ? '합계에서 뺌' : ''].filter(Boolean).join(' · ');
}

const md = (s) => `${Number(s.slice(5, 7))}/${Number(s.slice(8, 10))}`;

/** 123,456,789 -> "1억 2,346만", 23,456,789 -> "2,346만". */
export function eok(v) {
  const sign = v < 0 ? '-' : '';
  const man = Math.round(Math.abs(v) / 10000);
  if (!man) return Math.abs(v) < 1 ? '0' : `${sign}${won(Math.abs(v))}원`;
  const e = Math.floor(man / 10000), r = man % 10000;
  if (!e) return `${sign}${r.toLocaleString('ko-KR')}만`;
  return `${sign}${e}억${r ? ` ${r.toLocaleString('ko-KR')}만` : ''}`;
}
const signed = (v) => `${v > 0 ? '+' : v < 0 ? '-' : ''}${eok(Math.abs(v))}`;

// The daughter's accounts are shown on their own and never counted in the 자산 total or net worth.
const withDaughter = () => false;
function series(n = 12) { return netSeries(state.tx, state.assets, todayYmd(), n, state.invest, withDaughter()); }

/** Month-end net worth as a line: values in 만원 at the first, last, highest and lowest points. */
function netChart(pts) {
  const W = 360, H = 120, x0 = 18, x1 = 342, top = 22, bottom = 92;
  const n = pts.length;
  const step = n > 1 ? (x1 - x0) / (n - 1) : 0;
  const X = (i) => x0 + i * step;
  const vals = pts.map((p) => p.net);
  let lo = Math.min(...vals), hi = Math.max(...vals);
  if (hi === lo) { hi += 1; lo -= 1; }
  const Y = (v) => bottom - ((v - lo) / (hi - lo)) * (bottom - top);
  const d = vals.map((v, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join('');
  const area = `${d}L${X(n - 1).toFixed(1)},${bottom}L${X(0).toFixed(1)},${bottom}Z`;
  const iMax = vals.indexOf(Math.max(...vals)), iMin = vals.indexOf(Math.min(...vals));
  const show = new Set([0, n - 1, iMax, iMin]);
  const labels = vals.map((v, i) => (show.has(i) ? `<text class="tv" x="${X(i).toFixed(1)}" y="${(Y(v) - 6).toFixed(1)}">${eok(v)}</text>` : '')).join('');
  const dots = vals.map((v, i) => `<circle class="dv" cx="${X(i).toFixed(1)}" cy="${Y(v).toFixed(1)}" r="${i === n - 1 ? 3 : 2}"/>`).join('');
  const xs = pts.map((p, i) => {
    const m = Number(p.key.slice(5));
    const t = i === 0 || m === 1 ? `${p.key.slice(2, 4)}.${m}` : `${m}월`;
    return `<text class="tx" x="${X(i).toFixed(1)}" y="${H - 8}">${t}</text>`;
  }).join('');
  return `<svg class="tchart net-chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="월말 순자산 추이">
    <path class="na" d="${area}"/><path class="lv" d="${d}"/>${dots}${labels}${xs}</svg>`;
}

/** 순자산 추이: the last 12 month-ends, with this month's and the year's change. */
function netCard() {
  const pts = series(12);
  if (!state.tx.length) return '';
  const last = pts[pts.length - 1], prev = pts[pts.length - 2], first = pts[0];
  const dm = last.net - prev.net, dy = last.net - first.net;
  const cls = (v) => (v > 0 ? 'inc' : v < 0 ? 'exp' : 'mut');
  const sync = state.settings.smsBalance !== false;
  return `<div class="card net-card" data-act="netDetail">
    <h3>순자산 추이 <span class="h3-note">월말 기준 · 누르면 자세히</span></h3>
    ${netChart(pts)}
    <div class="coach-grid three now-grid">
      <div><small>지금 순자산</small><b class="num">${eok(last.net)}</b></div>
      <div><small>지난달 말보다</small><b class="num ${cls(dm)}">${signed(dm)}</b></div>
      <div><small>${Number(first.key.slice(5))}월 말보다</small><b class="num ${cls(dy)}">${signed(dy)}</b></div></div>
    <div class="s net-sync">${sync ? '은행 알림에 잔액이 오면 그 계좌 잔액을 알림대로 맞춰요.' : '알림 잔액 맞추기가 꺼져 있어요.'}${investNote()}</div></div>`;
}

/** The detail sheet: 24 month-ends with changes, the notification balance switch and recent fixes. */
function netDetail() {
  sheet('순자산 추이', (body) => {
    const draw = () => {
      const pts = series(24);
      // Months before the first entry are left off the list.
      const from = Math.max(0, pts.findIndex((p) => p.assets || p.debts));
      const rows = pts.map((p, i) => ({ ...p, d: i ? p.net - pts[i - 1].net : null })).slice(from).reverse();
      const fixes = state.tx.filter((e) => e.auto === 'sms').sort((a, b) => (b.date + (b.time || '')).localeCompare(a.date + (a.time || ''))).slice(0, 8);
      const on = state.settings.smsBalance !== false;
      const nameOf = (id) => derived().assetById.get(id)?.name || '알 수 없는 자산';
      body.innerHTML = `<div class="card">${netChart(pts.slice(-12))}</div>
        <div class="card"><h3>알림 잔액 맞추기</h3>
          <label class="li"><div class="l">은행 알림의 잔액으로 계좌 잔액 맞추기<div class="s">알림을 저장할 때 앱 잔액과 다르면 차이만큼 "잔액 수정 (알림)"을 넣어요. 카드 문자의 누적 금액은 잔액이 아니라서 쓰지 않아요.</div></div>
          <input type="checkbox" data-sync ${on ? 'checked' : ''} style="width:20px;height:20px;margin:0"></label>
          ${fixes.length ? '<div class="li mut" style="font-size:12px">최근 맞춘 기록 · 누르면 고치거나 지울 수 있어요</div>' : ''}
          ${fixes.map((e) => `<div class="li" data-fix="${esc(e.id)}"><div class="l">${esc(nameOf(e.assetId))}<div class="s">${md(e.date)} ${esc(e.time || '')} · ${esc(e.memo || '')}</div></div><div class="r num ${e.amount < 0 ? 'exp' : 'inc'}">${e.amount > 0 ? '+' : ''}${won(e.amount)}</div></div>`).join('')
            || '<div class="li mut" style="font-size:13px">아직 알림으로 맞춘 잔액이 없어요.</div>'}</div>
        <div class="card"><h3>월말 순자산 <span class="h3-note">최근 ${rows.length}달</span></h3>
          ${rows.map((r, i) => `<div class="li"><div class="l">${r.key.slice(0, 4)}년 ${Number(r.key.slice(5))}월${i === 0 ? ' <span class="tag good">지금</span>' : ''}<div class="s">자산 ${eok(r.assets)} · 부채 ${eok(r.debts)}</div></div>
            <div class="r"><div class="num">${eok(r.net)}</div>${r.d == null ? '' : `<div class="s num ${r.d > 0 ? 'inc' : r.d < 0 ? 'exp' : 'mut'}" style="font-size:11px">${signed(r.d)}</div>`}</div></div>`).join('')}</div>
        <div class="form"><p class="note">자산 탭 합계에 들어가는 자산만 셌어요. 숨긴 자산, 합계에서 뺀 자산, 삭제한 자산은 빠져요.${investNote()}</p></div>`;
      // A fix opens its entry, where it can be changed or deleted like any 잔액 수정.
      body.querySelectorAll('[data-fix]').forEach((r) => r.onclick = () => { const e = state.tx.find((x) => x.id === r.dataset.fix); if (e) openEntry(e); });
      body.querySelector('[data-sync]').onchange = async (ev) => {
        await store.saveSettings({ smsBalance: ev.target.checked });
        toast(ev.target.checked ? '알림 잔액 맞추기를 켰어요' : '알림 잔액 맞추기를 껐어요');
      };
    };
    const off = store.onChange(draw);
    draw();
    const obs = new MutationObserver(() => { if (!body.isConnected) { off(); obs.disconnect(); } });
    obs.observe(document.body, { childList: true });
  }, { full: true });
}

/** One line on when the investment value starts counting, so the jump in that month reads right. */
function investNote() {
  const inv = investSummary(state.invest);
  return inv?.since ? ` 투자 평가액은 ${md(inv.since)}부터 더해요.` : '';
}

const pct = (r) => (r == null ? '' : `${r > 0 ? '+' : ''}${r.toFixed(2)}%`);
const toneOf = (v) => (v > 0 ? 'inc' : v < 0 ? 'exp' : 'mut');
/** "+1,234만 (+12.34%)" for 평가손익 and 수익률. */
const plText = (pl, rate) => (pl == null ? '' : `${pl > 0 ? '+' : pl < 0 ? '-' : ''}${eok(Math.abs(pl))} (${pct(rate)})`);
const chg = (v) => (v == null ? '' : `<div class="s num ${v > 0 ? 'inc' : v < 0 ? 'exp' : 'mut'}" style="font-size:11px">${v > 0 ? '+' : ''}${won(v)}</div>`);

/** 투자: one block per owner (본인, 딸), each account with today's value and the change since the last priced day. */
function investCard(inv) {
  if (!inv || !inv.accounts.length) return '';
  return pendingCard() + investBlocks(inv);
}

/** 체결 알림 whose account the inbox job couldn't tell: one tap each, and that account is known from then on. */
function pendingCard() {
  const list = (state.invest?.pending || []).filter((p) => !picked.has(p.id));
  if (!list.length) return '';
  return `<div class="card asset-group" data-act="pendingTrades"><div class="li"><div class="l">체결 ${list.length}건이 어느 계좌인지 골라 주세요<div class="s">계좌마다 한 번만 고르면 다음부터는 저절로 들어가요.</div></div><div class="r">›</div></div></div>`;
}
const picked = new Set();

function pendingSheet() {
  const inv = investSummary(state.invest);
  const list = (state.invest?.pending || []).filter((p) => !picked.has(p.id));
  if (!list.length) return;
  sheet('체결 계좌 고르기', (body, close) => {
    body.innerHTML = `<div class="card">${list.map((p) => `<div class="li"><div class="l">${esc(p.name || p.code)}<div class="s">${esc(md(p.day))} · ${p.side === 'sell' ? '매도' : '매수'} ${Number(p.qty).toLocaleString('ko-KR')}주 · ${won(p.amount)}${p.usd ? '달러' : '원'}</div>
      <div class="chips" style="margin-top:6px">${(p.candidates || []).map((id) => { const a = inv.accounts.find((x) => x.id === id); return a ? `<button class="chip" data-pid="${esc(p.id)}" data-acc="${esc(id)}">${esc(a.name)}</button>` : ''; }).join('')}</div></div></div>`).join('')}</div>
      <div class="form"><p class="note">미래에셋 체결 알림에 계좌 이름이 없어서, 같은 종목을 가진 계좌가 여럿이면 처음 한 번만 물어봐요.</p></div>`;
    body.querySelectorAll('button[data-pid]').forEach((b) => b.addEventListener('click', async () => {
      const conf = inboxConf();
      if (!conf) { toast('알림 받는 곳 설정이 필요해요'); return; }
      b.disabled = true;
      if (!(await sendPick(conf, b.dataset.pid, b.dataset.acc).catch(() => false))) { b.disabled = false; toast('보내지 못했어요. 인터넷 연결을 봐 주세요'); return; }
      picked.add(b.dataset.pid);
      window.dispatchEvent(new Event('money-invest-refresh'));
      toast('1분쯤 뒤에 보유 수량에 들어가요');
      close();
    }));
  });
}

function investBlocks(inv) {
  const when = inv.asOf ? `${md(inv.asOf)} 기준` : '';
  const owners = Object.keys(OWNER).filter((o) => inv.accounts.some((a) => a.owner === o));
  return owners.map((o) => {
    const list = inv.accounts.filter((a) => a.owner === o);
    const total = list.reduce((s, a) => s + a.value, 0);
    const p = profitOf(list);
    const foot = o === 'me' ? '' : '<div class="li"><div class="l"><div class="s">자산 합계와 순자산에는 넣지 않아요.</div></div></div>';
    return `<div class="card asset-group invest-card"><div class="grp-head"><span>투자 · ${OWNER[o]} <span class="h3-note">${esc(when)}</span></span><span class="num">${won(total)}</span></div>
    ${p.pl != null ? `<div class="li"><div class="l"><div class="s">${list.every((a) => a.basis === 'principal') ? '원금' : list.some((a) => a.basis === 'principal') ? '원금·매입' : '매입'} ${eok(p.cost)} · 평가손익</div></div><div class="r num ${toneOf(p.pl)}">${plText(p.pl, p.rate)}</div></div>` : ''}
    ${list.map((a) => `<div class="li" data-act="invest" data-id="${esc(a.id)}"><div class="l">${esc(a.name)}<div class="s">${a.linkedName ? `${esc(wa(a.linkedName))} 같은 계좌 · ` : ''}${a.holdings.length}개 상품${a.rate != null ? ` · ${a.basis === "principal" ? "원금 대비 " : ""}수익률 <span class="${toneOf(a.pl)}">${pct(a.rate)}</span>` : ''}</div></div>
      <div class="r"><div class="num">${won(a.value)}</div>${chg(a.change)}</div></div>`).join('')}${foot}</div>`;
  }).join('');
}


/** One account's holdings: quantity, price, value and whether the price updates by itself. */
function investSheet(id) {
  const inv = investSummary(state.invest);
  const a = inv?.accounts.find((x) => x.id === id);
  if (!a) return;
  sheet(a.name, (body) => {
    const rows = [...a.holdings].sort((x, y) => y.worth - x.worth);
    body.innerHTML = `<div class="sumstrip num">
        <div><div class="k">평가액</div><div class="v">${won(a.value)}</div></div>
        <div><div class="k">평가손익</div><div class="v ${toneOf(a.pl)}">${a.pl == null ? '-' : `${a.pl > 0 ? '+' : ''}${won(a.pl)}`}</div></div>
        <div><div class="k">수익률</div><div class="v ${toneOf(a.pl)}">${a.rate == null ? '-' : pct(a.rate)}</div></div></div>
      <p class="note" style="margin:4px 2px 8px">${a.basis === 'principal' ? `계좌 수익률: 넣은 원금 ${won(a.cost)}원 기준(증권사 화면과 같은 기준) · 종목 수익률: 매입금액 기준` : '수익률: 매입금액 기준'}</p>
      <div class="card">${rows.map((h) => {
        const usd = (v) => `$${Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
        const detail = h.type === 'stock' && h.qty && h.currency === 'USD' ? `${h.qty.toLocaleString('ko-KR')}주 × ${usd(h.price)}` : h.type === 'stock' && h.qty ? `${h.qty.toLocaleString('ko-KR')}주 × ${won(h.price)}원` : h.type === 'fund' && h.qty && h.nav ? `${h.qty.toLocaleString('ko-KR')}좌 · 기준가 ${h.nav.toLocaleString('ko-KR')}` : '';
        const when = h.priceDate ? `${md(h.priceDate)} 기준` : '';
        const plLine = h.pl == null ? '' : `<div class="s num ${toneOf(h.pl)}" style="font-size:11px">${h.pl > 0 ? '+' : ''}${won(h.pl)} (${pct(h.rate)})</div>`;
        return `<div class="li"><div class="l">${esc(h.name)}<div class="s">${esc([detail, h.cost ? `매입 ${won(h.cost)}` : '', when, h.elsewhere ? `${a.linkedName || '앱의 통장'} 잔액으로 세요` : ''].filter(Boolean).join(' · '))}</div></div><div class="r"><div class="num">${won(h.worth)}</div>${plLine}</div></div>`;
      }).join('')}</div>
      <div class="form"><p class="note">ETF·주식은 평일 오후 4시 40분마다 가장 최근 종가로 평가액이 바뀌어요. 미국 주식은 그때 환율로 원화로 바꿔요.${a.holdings.some((h) => h.currency === 'USD') && inv.fx?.USD ? ` 지금 환율은 1달러 ${won(inv.fx.USD)}원이에요.` : ''}${a.basis === 'principal' ? ' 계좌 수익률은 넣은 원금 대비라서 팔아서 남긴 이익과 배당도 들어가요. 종목 수익률은 매입금액 대비예요.' : ' 수익률은 매입금액 대비이고, 매입금액이 없는 현금은 빼고 셌어요.'} 펀드와 현금·예금은 마지막으로 받은 계좌현황 금액 그대로예요. 수량은 계좌현황을 받은 날 기준이에요.</p></div>`;
  }, { full: true });
}

// Card group: two amount columns, 결제예정금액 (already on a closed bill) and 미결제금액 (everything owed).
function cardGroupHtml(g, items, counted, balances) {
  const today = todayYmd();
  const bills = new Map(items.concat(counted).map((a) => [a.id, cardBill(a, state.tx, today)]));
  const amt = (a) => bills.get(a.id) || { due: 0, unpaid: Math.max(0, -(balances.get(a.id) || 0)) };
  const dueSum = counted.reduce((s, a) => s + amt(a).due, 0);
  const unpaidSum = counted.reduce((s, a) => s + amt(a).unpaid, 0);
  const cell = (v, cls = '') => `<div class="num ${cls}">${won(v)}</div>`;
  return `<div class="card asset-group card-group">
    <div class="grp-head cols"><span>${esc(g.name)}</span>
      <div class="num"><small>결제예정금액</small>${won(dueSum)}</div>
      <div class="num ${unpaidSum > 0 ? 'exp' : ''}"><small>미결제금액</small>${won(unpaidSum)}</div></div>
    ${items.map((a) => {
      const b = bills.get(a.id);
      const info = b ? `${md(b.dueDate)} 결제 · 정산 ${a.card.closeDay || 1}일` : '결제일 없음';
      const sub = subLine(a, info);
      const v = amt(a);
      return `<div class="li cols" data-act="asset" data-id="${esc(a.id)}"><div class="l">${esc(a.name)}<div class="s">${esc(sub)}</div></div>
        ${cell(v.due, v.due > 0 ? '' : 'mut')}${cell(v.unpaid, v.unpaid > 0 ? 'exp' : 'mut')}</div>`;
    }).join('')}</div>`;
}

// Tick the assets to keep off the 자산 list. Each tap saves at once; totals don't change.
function pickHidden() {
  sheet('숨길 자산 고르기', (body) => {
    const draw = () => {
      const groups = [...state.groups].sort((a, b) => a.order - b.order);
      const { balances } = derived();
      const sections = [...groups, { id: null, name: '그룹 없음' }];
      body.innerHTML = `<div class="form"><p class="note">체크한 자산은 자산 목록에서 숨기고, 합계·순자산·자산 배분·내역·통계·예산·월간 리포트 어디에도 넣지 않아요. 다른 자산과 오간 이체는 그쪽 잔액이 맞게 남겨요. 체크를 풀면 원래대로 돌아와요.</p></div>` + sections.map((g) => {
        const items = state.assets.filter((a) => (a.groupId || null) === g.id && a.status !== 'archived').sort((a, b) => a.order - b.order);
        if (!items.length) return '';
        return `<div class="card"><div class="grp-head"><span>${esc(g.name)}</span></div>${items.map((a) => {
          const v = balances.get(a.id) || 0;
          return `<label class="li"><input type="checkbox" data-hide="${esc(a.id)}" ${a.status === 'hidden' ? 'checked' : ''} style="width:18px;height:18px;margin:0">
            <div class="l">${esc(a.name)}</div><div class="r num ${v < 0 ? 'exp' : v > 0 ? 'inc' : 'mut'}">${won(v)}</div></label>`;
        }).join('')}</div>`;
      }).join('');
      body.querySelectorAll('[data-hide]').forEach((c) => c.onchange = async () => {
        const a = derived().assetById.get(c.dataset.hide);
        if (a) await store.saveItem('assets', { ...a, status: c.checked ? 'hidden' : 'active' });
      });
    };
    draw();
  }, { full: true });
}

function assetSheet(id) {
  sheet('', (body, close) => {
    const draw = () => {
      const a = derived().assetById.get(id);
      if (!a) return close();
      const list = state.tx.filter((e) => e.assetId === id || e.toAssetId === id)
        .sort((x, y) => (x.date + (x.time || '')).localeCompare(y.date + (y.time || '')) || (x.ts || 0) - (y.ts || 0));
      let run = 0;
      const withBal = list.map((e) => {
        for (const [aid, d] of effects(e)) if (aid === id) run += d;
        return { e, bal: run };
      });
      const recent = withBal.slice(-200).reverse();
      body.closest('.sheet').querySelector('h2').textContent = a.name;
      body.innerHTML = `<div class="sumstrip num" style="grid-template-columns:1fr"><div><div class="k">잔액</div><div class="v" style="font-size:22px">${won(run)}</div></div></div>
        <div class="form" style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
          <button class="btn ghost" data-bal style="margin:0">잔액 맞추기</button>
          <button class="btn ghost" data-edit style="margin:0">자산 정보</button></div>
        <div class="card">${recent.map(({ e, bal }) => `<div style="position:relative">${rowHtml(e)}<div class="sub num" style="font-size:11px;text-align:right;padding:0 14px 6px;margin-top:-6px">${e.date.slice(2).replace(/-/g, '.')} · 잔액 ${won(bal)}</div></div>`).join('') || '<div class="empty">내역이 없어요.</div>'}
        ${withBal.length > 200 ? `<div class="li mut" style="font-size:13px">최근 200건만 보여요. 전체 ${withBal.length}건</div>` : ''}</div>`;
      body.querySelectorAll('[data-act="edit"]').forEach((r) => r.onclick = () => { const e = state.tx.find((x) => x.id === r.dataset.id); if (e) openEntry(e); });
      body.querySelector('[data-bal]').onclick = () => setBalanceSheet(a, run);
      body.querySelector('[data-edit]').onclick = () => editAsset(a);
    };
    const off = store.onChange(draw);
    draw();
    const obs = new MutationObserver(() => { if (!body.isConnected) { off(); obs.disconnect(); } });
    obs.observe(document.body, { childList: true });
  }, { full: true });
}

function setBalanceSheet(a, cur) {
  sheet('잔액 맞추기', (body, close) => {
    body.innerHTML = `<div class="form"><p class="note">지금 잔액 ${won(cur)}원. 실제 잔액을 넣으면 차이만큼 "잔액 수정" 내역이 생겨요. 수입·지출 합계에는 들어가지 않아요.</p>
      <div class="fields"><div class="field"><label>실제 잔액</label><input class="amount num" inputmode="decimal" data-v value="${Math.round(cur)}"></div></div>
      <button class="btn" data-save>저장</button></div>`;
    body.querySelector('[data-save]').onclick = async () => {
      const v = parseAmount(body.querySelector('[data-v]').value);
      if (!Number.isFinite(v)) return toast('금액을 넣어 주세요');
      const r = await store.setBalance(a.id, v);
      close(); toast(r ? '잔액을 맞췄어요' : '이미 같은 금액이에요');
    };
  });
}

export function editAsset(a = null) {
  const isNew = !a;
  const x = a ? { ...a, card: { ...(a.card || {}) } } : { name: '', groupId: [...state.groups].sort((p, q) => p.order - q.order)[0]?.id || null, status: 'active', card: {} };
  sheet(isNew ? '자산 추가' : '자산 정보', (body, close) => {
    const groups = [...state.groups].sort((p, q) => p.order - q.order);
    const { groupById } = derived();
    const banks = state.assets.filter((b) => b.status !== 'archived' && b.id !== x.id && !isCardGroup(groupById.get(b.groupId)));
    const cardOn = (gid) => isCardGroup(groupById.get(gid));
    body.innerHTML = `<div class="form"><div class="fields">
        <div class="field"><label>이름</label><input data-f="name" value="${esc(x.name)}" placeholder="예: 생활비 통장"></div>
        <div class="field"><label>그룹</label><select data-f="groupId">${groups.map((g) => `<option value="${esc(g.id)}" ${g.id === x.groupId ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}<option value="__new">+ 새 그룹</option></select></div>
        <div class="field"><label>상태</label><select data-f="status">
          <option value="active" ${x.status === 'active' ? 'selected' : ''}>보이기</option>
          <option value="hidden" ${x.status === 'hidden' ? 'selected' : ''}>숨기기 (어디에도 반영 안 함)</option>
          <option value="archived" ${x.status === 'archived' ? 'selected' : ''}>삭제 (기록만 남김)</option></select></div>
        <div class="field"><label>합계 포함</label><input type="checkbox" data-f="includeInTotal" ${x.includeInTotal === false ? '' : 'checked'} style="width:auto;justify-self:start"></div>
      </div>
      <div data-cardbox ${cardOn(x.groupId) ? '' : 'hidden'}>
      <p class="note">정산일부터 다음 달 정산일 전날까지 쓴 금액이 그다음 결제일에 나가요. 예를 들어 정산일 1일, 결제일 13일이면 지난달 1일부터 말일까지 쓴 금액이 이번 달 13일에 나가요.</p>
      <div class="fields">
        <div class="field"><label>결제일</label><input inputmode="numeric" data-c="payDay" value="${esc(x.card.payDay ?? '')}" placeholder="예: 14"></div>
        <div class="field"><label>정산일</label><input inputmode="numeric" data-c="closeDay" value="${esc(x.card.closeDay ?? '')}" placeholder="비우면 1일"></div>
        <div class="field"><label>출금 통장</label><select data-c="linkedAssetId"><option value="">없음</option>${banks.map((b) => `<option value="${esc(b.id)}" ${b.id === x.card.linkedAssetId ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}</select></div>
      </div></div>
      <div class="fields"><div class="field"><label>메모</label><textarea data-f="memo" rows="1">${esc(x.memo || '')}</textarea></div></div>
      <button class="btn" data-save>저장</button>
      ${isNew ? '' : '<button class="btn danger" data-del>자산 지우기</button>'}</div>`;
    body.querySelector('[data-f="groupId"]').addEventListener('change', (ev) => { body.querySelector('[data-cardbox]').hidden = !cardOn(ev.target.value); });
    body.querySelector('[data-save]').onclick = async () => {
      const g = body.querySelector('[data-f="groupId"]');
      let groupId = g.value;
      if (groupId === '__new') {
        const name = prompt('새 그룹 이름');
        if (!name) return;
        groupId = (await store.saveItem('groups', { name: name.trim(), order: groups.length + 1 })).id;
      }
      const name = body.querySelector('[data-f="name"]').value.trim();
      if (!name) return toast('이름을 넣어 주세요');
      // Card days only count for assets in a card group. An emptied box clears that day.
      const card = cardOn(groupId) ? { ...x.card } : {};
      if (cardOn(groupId)) for (const i of body.querySelectorAll('[data-c]')) {
        const v = i.value.trim();
        if (!v) { delete card[i.dataset.c]; continue; }
        card[i.dataset.c] = i.dataset.c === 'linkedAssetId' ? v : Math.min(31, Math.max(1, Number(v) || 1));
      }
      const out = {
        ...x, name, groupId,
        status: body.querySelector('[data-f="status"]').value,
        includeInTotal: body.querySelector('[data-f="includeInTotal"]').checked,
        memo: body.querySelector('[data-f="memo"]').value,
        card: Object.keys(card).length ? card : undefined,
      };
      if (!out.card) delete out.card;
      if (out.includeInTotal) delete out.includeInTotal;
      if (isNew) out.order = state.assets.filter((b) => b.groupId === groupId).length + 1;
      await store.saveItem('assets', out);
      close(); toast('저장했어요');
    };
    body.querySelector('[data-del]')?.addEventListener('click', async () => {
      const used = state.tx.some((e) => e.assetId === x.id || e.toAssetId === x.id);
      if (used) {
        if (!(await confirmBox('이 자산에 내역이 있어서 완전히 지우면 기록이 깨져요. 대신 "삭제한 자산"으로 옮겨 기록은 남길게요.', '옮기기'))) return;
        await store.saveItem('assets', { ...x, status: 'archived' });
      } else {
        if (!(await confirmBox(`${x.name}을(를) 지울까요?`, '지우기', true))) return;
        await store.deleteItem('assets', x.id);
      }
      close(); toast('정리했어요');
    });
  }, { full: true });
}

const actions = {
  netDetail: () => netDetail(),
  pension: () => pensionSheet(),
  loans: () => loansSheet(),
  cardPlan: () => cardPlanSheet(),
  goals: () => goalsSheet(),
  gift: () => giftSheet(),
  invest: (t) => investSheet(t.dataset.id),
  pendingTrades: () => pendingSheet(),
  alloc: () => allocSheet(),
  divs: () => divSheet(),
  asset: (t) => assetSheet(t.dataset.id),
  newAsset: () => editAsset(null),
  toggleArchived: (t, ui) => { ui.showArchived = !ui.showArchived; ui.rerender(); },
  toggleHidden: (t, ui) => { ui.showHidden = !ui.showHidden; ui.rerender(); },
  pickHidden: () => pickHidden(),
};

// ---- 자산 배분 ----
// Investment-like names among the app's own assets: those are not cash, and the investment data already counts its accounts.
const INVEST_NAME = /(증권|주식|펀드|ETF|연금|IRP|퇴직|ISA|코인|가상자산|투자)/i;

/** One's own money by kind: the investment holdings (본인 only), and with withBank the app's own positive balances as 현금·예금. */
function myAllocation(inv, withBank) {
  const mine = countedIds(state.invest, false);
  const holdings = inv ? inv.accounts.filter((a) => mine.has(a.id)).flatMap((a) => a.holdings) : [];
  const bank = [];
  if (withBank) {
    const { balances, groupById } = derived();
    for (const a of state.assets) {
      if (a.status === 'archived' || a.status === 'hidden' || a.includeInTotal === false || cardGroup(groupById.get(a.groupId)) || INVEST_NAME.test(a.name || '')) continue;
      const v = balances.get(a.id) || 0;
      if (v > 0) bank.push({ name: a.name, amount: v });
    }
  }
  return allocation(holdings, bank);
}
const allocBank = () => state.settings.allocBank !== false;
/** 목표 비중 in % per kind, with band (%p), or null when not set. */
const allocTarget = () => { const t = state.settings.allocTarget; return t && KINDS.some((k) => Number(t[k.id]) > 0) ? t : null; };

function allocBar(a) {
  return `<div class="al-bar">${a.kinds.filter((k) => k.amount > 0).map((k) => `<i class="al-${k.id}" style="width:${(k.share * 100).toFixed(2)}%"></i>`).join('')}</div>`;
}
const pct0 = (r) => `${(r * 100).toFixed(r > 0 && r < 0.1 ? 1 : 0)}%`;

function allocCard(inv) {
  const a = myAllocation(inv, allocBank());
  if (!a.total || !inv) return '';
  const lean = leanNote(a);
  const t = allocTarget();
  const rb = t ? rebalance(a, t, t.band ?? DEFAULT_BAND) : null;
  const tag = rb ? (rb.off ? ' <span class="tag warn">목표에서 벗어남</span>' : ' <span class="tag good">목표대로</span>') : '';
  return `<div class="card asset-group" data-act="alloc"><div class="grp-head"><span>자산 배분 · 본인 <span class="h3-note">${allocBank() ? '예금 포함' : '투자만'}</span>${tag}</span><span class="r">›</span></div>
    <div style="padding:2px 12px 10px">${allocBar(a)}
    <div class="al-legend">${a.kinds.filter((k) => k.amount > 0).map((k) => `<span><b class="al-dot al-${k.id}"></b>${k.name} ${pct0(k.share)}</span>`).join('')}</div>
    ${lean ? `<div class="s" style="margin-top:6px">${esc(lean)}</div>` : ''}</div></div>`;
}

function allocSheet() {
  sheet('자산 배분 · 본인', (body) => {
    const draw = () => {
      const inv = investSummary(state.invest);
      const a = myAllocation(inv, allocBank());
      body.innerHTML = `<div class="card"><label class="li"><div class="l">은행 예금도 현금으로 넣기<div class="s">끄면 투자 계좌만 나눠 봐요.</div></div><input type="checkbox" data-k="bank" ${allocBank() ? 'checked' : ''} style="width:20px;height:20px;margin:0"></label></div>
        <div class="card" style="padding:10px 12px">${allocBar(a)}<div class="s num" style="margin-top:6px">합계 ${won(a.total)}원</div></div>
        ${a.kinds.filter((k) => k.amount > 0).map((k) => `<div class="card"><div class="grp-head"><span><b class="al-dot al-${k.id}"></b>${k.name} ${pct0(k.share)}</span><span class="num">${won(k.amount)}</span></div>
          ${k.items.slice(0, 8).map((i) => `<div class="li"><div class="l">${esc(i.name)}</div><div class="r num">${won(i.amount)}</div></div>`).join('')}
          ${k.items.length > 8 ? `<div class="li"><div class="l"><div class="s">그 밖에 ${k.items.length - 8}개</div></div></div>` : ''}</div>`).join('')}
        <div class="form"><p class="note">본인 계좌만 셌고 딸 계좌는 뺐어요. 대출과 카드값은 넣지 않았어요.${allocBank() ? ' 이 앱의 자산 중 이름에 증권·연금·펀드 같은 말이 있는 건 투자 데이터와 겹칠 수 있어서 뺐어요.' : ''}
        섞인 상품은 이렇게 나눴어요: ${a.mixed.length ? a.mixed.map((m) => `${esc(m.name)}(${esc(m.note)})`).join(', ') : '없음'}. 채권혼합 ETF의 주식 부분은 이름에 미국·나스닥·S&P가 있으면 미국주식, TRF는 선진국 주식이라 기타 해외주식으로 셌어요. 미국 달러 단기채권은 채권이에요.</p></div>`;
      body.insertAdjacentHTML('beforeend', rebalanceHtml(a));
      wireRebalance(body, draw);
      body.querySelector('[data-k="bank"]').addEventListener('change', async (ev) => {
        await store.saveSettings({ allocBank: ev.target.checked });
        draw();
      });
    };
    draw();
  }, { full: true });
}

// ---- 리밸런싱 제안 ----
const pctNum = (r) => `${(r * 100).toFixed(1).replace(/\.0$/, '')}%`;
export function rebalanceHtml(a) {
  const t = allocTarget();
  const band = t?.band ?? DEFAULT_BAND;
  const rb = t ? rebalance(a, t, band) : null;
  const inputs = KINDS.map((k) => `<div class="field"><label>${k.name}</label><input inputmode="decimal" data-t="${k.id}" value="${t ? Number(t[k.id]) || 0 : ''}" placeholder="${pctNum(a.kinds.find((x) => x.id === k.id).share).replace('%', '')}"></div>`).join('');
  let advice = '';
  if (rb) {
    const list = (xs) => xs.map((x) => `${x.name} ${won(x.amount)}원`).join(', ');
    advice = `<div class="card"><h3>리밸런싱 제안 <span class="h3-note">${band}%p 넘게 벗어나면 알려요</span></h3>
      ${rb.rows.filter((r) => r.target > 0 || r.amount > 0).map((r) => `<div class="li"><div class="l">${r.name}<div class="s">지금 ${pctNum(r.share)} · 목표 ${pctNum(r.target)}</div></div><div class="r num ${r.off ? (r.gap > 0 ? 'inc' : 'exp') : 'mut'}">${r.gap > 0 ? '+' : ''}${won(r.gap)}</div></div>`).join('')}
      <div class="li"><div class="l"><div class="s">${rb.off
        ? `옮겨서 맞추기 · 줄일 것: ${list(rb.sell) || '없음'} · 늘릴 것: ${list(rb.buy) || '없음'}.${rb.newMoney != null && rb.fill.length ? ` 팔지 않고 새 돈으로만 맞추려면 ${won(rb.newMoney)}원이 더 필요해요 · 넣을 곳: ${list(rb.fill)}.` : ''}`
        : '모든 종류가 목표 범위 안에 있어요. 새로 넣는 돈은 목표보다 모자란 종류에 먼저 넣으면 돼요.'}</div></div></div></div>`;
  }
  return `${advice}<div class="card"><h3>목표 비중 <span class="h3-note">%로 넣으면 합계 100에 맞춰 셈해요</span></h3>
    <div class="form"><div class="fields">${inputs}<div class="field"><label>허용 범위 %p</label><input inputmode="decimal" data-t="band" value="${band}"></div></div>
    <button class="btn" data-tsave>목표 비중 저장</button>${t ? '<button class="btn ghost" data-tclear>목표 지우기</button>' : ''}
    <p class="note">금액은 지금 평가액 기준이에요. 퇴직연금(DC·IRP)은 주식형 같은 상품을 적립금의 70%까지만 담을 수 있어서(금융위원회 퇴직연금감독규정), 주식 비중을 늘릴 때는 연금저축이나 일반 계좌 쪽으로 맞추는 게 편해요. 이 제안은 사고팔기를 대신 하지 않아요.</p></div></div>`;
}
function wireRebalance(body, draw) {
  body.querySelector('[data-tsave]')?.addEventListener('click', async () => {
    const t = {};
    for (const k of KINDS) t[k.id] = Math.max(0, Number(body.querySelector(`[data-t="${k.id}"]`).value) || 0);
    if (!KINDS.some((k) => t[k.id] > 0)) return toast('비중을 하나 이상 넣어 주세요');
    t.band = Math.max(1, Number(body.querySelector('[data-t="band"]').value) || DEFAULT_BAND);
    await store.saveSettings({ allocTarget: t });
    toast('목표 비중을 저장했어요');
    draw();
  });
  body.querySelector('[data-tclear]')?.addEventListener('click', async () => { await store.saveSettings({ allocTarget: null }); draw(); });
}

// ---- 배당 예상 ----
const planOf = (inv, owner) => divPlan(inv.accounts.filter((a) => a.owner === owner), state.invest?.divs || {}, inv.fx || state.invest?.fx);

function divCard(inv) {
  if (!inv || !state.invest?.divs) return '';
  const p = planOf(inv, 'me');
  if (!p.total) return '';
  const now = new Date().getMonth();
  const next = [0, 1, 2].map((i) => (now + i) % 12);
  return `<div class="card asset-group" data-act="divs"><div class="grp-head"><span>배당 예상 · 본인 <span class="h3-note">1년, 세전</span></span><span class="num">${won(p.total)}</span></div>
    <div class="li"><div class="l"><div class="s">${next.map((m) => `${m + 1}월 ${eok(p.byMonth[m])}`).join(' · ')}</div></div><div class="r">›</div></div></div>`;
}

function divSheet() {
  let owner = 'me';
  sheet('배당 예상', (body) => {
    const draw = () => {
      const inv = investSummary(state.invest);
      if (!inv) return;
      const p = planOf(inv, owner);
      const max = Math.max(1, ...p.byMonth);
      const owners = Object.keys(OWNER).filter((o) => inv.accounts.some((a) => a.owner === o));
      const mm = (ms) => (ms.length === 12 ? '매달' : ms.map((m) => `${m}월`).join('·'));
      body.innerHTML = `${owners.length > 1 ? `<div class="seg" style="margin:4px 10px">${owners.map((o) => `<button class="${o === owner ? 'on' : ''}" data-o="${o}">${OWNER[o]}</button>`).join('')}</div>` : ''}
        <div class="sumstrip num"><div><div class="k">1년 예상 (세전)</div><div class="v inc">${won(p.total)}</div></div><div><div class="k">한 달 평균</div><div class="v">${won(Math.round(p.total / 12))}</div></div></div>
        <div class="card" style="padding:10px 12px"><div class="div-bars">${p.byMonth.map((v, i) => `<div><i style="height:${Math.round((v / max) * 60)}px"></i><span>${i + 1}</span></div>`).join('')}</div></div>
        <div class="card">${p.rows.map((r) => `<div class="li"><div class="l">${esc(r.name)}<div class="s">${esc(r.accName)} · ${mm(r.months)}${r.cur === 'USD' ? ` · 1주 1년 $${r.perShare}` : ` · 1주 1년 ${won(Math.round(r.perShare))}원`}${r.special ? ' · 특별배당 뺌' : ''}</div></div><div class="r num">${won(r.perYear)}</div></div>`).join('') || '<div class="li mut">배당을 주는 상품이 없어요.</div>'}</div>
        <div class="form"><p class="note">지난 1년 동안 실제로 나온 배당(분배금)에 지금 가진 수량을 곱한 값이라 앞으로 달라질 수 있어요. 지급 월은 지난 배당 날짜로 짐작했어요(국내 ETF는 월말 기준이라 다음 달 초에 들어와요).${owner === 'me' ? ' 연금계좌 배당은 계좌 안에 현금으로 쌓이고 세금은 나중에 연금을 받을 때 내요.' : ' 미국 주식 배당은 달러로 들어오고, 원화는 지금 환율로 바꾼 값이에요.'} 한 번만 나온 큰 배당(특별배당)은 빼고 평소 배당으로 셌어요. 배당 정보는 일주일에 한 번 새로 받아요.${p.unknown.length ? ` 배당 정보를 찾지 못한 상품: ${esc(p.unknown.join(', '))}.` : ''}</p></div>`;
      body.querySelectorAll('[data-o]').forEach((b) => b.addEventListener('click', () => { owner = b.dataset.o; draw(); }));
    };
    draw();
  }, { full: true });
}

/** "미래에셋 종합 CMA와 같은 계좌" on a bank account that an investment account's cash also lives in. */
function linkedTo(name) {
  const sq = (x) => String(x || '').replace(/\s/g, '');
  const a = (state.invest?.accounts || []).find((x) => x.cashInApp && x.linkedName && sq(x.linkedName) === sq(name));
  return a ? `투자의 ${wa(a.name + ' 계좌')} 같은 계좌 · 현금은 여기서 세요` : '';
}

/** The name with 와 or 과, by whether it ends in a final consonant (Latin letters read as their Korean names mostly end in a vowel). */
function wa(name) {
  const c = String(name).trim().slice(-1);
  const code = c.charCodeAt(0) - 0xac00;
  const batchim = code >= 0 && code < 11172 ? code % 28 !== 0 : /[LMNR]$/i.test(c);
  return `${name}${batchim ? '과' : '와'}`;
}
