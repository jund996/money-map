// 투자 tab: accounts and holdings, 자산 배분, 리밸런싱 제안 with ETFs, 리밸런싱 하면/안 하면 비교, 퇴직연금 위험자산 한도,
// 보수, 배당 예상, 연금 세액공제, 딸 증여. Only shows and suggests: the app never buys, sells or sends an order.
import * as store from '../store.js';
import { state, derived, isCardGroup as cardGroup } from '../store.js';
import { won } from '../util.js';
import { esc, sheet, toast } from '../ui.js';
import { inboxConf, sendPick } from '../inbox.js';
import { investSummary, countedIds, profitOf, OWNER } from '../invest.js';
import { allocation, leanNote, KINDS } from '../alloc.js';
import { rebalance, DEFAULT_BAND } from '../rebalance.js';
import { divPlan } from '../divs.js';
import { compare, backtest, kindStats } from '../simulate.js';
import { riskLimits, feeCheck, etfPlan, PRESETS, RISK_LIMIT, recommendMix, HORIZONS, DROPS } from '../investplan.js';
import { FEES_AS_OF } from '../etfs.js';
import { eok, wa } from './assets.js';
import { pensionCard, pensionSheet, giftCard, giftSheet } from './plan.js';

const md = (s) => `${Number(s.slice(5, 7))}/${Number(s.slice(8, 10))}`;
const mine = () => countedIds(state.invest, false);
const myAccounts = (inv) => { const ids = mine(); return inv.accounts.filter((a) => ids.has(a.id)); };

export function render() {
  const inv = investSummary(state.invest);
  const head = '<header class="topbar"><div class="topbar-row"><h1>투자</h1></div></header>';
  if (!inv || !inv.accounts.length) {
    return { html: `${head}<div class="empty">투자 계좌 정보가 아직 없어요.<br>알림 받는 곳이 연결되어 있어야 여기에 평가액이 보여요 (더보기 → 문자·알림 자동 입력).</div>`, actions };
  }
  const list = myAccounts(inv);
  const p = profitOf(list);
  const total = inv.sum(mine());
  const html = `${head}
    <div class="sumstrip num">
      <div><div class="k">평가액 · 본인</div><div class="v">${eok(total)}</div></div>
      <div><div class="k">평가손익</div><div class="v ${toneOf(p.pl)}">${p.pl == null ? '-' : `${p.pl > 0 ? '+' : p.pl < 0 ? '-' : ''}${eok(Math.abs(p.pl))}`}</div></div>
      <div><div class="k">수익률</div><div class="v ${toneOf(p.pl)}">${p.rate == null ? '-' : pct(p.rate)}</div></div>
    </div>
    ${investCard(inv)}
    ${trendCard(inv)}
    ${allocCard(inv)}
    ${rebalCard(inv)}
    ${compareCard(inv)}
    ${riskCard(inv)}
    ${feeCard(inv)}
    ${divCard(inv)}
    ${pensionCard()}
    ${giftCard()}
    <div class="form"><p class="note">이 탭은 보여 주고 제안만 해요. 사고팔기와 주문은 증권사 앱에서 직접 하셔야 해요.</p></div>`;
  return { html, actions };
}

const actions = {
  invest: (t) => investSheet(t.dataset.id),
  pendingTrades: () => pendingSheet(),
  alloc: () => allocSheet(),
  rebal: () => rebalSheet(),
  compare: () => compareSheet(),
  fees: () => feeSheet(),
  divs: () => divSheet(),
  pension: () => pensionSheet(),
  gift: () => giftSheet(),
};

// ---- 투자 평가액 추이 ----
function trendPoints(inv) {
  const hist = state.invest?.history || {};
  const ids = mine();
  return Object.keys(hist).sort().slice(-120).map((d) => ({ d, v: Object.entries(hist[d]).reduce((s, [id, v]) => s + (ids.has(id) ? Number(v) || 0 : 0), 0) })).filter((x) => x.v > 0);
}
function lineSvg(pts) {
  const W = 360, H = 110, x0 = 22, x1 = 338, top = 20, bottom = 84;
  const n = pts.length, step = n > 1 ? (x1 - x0) / (n - 1) : 0;
  const vals = pts.map((p) => p.v);
  let lo = Math.min(...vals), hi = Math.max(...vals);
  if (hi === lo) { hi += 1; lo -= 1; }
  const X = (i) => x0 + i * step, Y = (v) => bottom - ((v - lo) / (hi - lo)) * (bottom - top);
  const d = vals.map((v, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join('');
  const area = `${d}L${X(n - 1).toFixed(1)},${bottom}L${X(0).toFixed(1)},${bottom}Z`;
  const iMax = vals.indexOf(Math.max(...vals)), iMin = vals.indexOf(Math.min(...vals));
  const show = [...new Set([0, n - 1, iMax, iMin])];
  return `<svg class="tchart net-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="투자 평가액 추이"><path class="na" d="${area}"/><path class="lv" d="${d}"/>
    ${show.map((i) => `<circle class="dv" cx="${X(i).toFixed(1)}" cy="${Y(vals[i]).toFixed(1)}" r="2.4"/><text class="tv" x="${X(i).toFixed(1)}" y="${(Y(vals[i]) - 6).toFixed(1)}">${eok(vals[i])}</text>`).join('')}
    <text class="tx" x="${x0}" y="${H - 8}">${md(pts[0].d)}</text><text class="tx" x="${x1}" y="${H - 8}">${md(pts[n - 1].d)}</text></svg>`;
}
function trendCard(inv) {
  const pts = trendPoints(inv);
  if (!pts.length) return '';
  const first = pts[0], last = pts[pts.length - 1];
  const dv = last.v - first.v;
  return `<div class="card"><h3>투자 평가액 추이 · 본인 <span class="h3-note">${md(first.d)}부터</span></h3>
    ${pts.length >= 3 ? lineSvg(pts) : '<div class="li"><div class="l"><div class="s">평일 저녁마다 그날 평가액이 쌓여요. 사흘치가 모이면 그래프로 보여 드려요.</div></div></div>'}
    <div class="li"><div class="l"><div class="s">${md(first.d)}보다</div></div><div class="r num ${toneOf(dv)}">${dv > 0 ? '+' : dv < 0 ? '-' : ''}${eok(Math.abs(dv))}</div></div></div>`;
}

// ---- 리밸런싱 제안 (ETF) ----
function rebalState(inv) {
  const a = myAllocation(inv, allocBank());
  const t = allocTarget();
  return { a, t, rb: t ? rebalance(a, t, t.band ?? DEFAULT_BAND) : null };
}
function rebalCard(inv) {
  const { a, t, rb } = rebalState(inv);
  if (!a.total) return '';
  if (!rb) {
    return `<div class="card asset-group" data-act="rebal"><div class="grp-head"><span>리밸런싱 제안</span><span class="r">›</span></div>
      <div class="li"><div class="l">목표 비중을 정하면 무엇을 얼마나 줄이고 늘릴지, 어떤 ETF가 맞는지 알려 드려요<div class="s">질문 두 개에 답하면 목표 비중을 추천해 드려요.</div></div></div></div>`;
  }
  const big = [...rb.rows].filter((r) => r.off).sort((x, y) => Math.abs(y.gap) - Math.abs(x.gap))[0];
  const line = rb.off
    ? `${big.name} ${big.gap > 0 ? `${eok(big.gap)} 늘리기` : `${eok(-big.gap)} 줄이기`}${rb.off && rb.rows.filter((r) => r.off).length > 1 ? ` 외 ${rb.rows.filter((r) => r.off).length - 1}개` : ''}`
    : '모든 종류가 목표 범위 안에 있어요';
  return `<div class="card asset-group" data-act="rebal"><div class="grp-head"><span>리밸런싱 제안 ${rb.off ? '<span class="tag warn">목표에서 벗어남</span>' : '<span class="tag good">목표대로</span>'}</span><span class="r">›</span></div>
    <div class="li"><div class="l">${esc(line)}<div class="s">목표 ${KINDS.filter((k) => Number(t[k.id]) > 0).map((k) => `${k.name} ${t[k.id]}`).join(' · ')}</div></div></div></div>`;
}

function etfPlanHtml(inv, rb) {
  if (!rb) return '';
  const plan = etfPlan(rb, myAccounts(inv));
  const fee = (f) => (f == null ? '' : ` · 보수 ${f}%`);
  const buy = plan.buy.map((b) => `<div class="li"><div class="l"><b>${b.name} +${eok(b.amount)}</b>
      ${b.mine.length ? `<div class="s">가진 상품에 더하기: ${b.mine.map((m) => `${esc(m.name)}(${esc(m.acc)}${fee(m.fee)})`).join(', ')}</div>` : ''}
      <div class="s">${b.mine.length ? '새로 고른다면' : '고를 만한 ETF'}: ${b.picks.map((e) => `${esc(e.name)} ${e.code}${fee(e.fee)}${e.note ? ` (${esc(e.note)})` : ''}`).join(', ')}</div>
      ${b.tight.length ? `<div class="s">위험자산 여유가 ${b.tight.map((l) => `${esc(l.name)} ${l.room > 0 ? eok(l.room) : '0원'}`).join(', ')}뿐이에요. 퇴직연금에서 늘리려면 ${b.mix.length ? `같은 시장의 채권혼합 ETF(${b.mix.map((e) => `${esc(e.name)}${fee(e.fee)}`).join(', ')})를 사거나, ` : ''}연금저축·일반 계좌에서 사면 돼요.</div>` : ''}
    </div></div>`).join('');
  const sell = plan.sell.map((s) => `<div class="li"><div class="l"><b>${s.name} −${eok(s.amount)}</b>
      <div class="s">줄일 후보(큰 것부터): ${s.items.map((i) => `${esc(i.name)} ${eok(i.worth)}(${esc(i.acc)})`).join(', ') || '없음'}</div></div></div>`).join('');
  const how = rb.off ? '옮겨서 맞출 때' : (rb.fill?.length ? '새로 넣는 돈을 나눌 때' : '');
  if (!buy && !sell) return '';
  return `<div class="card"><h3>ETF로 맞추기 <span class="h3-note">${how}</span></h3>${sell}${buy}
    <div class="li"><div class="l"><div class="s">DC·IRP 돈은 계좌 밖으로 꺼낼 수 없어서, 그 계좌에서 판 돈은 그 계좌 안에서 다시 사야 해요. 보수는 ${FEES_AS_OF.slice(0, 4)}년 ${Number(FEES_AS_OF.slice(5))}월에 확인한 연 총보수예요(금융투자협회 공시, 운용사 안내). 같은 지수를 따르는 ETF는 보수가 낮고 규모가 큰 쪽이 대체로 유리해요. 연금계좌 안에서 팔고 사면 세금이 바로 붙지 않아요.</div></div></div></div>`;
}

function rebalSheet() {
  sheet('리밸런싱 제안', (body) => {
    const draw = () => {
      const inv = investSummary(state.invest);
      if (!inv) return;
      const { a, rb } = rebalState(inv);
      body.innerHTML = `<div class="card" style="padding:10px 12px">${allocBar(a)}<div class="al-legend">${a.kinds.filter((k) => k.amount > 0).map((k) => `<span><b class="al-dot al-${k.id}"></b>${k.name} ${pct0(k.share)}</span>`).join('')}</div></div>
        ${recHtml(inv, a)}${etfPlanHtml(inv, rb)}${rebalanceHtml(a)}${riskHtml(inv)}`;
      wireRebalance(body, draw);
      wireRec(body, inv, a, draw);
    };
    draw();
  }, { full: true });
}

// ---- 목표 비중 추천 ----
const profile = () => state.settings.riskProfile || {};
function recOf(inv, a) {
  const p = profile();
  if (!p.horizon || !p.drop) return null;
  const accs = myAccounts(inv);
  const investTotal = accs.reduce((s, x) => s + x.holdings.reduce((t, h) => t + (h.elsewhere ? 0 : h.worth || 0), 0), 0);
  return recommendMix(p, accs, a.total - investTotal);
}
const sameTarget = (x, y) => !!x && !!y && KINDS.every((k) => Math.round(Number(x[k.id]) || 0) === Math.round(Number(y[k.id]) || 0));

function recHtml(inv, a) {
  const p = profile();
  const seg = (q, list) => `<div class="seg" style="margin-top:6px">${list.map((o) => `<button data-q="${q}" data-v="${o.id}" class="${p[q] === o.id ? 'on' : ''}">${o.name}</button>`).join('')}</div>`;
  const rec = recOf(inv, a);
  let out = '';
  if (rec) {
    const bar = { kinds: KINDS.map((k) => ({ id: k.id, name: k.name, amount: rec.t[k.id], share: rec.t[k.id] / 100 })) };
    const m = state.invest?.market;
    const from = Object.fromEntries(a.kinds.map((k) => [k.id, k.share]));
    const years = compareYears();
    const mc = m ? compare(m, from, rec.t, { years, paths: 1000 }) : null;
    const saved = sameTarget(allocTarget(), rec.t);
    out = `<div class="li"><div class="l"><b>추천: 주식 ${rec.stock} · 채권 ${rec.t.bond} · 현금 ${rec.t.cash}</b>
        <div style="margin-top:6px">${allocBar(bar)}</div>
        <div class="al-legend">${bar.kinds.filter((k) => k.amount > 0).map((k) => `<span><b class="al-dot al-${k.id}"></b>${k.name} ${k.amount}%</span>`).join('')}</div>
        <div class="s" style="margin-top:6px">${rec.reasons.map(esc).join('<br>')}</div>
        ${mc ? `<div class="s" style="margin-top:6px">${years}년 뒤 중간값: 추천 비중(1년마다 맞추기) ${eok(mc.rebal.median * a.total)} · 지금 그대로 ${eok(mc.hold.median * a.total)}. 도중 최대 하락: ${(mc.rebal.mdd * 100).toFixed(0)}% · ${(mc.hold.mdd * 100).toFixed(0)}%.</div>` : ''}
      </div></div>
      <div class="form">${saved ? '<button class="btn ghost" data-cmp>이 비중으로 비교 차트 보기</button>' : '<button class="btn" data-recsave>이 비중을 목표로 정하기</button>'}</div>`;
  }
  return `<div class="card"><h3>목표 비중 추천받기 <span class="h3-note">참고용</span></h3>
    <div class="li"><div class="l">이 돈을 쓸 때까지 남은 기간${seg('horizon', HORIZONS)}</div></div>
    <div class="li"><div class="l">한 번에 얼마나 떨어져도 팔지 않고 버틸 수 있나요?${seg('drop', DROPS)}</div></div>
    ${out || '<div class="li"><div class="l"><div class="s">두 질문에 답하면 바로 추천 비중이 나와요.</div></div></div>'}
    <div class="li"><div class="l"><div class="s">흔히 쓰는 기준(기간이 길수록, 하락을 잘 견딜수록 주식을 늘림)으로 계산한 참고용이에요. 소득, 다른 자산, 연금을 받을 시기까지 보는 맞춤 투자 조언은 아니에요.</div></div></div></div>`;
}
function wireRec(body, inv, a, draw) {
  body.querySelectorAll('[data-q]').forEach((b) => b.addEventListener('click', async () => {
    await store.saveSettings({ riskProfile: { ...profile(), [b.dataset.q]: b.dataset.v } });
    draw();
  }));
  body.querySelector('[data-recsave]')?.addEventListener('click', async () => {
    const rec = recOf(inv, a);
    if (!rec) return;
    await store.saveSettings({ allocTarget: { ...rec.t, band: allocTarget()?.band ?? DEFAULT_BAND } });
    toast('추천 비중을 목표로 정했어요');
    draw();
  });
  body.querySelector('[data-cmp]')?.addEventListener('click', () => compareSheet());
}

// ---- 리밸런싱 하면 / 안 하면 ----
let simCache = { key: '', res: null };
function simulate(inv, years) {
  const m = state.invest?.market;
  if (!m) return null;
  const { a, t } = rebalState(inv);
  if (!a.total) return null;
  const from = Object.fromEntries(a.kinds.map((k) => [k.id, k.share]));
  const to = t || from;
  const key = JSON.stringify([m.to, m.months.length, from, to, years]);
  if (simCache.key !== key) simCache = { key, res: { mc: compare(m, from, to, { years }), bt: backtest(m, from, to), total: a.total, hasTarget: !!t, stats: kindStats(m), m, from } };
  return simCache.res;
}
const pctY = (r) => `${r >= 0 ? '+' : ''}${(r * 100).toFixed(1)}%`;

/** An axis label: 억 with one decimal when the chart spans less than about 3억, else whole 억 (or 만 below 1억). */
function tick(v, span) {
  if (v < 1e8) return `${Math.round(v / 1e6) * 100}만`.replace(/(\d)(?=(\d{3})+만)/g, '$1,');
  return `${(v / 1e8).toFixed(span < 3e8 ? 1 : 0)}억`;
}

function compareSvg(mc, total) {
  const W = 360, H = 160, x0 = 30, x1 = 296, top = 14, bottom = 128;
  const T = mc.years * 12;
  const all = [...mc.hold.band, ...mc.rebal.band];
  let lo = Math.min(...all.map((b) => b.p10)), hi = Math.max(...all.map((b) => b.p90));
  lo = Math.min(lo, 1); if (hi === lo) hi += 1;
  const X = (t) => x0 + (t / T) * (x1 - x0), Y = (v) => bottom - ((v - lo) / (hi - lo)) * (bottom - top);
  const band = (b) => `${b.map((p, i) => `${i ? 'L' : 'M'}${X(p.t).toFixed(1)},${Y(p.p90).toFixed(1)}`).join('')}${[...b].reverse().map((p) => `L${X(p.t).toFixed(1)},${Y(p.p10).toFixed(1)}`).join('')}Z`;
  const mid = (b) => b.map((p, i) => `${i ? 'L' : 'M'}${X(p.t).toFixed(1)},${Y(p.p50).toFixed(1)}`).join('');
  const ticks = [lo, (lo + hi) / 2, hi].map((v) => `<line class="zl" x1="${x0}" x2="${x1}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}"/><text class="tx" x="${x0 - 3}" y="${(Y(v) + 3).toFixed(1)}" style="text-anchor:end">${tick(v * total, (hi - lo) * total)}</text>`).join('');
  const when = (t) => (!t ? '지금' : t % 12 ? `${t < 12 ? t : (t / 12).toFixed(1)}${t < 12 ? '개월' : '년'}` : `${t / 12}년`);
  const xs = [0, T / 2, T].map((t) => `<text class="tx" x="${X(t).toFixed(1)}" y="${H - 14}">${when(t)}</text>`).join('');
  const endR = mc.rebal.band[mc.rebal.band.length - 1].p50, endH = mc.hold.band[mc.hold.band.length - 1].p50;
  const gap = Math.abs(Y(endR) - Y(endH)) < 11 ? (endR >= endH ? [-6, 6] : [6, -6]) : [0, 0];
  return `<svg class="tchart cmp-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="리밸런싱 하면과 안 하면의 예상 평가액">
    ${ticks}<path class="bh" d="${band(mc.hold.band)}"/><path class="br" d="${band(mc.rebal.band)}"/>
    <path class="mh" d="${mid(mc.hold.band)}"/><path class="mr" d="${mid(mc.rebal.band)}"/>
    <text class="er" x="${x1 + 3}" y="${(Y(endR) + 3 + gap[0]).toFixed(1)}">${eok(endR * total)}</text>
    <text class="eh" x="${x1 + 3}" y="${(Y(endH) + 3 + gap[1]).toFixed(1)}">${eok(endH * total)}</text>${xs}</svg>`;
}
const legend = (hasTarget) => `<div class="trend-legend cmp-legend"><span><i class="mr"></i>${hasTarget ? '목표 비중으로 맞추고 1년마다 다시 맞추기' : '지금 비중을 1년마다 다시 맞추기'}</span><span><i class="mh"></i>지금 그대로 두기</span><span><i class="bd"></i>10~90% 범위</span></div>`;

function cmpGrid(mc, total) {
  const cell = (s) => `<div><small>중간값</small><b class="num">${eok(s.median * total)}</b><small>연 ${pctY(s.cagr)}</small></div>
    <div><small>나쁜 경우(하위 10%)</small><b class="num">${eok(s.bad * total)}</b></div>
    <div><small>도중 최대 하락</small><b class="num exp">${(s.mdd * 100).toFixed(0)}%</b></div>`;
  return `<div class="cmp-grid"><div class="cmp-col r"><div class="cmp-t">리밸런싱</div>${cell(mc.rebal)}</div><div class="cmp-col h"><div class="cmp-t">그대로</div>${cell(mc.hold)}</div></div>`;
}

/** One plain sentence on which way came out ahead, and where the other one does better. */
function verdict(mc, total) {
  const name = (r) => (r ? '리밸런싱' : '그대로 두기');
  const medR = mc.rebal.median >= mc.hold.median;
  const dm = Math.abs(mc.rebal.median - mc.hold.median) * total;
  const dd = Math.round(Math.abs(mc.rebal.mdd - mc.hold.mdd) * 100);
  const ddR = mc.rebal.mdd >= mc.hold.mdd;
  const a = dm < total * 0.01 ? '두 방법의 중간값은 거의 같아요.' : `중간값은 ${name(medR)} 쪽이 ${eok(dm)} 많아요.`;
  const b = dd < 1 ? '' : ` 도중 최대 하락은 ${name(ddR)} 쪽이 ${dd}%p 작아요.`;
  return a + b;
}

/**
 * A few plain lines under the chart: what was compared, which way came out ahead and why,
 * and what rebalancing is for (keeping the mix, so one kind doesn't grow into most of the risk).
 */
function explain(s) {
  const { mc, total, hasTarget, from } = s;
  const out = [];
  if (!hasTarget) out.push('목표 비중을 아직 정하지 않아서, 지금 비중을 그대로 지키는 경우와 비교했어요. 리밸런싱 제안에서 목표를 정하면 그 비중으로 바뀌어요.');
  if (mc.years === 1) {
    out.push('1년이 지나야 처음 다시 맞추기 때문에, 1년 동안은 두 방법이 같아요.');
    return out;
  }
  out.push(verdict(mc, total));
  // The kind whose share grows most when left alone.
  const grow = KINDS.map((k) => ({ ...k, now: from[k.id] || 0, then: mc.hold.shares[k.id] || 0 })).sort((a, b) => (b.then - b.now) - (a.then - a.now))[0];
  if (grow && grow.then - grow.now >= 0.03) {
    const ahead = mc.hold.median > mc.rebal.median;
    out.push(`그대로 두면 많이 오르는 ${grow.name} 비중이 지금 ${Math.round(grow.now * 100)}%에서 ${mc.years}년 뒤 약 ${Math.round(grow.then * 100)}%로 커져요. ${ahead ? '그래서 중간값은 높지만, 그만큼 한쪽에 쏠려서 떨어질 때도 더 크게 떨어져요.' : '한쪽에 쏠리는 만큼 떨어질 때도 더 크게 떨어져요.'}`);
  }
  out.push('리밸런싱은 수익을 늘리는 방법이라기보다, 정해 둔 비중을 지켜서 한쪽으로 쏠리는 위험을 줄이는 방법이에요.');
  return out;
}

function compareCard(inv) {
  if (!state.invest?.market) return '';
  const s = simulate(inv, compareYears());
  if (!s?.mc) return '';
  const { mc, total } = s;
  return `<div class="card net-card" data-act="compare"><h3>리밸런싱 하면 vs 안 하면 <span class="h3-note">${mc.years}년 뒤 · 누르면 자세히</span></h3>
    ${compareSvg(mc, total)}${legend(s.hasTarget)}${cmpGrid(mc, total)}
    <div class="li"><div class="l"><div class="s">${explain(s).map(esc).join('<br>')}</div></div></div>
    <div class="s net-sync">${s.m.from.slice(0, 4)}~${s.m.to.slice(0, 4)}년 실제 월 수익률로 ${mc.paths.toLocaleString('ko-KR')}번 셈한 예상이에요. 보장된 수익이 아니에요.</div></div>`;
}
const YEARS = [1, 3, 5, 10];
const compareYears = () => (YEARS.includes(state.settings.compareYears) ? state.settings.compareYears : 10);

function compareSheet() {
  sheet('리밸런싱 하면 vs 안 하면', (body) => {
    const draw = () => {
      const inv = investSummary(state.invest);
      const s = inv && simulate(inv, compareYears());
      if (!s?.mc) { body.innerHTML = '<div class="empty">시세 기록을 아직 받지 못했어요.</div>'; return; }
      const { mc, bt, total, stats, m } = s;
      const { a, t } = rebalState(inv);
      const src = m.src || {};
      const pc = (x) => `${(x * 100).toFixed(1)}%`;
      const lossTxt = (x) => (x < 0.01 ? '1% 미만' : `${Math.round(x * 100)}%`);
      body.innerHTML = `<div class="seg" style="margin:4px 10px">${YEARS.map((y) => `<button data-y="${y}" class="${y === mc.years ? 'on' : ''}">${y}년</button>`).join('')}</div>
        <div class="card">${compareSvg(mc, total)}${legend(s.hasTarget)}${cmpGrid(mc, total)}
          <div class="li"><div class="l"><div class="s">${explain(s).map(esc).join('<br>')}</div></div></div>
          <div class="li"><div class="l"><div class="s">지금 ${eok(total)}에서 시작해서, 더 넣는 돈 없이 굴렸을 때예요. ${mc.years}년 뒤 원금보다 줄어 있을 가능성: 리밸런싱 ${lossTxt(mc.rebal.loss)}, 그대로 ${lossTxt(mc.hold.loss)}.</div></div></div></div>
        ${bt ? `<div class="card"><h3>지난 ${bt.years}년에 실제로 했다면 <span class="h3-note">${bt.from.replace('-', '.')}~${bt.to.replace('-', '.')}</span></h3>
          <div class="li"><div class="l">리밸런싱<div class="s">도중 최대 하락 ${(bt.rebal.mdd * 100).toFixed(0)}%</div></div><div class="r num">${eok(bt.rebal.mult * total)}<div class="s">연 ${pctY(bt.rebal.cagr)}</div></div></div>
          <div class="li"><div class="l">그대로 두기<div class="s">도중 최대 하락 ${(bt.hold.mdd * 100).toFixed(0)}%</div></div><div class="r num">${eok(bt.hold.mult * total)}<div class="s">연 ${pctY(bt.hold.cagr)}</div></div></div></div>` : ''}
        <div class="card"><h3>비교한 두 비중</h3>
          ${KINDS.map((k) => `<div class="li"><div class="l">${k.name}</div><div class="r num" style="font-size:12.5px">지금 ${pct0(a.kinds.find((x) => x.id === k.id).share)} → ${t ? `${Math.round(((Number(t[k.id]) || 0) / KINDS.reduce((x, kk) => x + (Number(t[kk.id]) || 0), 0)) * 100)}%` : '그대로'}</div></div>`).join('')}
          ${t ? '' : '<div class="li"><div class="l"><div class="s">목표 비중을 정하지 않아서, 지금 비중을 1년마다 다시 맞추는 경우와 비교했어요. 리밸런싱 제안에서 목표를 정하면 그 비중으로 비교해요.</div></div></div>'}</div>
        <div class="card"><h3>가정 <span class="h3-note">${m.from.replace('-', '.')}~${m.to.replace('-', '.')} 월별, 원화 기준</span></h3>
          ${KINDS.map((k) => `<div class="li"><div class="l">${k.name}<div class="s">${esc(src[k.id]?.name || '')}${['us', 'world'].includes(k.id) ? ' · 달러 값을 그달 환율로 바꿈' : ''}</div></div><div class="r num" style="font-size:12.5px">연 ${pctY(stats[k.id].cagr)}<div class="s">변동 ${pc(stats[k.id].vol)}</div></div></div>`).join('')}</div>
        <div class="form"><p class="note">어떻게 셈했나: 위 기간의 실제 월 수익률을 12달씩 묶어 무작위로 이어 붙여 ${mc.years}년짜리 길을 ${mc.paths.toLocaleString('ko-KR')}개 만들고, 같은 길에서 두 방법을 비교했어요. 리밸런싱은 지금 목표대로 맞춘 뒤 1년마다 다시 맞추고, 그대로 두기는 지금 비중에서 오르내린 대로 둬요. 수수료·세금·환전 비용과 앞으로 넣을 돈은 넣지 않았어요. 현금은 단기채권 ETF로 셈했어요.
        과거 수익률은 앞으로를 보장하지 않아요. 특히 이 기간에는 국내 주식이 최근 크게 올랐던 달들이 들어 있어서 국내 주식 숫자가 높게 나올 수 있어요. 리밸런싱은 수익을 더 내는 방법이라기보다, 한쪽으로 쏠려 크게 떨어질 위험을 줄이는 방법이에요. 그래서 오른 쪽을 그대로 두면 중간값이 더 높게 나오기도 해요. 시세 기록은 한 달에 한 번 새로 받아요.</p></div>`;
      body.querySelectorAll('[data-y]').forEach((b) => b.addEventListener('click', async () => { await store.saveSettings({ compareYears: Number(b.dataset.y) }); draw(); }));
    };
    draw();
  }, { full: true });
}

// ---- 퇴직연금 위험자산 한도 ----
function riskRows(inv) { return riskLimits(myAccounts(inv)).filter((l) => l.value > 0); }
function riskBars(rows) {
  return rows.map((l) => `<div class="li"><div class="l">${esc(l.name)} <span class="s">위험자산 ${Math.round(l.share * 100)}%</span>
    <div class="pbar risk ${l.share > RISK_LIMIT - 0.05 ? 'warn' : ''}"><i style="width:${Math.min(100, l.share * 100).toFixed(1)}%"></i><b style="left:${RISK_LIMIT * 100}%"></b></div>
    <div class="s" style="margin-top:3px">${l.room > 0 ? `주식형을 ${eok(l.room)} 더 담을 수 있어요` : '70%에 닿아서 주식형은 더 살 수 없어요. 채권혼합 ETF나 채권·현금형만 살 수 있어요'}</div></div><div class="r num">${eok(l.value)}</div></div>`).join('');
}
function riskCard(inv) {
  const rows = riskRows(inv);
  if (!rows.length) return '';
  return `<div class="card"><h3>퇴직연금 위험자산 한도 <span class="h3-note">DC·IRP는 주식형 70%까지</span></h3>${riskBars(rows)}</div>`;
}
function riskHtml(inv) {
  const rows = riskRows(inv);
  if (!rows.length) return '';
  return `<div class="card"><h3>퇴직연금 위험자산 한도 <span class="h3-note">주식형 70%까지</span></h3>${riskBars(rows)}
    <div class="li"><div class="l"><div class="s">채권, 현금성, 채권혼합(TRF·혼합50 같은) 상품은 안전자산이라 한도 밖이에요. 이름으로 나눈 것이라 증권사 화면의 "위험자산 비중"과 조금 다를 수 있어요.</div></div></div></div>`;
}

// ---- 보수 ----
function feeCard(inv) {
  const f = feeCheck(myAccounts(inv));
  if (!f.rows.length) return '';
  const top = f.rows.find((r) => r.twin);
  return `<div class="card asset-group" data-act="fees"><div class="grp-head"><span>1년 보수 예상 · 본인 <span class="h3-note">평균 ${f.rate.toFixed(3)}%</span></span><span class="num">${won(f.cost)}</span></div>
    <div class="li"><div class="l"><div class="s">${top ? `${esc(top.name)}는 보수가 ${top.fee}%예요. ${top.twin.active ? '같은 지수를 그대로 따르는 지수형' : '같은 지수의'} ${esc(top.twin.name)}(${top.twin.fee}%)로 바꾸면 1년에 ${won(top.twin.save)}원쯤 덜 내요.` : '가진 ETF 보수가 모두 같은 종류 중 낮은 편이에요.'}</div></div><div class="r">›</div></div></div>`;
}
function feeSheet() {
  sheet('보수 · 본인', (body) => {
    const inv = investSummary(state.invest);
    const f = feeCheck(myAccounts(inv));
    body.innerHTML = `<div class="sumstrip num"><div><div class="k">1년 보수 예상</div><div class="v">${won(f.cost)}</div></div><div><div class="k">평균 보수</div><div class="v">${f.rate.toFixed(3)}%</div></div><div><div class="k">바꾸면 아낄 돈</div><div class="v inc">${won(f.save)}</div></div></div>
      <div class="card">${f.rows.map((r) => `<div class="li"><div class="l">${esc(r.name)}<div class="s">${esc(r.acc)} · 보수 ${r.fee}% · 평가액 ${eok(r.worth)}</div>${r.twin ? `<div class="s">같은 지수 ${esc(r.twin.name)} ${r.twin.code} · ${r.twin.fee}%${r.twin.active ? ' (지금 것은 액티브라 똑같이 움직이지는 않아요)' : ''} → 1년 ${won(r.twin.save)}원 덜 내요</div>` : ''}</div><div class="r num">${won(r.cost)}</div></div>`).join('')}</div>
      <div class="form"><p class="note">지금 평가액에 연 총보수를 곱한 값이에요. 매매 수수료와 기타 비용(실부담비용)은 빠져서 실제로는 조금 더 들어요. 보수는 ${FEES_AS_OF.slice(0, 4)}년 ${Number(FEES_AS_OF.slice(5))}월에 확인한 값(금융투자협회 공시, 운용사 안내)이고, 목록에 없는 상품은 뺐어요. 갈아탈 때 일반 계좌에서는 판 이익에 세금이 붙을 수 있고, 연금계좌 안에서는 바로 붙지 않아요.</p></div>`;
  }, { full: true });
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
      body.insertAdjacentHTML('beforeend', '<div class="form"><button class="btn ghost" data-rb>리밸런싱 제안 보기</button></div>');
      body.querySelector('[data-rb]').onclick = () => rebalSheet();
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
    <div class="chips" style="padding:0 12px">${PRESETS.map((p) => `<button class="chip" data-preset="${p.id}">${p.name} <small>${p.note}</small></button>`).join('')}</div>
    <div class="form"><div class="fields">${inputs}<div class="field"><label>허용 범위 %p</label><input inputmode="decimal" data-t="band" value="${band}"></div></div>
    <button class="btn" data-tsave>목표 비중 저장</button>${t ? '<button class="btn ghost" data-tclear>목표 지우기</button>' : ''}
    <p class="note">성장형·균형형·안정형은 흔히 쓰는 예시 비중이라 누구에게 맞는다는 뜻은 아니에요. 금액은 지금 평가액 기준이에요. 퇴직연금(DC·IRP)은 주식형 같은 상품을 적립금의 70%까지만 담을 수 있어서(금융위원회 퇴직연금감독규정), 주식 비중을 늘릴 때는 연금저축이나 일반 계좌, 또는 채권혼합 ETF로 맞추는 게 편해요. 이 앱은 사고팔기나 주문을 하지 않아요.</p></div></div>`;
}
function wireRebalance(body, draw) {
  // A preset only fills the boxes; nothing is saved until 목표 비중 저장.
  body.querySelectorAll('[data-preset]').forEach((b) => b.addEventListener('click', () => {
    const p = PRESETS.find((x) => x.id === b.dataset.preset);
    for (const k of KINDS) body.querySelector(`[data-t="${k.id}"]`).value = p.t[k.id] || 0;
    toast(`${p.name} 예시를 넣었어요. 저장해야 바뀌어요`);
  }));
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
