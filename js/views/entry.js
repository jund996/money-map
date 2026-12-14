// Add / edit / delete one entry.
import * as store from '../store.js';
import { state, derived, sortedAssets, sortedCategories } from '../store.js';
import { parseAmount, todayYmd, pad2, addDays } from '../util.js';
import { normKey } from '../calc.js';
import { sheet, esc, toast, confirmBox } from '../ui.js';

const TYPES = [['income', '수입'], ['expense', '지출'], ['transfer', '이체']];
const TYPE_LABEL = { income: '수입', expense: '지출', transfer: '이체', adjust: '잔액 수정' };
const amountFmt = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 2 });
/** 7400 -> "7,400" for the amount box; parseAmount reads it back. */
const fmtAmount = (n) => amountFmt.format(Math.round(n * 100) / 100);
const WD = ['일', '월', '화', '수', '목', '금', '토'];
const weekdayOf = (s) => { const d = new Date(s + 'T00:00:00'); return Number.isNaN(d.getTime()) ? '' : WD[d.getDay()]; };

export function nowTime() {
  const d = new Date();
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

export function defaultAssetId() {
  const ok = (id) => { const a = derived().assetById.get(id); return a && a.status !== 'archived'; };
  if (ok(state.settings.lastAssetId)) return state.settings.lastAssetId;
  return sortedAssets()[0]?.id || null;
}

export function assetOptions(selected, { allowEmpty = false, emptyLabel = '선택' } = {}) {
  const { groupById, assetById } = derived();
  const list = sortedAssets();
  const cur = assetById.get(selected);
  if (cur && cur.status === 'archived') list.push(cur);
  let html = allowEmpty || !selected ? `<option value="">${esc(emptyLabel)}</option>` : '';
  let lastG = undefined;
  for (const a of list) {
    if (a.groupId !== lastG) {
      if (lastG !== undefined) html += '</optgroup>';
      html += `<optgroup label="${esc(groupById.get(a.groupId)?.name || '기타')}">`;
      lastG = a.groupId;
    }
    const tag = a.status === 'hidden' ? ' (숨김)' : a.status === 'archived' ? ' (삭제됨)' : '';
    html += `<option value="${esc(a.id)}" ${a.id === selected ? 'selected' : ''}>${esc(a.name + tag)}</option>`;
  }
  if (lastG !== undefined) html += '</optgroup>';
  return html;
}

function topCategories(type, n = 8) {
  const since = addDays(todayYmd(), -120);
  const c = new Map();
  for (const e of state.tx) if (e.type === type && e.date >= since && e.categoryId) c.set(e.categoryId, (c.get(e.categoryId) || 0) + 1);
  const { catById } = derived();
  return [...c.entries()].filter(([id]) => catById.has(id)).sort((a, b) => b[1] - a[1]).slice(0, n).map(([id]) => catById.get(id));
}

function learnedCategory(type, content) {
  if (!content) return null;
  return derived().learned.get(type + '|' + normKey(content)) || null;
}

/** Open the entry form. draft can be a saved entry (edit) or partial fields (new). */
export function openEntry(draft = {}) {
  const isNew = !draft.id;
  const e = {
    type: 'expense', date: todayYmd(), time: nowTime(), amount: '', content: '', memo: '',
    ...draft,
  };
  if (!e.assetId && e.type !== 'adjust') e.assetId = defaultAssetId();
  e.amountText = e.amount === '' || e.amount == null ? '' : fmtAmount(e.amount);
  let catTouched = !!e.categoryId;

  sheet(TYPE_LABEL[e.type] + (isNew ? '' : ' 수정'), (body, close) => {
    const draw = () => {
      const isTransfer = e.type === 'transfer';
      const isAdjust = e.type === 'adjust';
      const cats = isTransfer || isAdjust ? [] : sortedCategories(e.type);
      const top = isTransfer || isAdjust ? [] : topCategories(e.type);
      const head = body.closest('.sheet')?.querySelector('.sheet-head h2');
      if (head) head.textContent = TYPE_LABEL[e.type] + (isNew ? '' : ' 수정');
      body.innerHTML = `<div class="form entry-form ${e.type}">
        ${isAdjust ? '<p class="note">잔액 수정 내역이에요. 자산 잔액을 맞추려고 넣은 금액이라 수입·지출 합계에는 들어가지 않아요.</p>'
          : `<div class="typeseg outline">${TYPES.map(([k, l]) => `<button class="${k} ${e.type === k ? 'on' : ''}" data-type="${k}">${l}</button>`).join('')}</div>`}
        <div class="fields">
          <div class="field"><label>날짜</label><div class="datetime">
            <input type="date" value="${esc(e.date)}" data-f="date"><span class="wd" data-wd>${e.date ? `(${weekdayOf(e.date)})` : ''}</span>
            <input type="time" value="${esc(e.time || '')}" data-f="time"></div></div>
          <div class="field"><label>금액</label><div class="amount-wrap"><input class="amount num" inputmode="decimal" placeholder="0" value="${esc(e.amountText)}" data-f="amount" autocomplete="off"><span class="unit">원</span></div></div>
          ${cats.length ? `<div class="field"><label>분류</label><select data-f="categoryId"><option value="">미분류</option>${cats.map((c) => `<option value="${esc(c.id)}" ${c.id === e.categoryId ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></div>` : ''}
          <div class="field"><label>${isTransfer ? '출금' : '자산'}</label><select data-f="assetId">${assetOptions(e.assetId)}</select></div>
          ${isTransfer ? `<div class="field"><label>입금</label><select data-f="toAssetId">${assetOptions(e.toAssetId, { allowEmpty: true })}</select></div>` : ''}
          <div class="field"><label>내용</label><input value="${esc(e.content || '')}" data-f="content" placeholder="${isTransfer ? '예: 카드값' : '예: 점심'}" autocomplete="off"></div>
        </div>
        ${top.length ? `<div class="chips">${top.map((c) => `<button class="chip ${c.id === e.categoryId ? 'on' : ''}" data-cat="${esc(c.id)}">${esc(c.name)}</button>`).join('')}</div>` : ''}
        <div class="fields"><div class="field memo"><textarea data-f="memo" rows="1" placeholder="메모">${esc(e.memo || '')}</textarea></div></div>
        <button class="btn save ${e.type}" data-save>저장</button>
        ${e.sms ? `<p class="note">받은 문자: ${esc(e.sms.replace(/\s+/g, ' ').slice(0, 140))}</p>` : ''}
        ${isNew ? '' : '<button class="btn ghost" data-copy>복사해서 새로 쓰기</button>'}
        ${isTransfer || isAdjust ? '' : '<button class="btn ghost" data-fav>즐겨찾기에 추가</button>'}
        ${isNew ? '' : '<button class="btn danger" data-del>삭제</button>'}
      </div>`;
      bind();
    };

    const read = () => {
      body.querySelectorAll('[data-f]').forEach((i) => {
        const k = i.dataset.f;
        if (k === 'amount') e.amountText = i.value;
        else e[k] = i.value;
      });
    };

    const bind = () => {
      body.querySelectorAll('[data-type]').forEach((b) => b.onclick = () => {
        read();
        if (e.type !== b.dataset.type) {
          e.type = b.dataset.type; catTouched = false;
          e.categoryId = e.type === 'transfer' ? null : learnedCategory(e.type, e.content);
        }
        draw();
      });
      const amtIn = body.querySelector('[data-f="amount"]');
      amtIn.onblur = () => { const v = parseAmount(amtIn.value); if (Number.isFinite(v)) amtIn.value = fmtAmount(v); };
      const dateIn = body.querySelector('[data-f="date"]');
      dateIn.onchange = () => { body.querySelector('[data-wd]').textContent = dateIn.value ? `(${weekdayOf(dateIn.value)})` : ''; };
      body.querySelectorAll('[data-cat]').forEach((b) => b.onclick = () => { read(); e.categoryId = b.dataset.cat; catTouched = true; draw(); });
      const sel = body.querySelector('[data-f="categoryId"]');
      if (sel) sel.onchange = () => { catTouched = true; };
      const content = body.querySelector('[data-f="content"]');
      content.onchange = () => {
        read();
        if (!catTouched) { const c = learnedCategory(e.type, e.content); if (c) { e.categoryId = c; draw(); } }
      };
      body.querySelector('[data-save]').onclick = save;
      body.querySelector('[data-copy]')?.addEventListener('click', () => {
        read(); close();
        const { id, createdAt, updatedAt, legacyUid, ts, sms, ...rest } = e;
        openEntry({ ...rest, date: todayYmd(), time: nowTime() });
      });
      body.querySelector('[data-fav]')?.addEventListener('click', async () => {
        read();
        const amount = parseAmount(e.amountText);
        const fav = { id: crypto.randomUUID?.() || String(Date.now()), type: e.type, amount: Number.isFinite(amount) ? amount : null, assetId: e.assetId, categoryId: e.categoryId || null, content: e.content || '' };
        await store.saveSettings({ favorites: [...(state.settings.favorites || []), fav] });
        toast('즐겨찾기에 넣었어요');
      });
      body.querySelector('[data-del]')?.addEventListener('click', async () => {
        if (!(await confirmBox('이 내역을 지울까요?', '삭제', true))) return;
        await store.deleteTx(e.id);
        close(); toast('삭제했어요');
      });
      if (isNew && !e.amountText) setTimeout(() => body.querySelector('[data-f="amount"]')?.focus(), 250);
    };

    async function save() {
      read();
      const amount = parseAmount(e.amountText);
      if (!Number.isFinite(amount) || amount === 0) return toast('금액을 넣어 주세요');
      if (!e.assetId) return toast('자산을 골라 주세요');
      if (!e.date) return toast('날짜를 넣어 주세요');
      if (e.type === 'transfer') {
        if (!e.toAssetId) return toast('받는 자산을 골라 주세요');
        if (e.toAssetId === e.assetId) return toast('보내는 자산과 받는 자산이 같아요');
      }
      if (e.type !== 'expense' && e.type !== 'adjust' && amount < 0) return toast('금액은 0보다 커야 해요');
      const { amountText, ...rest } = e;
      const out = { ...rest, amount };
      if (e.type === 'transfer' || e.type === 'adjust') delete out.categoryId; else delete out.toAssetId;
      if (!out.categoryId) delete out.categoryId;
      const tsOld = draft.date === out.date && draft.time === out.time ? draft.ts : undefined;
      out.ts = tsOld || new Date(`${out.date}T${out.time || '12:00'}:00+09:00`).getTime();
      await store.saveTx(out);
      close();
      toast(isNew ? '저장했어요' : '고쳤어요');
    }

    draw();
  }, { full: true, back: '가계부' });
}
