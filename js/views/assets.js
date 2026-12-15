// 자산 tab: totals, groups with balances, one asset's history, editing assets and groups.
import * as store from '../store.js';
import { state, derived, isCardGroup } from '../store.js';
import { won, parseAmount, todayYmd } from '../util.js';
import { assetTotals, effects, cardBill } from '../calc.js';
import { esc, sheet, toast, confirmBox } from '../ui.js';
import { rowHtml } from './common.js';
import { openEntry } from './entry.js';

export function render(ui) {
  const { balances, groupById } = derived();
  const t = assetTotals(state.assets, balances);
  const groups = [...state.groups].sort((a, b) => a.order - b.order);
  // Assets set to "숨기기" stay out of this list until "숨긴 자산 보기" is on. Totals still count them.
  const show = (a) => a.status === 'archived' ? ui.showArchived : a.status !== 'hidden' || ui.showHidden;
  let body = '';
  const sections = [...groups, { id: null, name: '그룹 없음' }];
  for (const g of sections) {
    const inGroup = state.assets.filter((a) => (a.groupId || null) === g.id);
    const items = inGroup.filter(show).sort((a, b) => a.order - b.order);
    if (!items.length) continue;
    const counted = inGroup.filter((a) => a.status !== 'archived' && a.includeInTotal !== false);
    if (isCardGroup(g)) { body += cardGroupHtml(g, items, counted, balances); continue; }
    const sum = counted.reduce((s, a) => s + (balances.get(a.id) || 0), 0);
    body += `<div class="card asset-group"><div class="grp-head"><span>${esc(g.name)}</span><span class="num ${sum < 0 ? 'exp' : ''}">${won(sum)}</span></div>
      ${items.map((a) => {
        const v = balances.get(a.id) || 0;
        const sub = subLine(a);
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
      const info = b ? `${md(b.dueDate)} 결제 · 정산 ${a.card.closeDay ? a.card.closeDay + '일' : '말일'}` : '결제일 없음';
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
      body.innerHTML = `<div class="form"><p class="note">체크한 자산은 자산 목록에서 숨겨요. 합계와 내역은 그대로예요.</p></div>` + sections.map((g) => {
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
          <option value="hidden" ${x.status === 'hidden' ? 'selected' : ''}>숨기기 (합계에는 포함)</option>
          <option value="archived" ${x.status === 'archived' ? 'selected' : ''}>삭제 (기록만 남김)</option></select></div>
        <div class="field"><label>합계 포함</label><input type="checkbox" data-f="includeInTotal" ${x.includeInTotal === false ? '' : 'checked'} style="width:auto;justify-self:start"></div>
      </div>
      <div data-cardbox ${cardOn(x.groupId) ? '' : 'hidden'}>
      <p class="note">정산일까지 쓴 금액이 그다음 결제일에 나가요. 예를 들어 결제일 14일, 정산일 말일이면 지난달 1일부터 말일까지 쓴 금액이 이번 달 14일에 나가요.</p>
      <div class="fields">
        <div class="field"><label>결제일</label><input inputmode="numeric" data-c="payDay" value="${esc(x.card.payDay ?? '')}" placeholder="예: 14"></div>
        <div class="field"><label>정산일</label><input inputmode="numeric" data-c="closeDay" value="${esc(x.card.closeDay ?? '')}" placeholder="비우면 말일"></div>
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
  asset: (t) => assetSheet(t.dataset.id),
  newAsset: () => editAsset(null),
  toggleArchived: (t, ui) => { ui.showArchived = !ui.showArchived; ui.rerender(); },
  toggleHidden: (t, ui) => { ui.showHidden = !ui.showHidden; ui.rerender(); },
  pickHidden: () => pickHidden(),
};
