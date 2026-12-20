// Add / edit / delete one entry.
import * as store from '../store.js';
import { state, derived, sortedAssets, sortedCategories, catName, assetName, realOut } from '../store.js';
import { WHY_LABEL } from '../real.js';
import { parseAmount, todayYmd, pad2, addDays } from '../util.js';
import { normKey } from '../calc.js';
import { sheet, esc, toast, confirmBox } from '../ui.js';
import { categories as manageCategories, assetsManage } from './more.js';
import { syncedNote } from './common.js';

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
  return sortedAssets().find((a) => a.status !== 'hidden')?.id || null;
}

export function assetOptions(selected, { allowEmpty = false, emptyLabel = '선택' } = {}) {
  const { groupById, assetById } = derived();
  // Hidden assets stay out of the list unless the entry already uses one.
  const list = sortedAssets().filter((a) => a.status !== 'hidden' || a.id === selected);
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

function learnedCategory(type, content) {
  if (!content) return null;
  return derived().learned.get(type + '|' + normKey(content)) || null;
}

/** Grid of choices: title, 3 per row, a 편집 button in the header, optional + cell. */
function gridPicker(title, { sections, selected, onPick, onEdit, onAdd, onClose }) {
  sheet(title, (body, close) => {
    const draw = () => {
      body.innerHTML = sections().map((sec) => `${sec.title ? `<div class="grid-title">${esc(sec.title)}</div>` : ''}
        <div class="pick-grid">${sec.items.map((it) => `<button class="${it.id === selected ? 'on' : ''}" data-id="${esc(it.id)}">${esc(it.name)}</button>`).join('')}
        ${sec.add ? '<button class="add" data-add>+ 추가</button>' : ''}${'<span class="fill"></span>'.repeat((3 - ((sec.items.length + (sec.add ? 1 : 0)) % 3)) % 3)}</div>`).join('') || '<div class="empty">아직 없어요.</div>';
      body.querySelectorAll('[data-id]').forEach((b) => b.onclick = () => { close(); onPick(b.dataset.id); });
      body.querySelector('[data-add]')?.addEventListener('click', async () => { if (await onAdd()) draw(); });
    };
    draw();
    body._redraw = draw;
  }, { onClose, action: { label: '편집', onClick: () => onEdit(() => document.querySelectorAll('.sheet-body').forEach((b) => b._redraw?.())) } });
}

export function pickCategory(type, selected, onPick, onClose) {
  gridPicker('분류', {
    selected, onPick, onClose,
    // Hidden categories stay out of the grid unless the entry already uses one.
    sections: () => [{ items: sortedCategories(type).filter((c) => !c.hidden || c.id === selected), add: true }],
    onAdd: async () => {
      const name = prompt('새 분류 이름');
      if (!name || !name.trim()) return false;
      const c = await store.saveItem('categories', { type, name: name.trim(), order: sortedCategories(type).length + 1 });
      toast(`"${name.trim()}" 분류를 만들었어요`);
      return !!c;
    },
    onEdit: (refresh) => manageCategories(type, refresh),
  });
}

export function pickAsset(selected, onPick, onClose) {
  const { groupById } = derived();
  gridPicker('자산', {
    selected, onPick, onClose,
    sections: () => {
      const out = [];
      for (const a of sortedAssets().filter((x) => x.status !== 'hidden' || x.id === selected)) {
        const g = groupById.get(a.groupId)?.name || '기타';
        if (!out.length || out[out.length - 1].title !== g) out.push({ title: g, items: [] });
        out[out.length - 1].items.push(a);
      }
      return out;
    },
    onEdit: (refresh) => assetsManage(refresh),
  });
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
          ${isTransfer || isAdjust ? '' : `<div class="field"><label>분류</label><button class="pick ${e.categoryId ? '' : 'empty'}" data-pick="categoryId">${esc(e.categoryId ? catName(e.categoryId) : '분류 고르기')}</button></div>`}
          <div class="field"><label>${isTransfer ? '출금' : '자산'}</label><button class="pick ${e.assetId ? '' : 'empty'}" data-pick="assetId">${esc(e.assetId ? assetName(e.assetId) : '자산 고르기')}</button></div>
          ${isTransfer ? `<div class="field"><label>입금</label><button class="pick ${e.toAssetId ? '' : 'empty'}" data-pick="toAssetId">${esc(e.toAssetId ? assetName(e.toAssetId) : '자산 고르기')}</button></div>` : ''}
          <div class="field"><label>내용</label><input value="${esc(e.content || '')}" data-f="content" placeholder="${isTransfer ? '예: 카드값' : '예: 점심'}" autocomplete="off"></div>
        </div>
        <div class="fields"><div class="field memo"><textarea data-f="memo" rows="1" placeholder="메모">${esc(e.memo || '')}</textarea></div></div>
        ${isTransfer || isAdjust ? '' : realField()}
        <button class="btn save ${e.type}" data-save>저장</button>
        ${e.sms ? `<p class="note">받은 문자: ${esc(e.sms.replace(/\s+/g, ' ').slice(0, 140))}</p>` : ''}
        ${isNew ? '' : '<button class="btn ghost" data-copy>복사해서 새로 쓰기</button>'}
        ${isTransfer || isAdjust ? '' : '<button class="btn ghost" data-fav>즐겨찾기에 추가</button>'}
        ${isNew ? '' : '<button class="btn danger" data-del>삭제</button>'}
      </div>`;
      bind();
    };

    // 실제 지출로 보기에서 이 내역을 어떻게 셀지: 자동 / 빼기 / 포함.
    const realField = () => {
      const auto = !isNew && !e.real ? realOut().get(e.id) : null;
      const note = e.real === 'out' ? '실제 지출로 볼 때 이 내역을 합계에서 빼요. 돌려받은 돈이나 한 번뿐인 지출에 쓰세요.'
        : e.real === 'keep' ? '실제 지출로 볼 때도 이 내역은 항상 합계에 넣어요.'
        : auto ? `지금은 자동으로 빠져요: ${WHY_LABEL[auto.why]}.` : '돌려받은 돈과 큰 일회성 지출이면 자동으로 빠져요.';
      return `<div class="fields"><div class="field real-field"><label>실제 지출</label>
        <div class="seg mini">${[['', '자동'], ['out', '빼기'], ['keep', '포함']].map(([k, l]) => `<button type="button" class="${(e.real || '') === k ? 'on' : ''}" data-real="${k}">${l}</button>`).join('')}</div></div>
        <p class="note real-note">${note}</p></div>`;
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
      body.querySelectorAll('[data-real]').forEach((b) => b.onclick = () => { read(); e.real = b.dataset.real || undefined; draw(); });
      const amtIn = body.querySelector('[data-f="amount"]');
      amtIn.onblur = () => { const v = parseAmount(amtIn.value); if (Number.isFinite(v)) amtIn.value = fmtAmount(v); };
      const dateIn = body.querySelector('[data-f="date"]');
      dateIn.onchange = () => { body.querySelector('[data-wd]').textContent = dateIn.value ? `(${weekdayOf(dateIn.value)})` : ''; };
      body.querySelectorAll('[data-pick]').forEach((b) => b.onclick = () => {
        read();
        const field = b.dataset.pick;
        const choose = (id) => {
          e[field] = id;
          if (field === 'categoryId') catTouched = true;
          draw();
        };
        // Redraw on close too, so a name changed under 편집 shows on the form.
        const refresh = () => { if (body.isConnected) draw(); };
        if (field === 'categoryId') pickCategory(e.type, e.categoryId, choose, refresh);
        else pickAsset(e[field], choose, refresh);
      });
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
      if (!out.real || e.type === 'transfer' || e.type === 'adjust') delete out.real;
      const tsOld = draft.date === out.date && draft.time === out.time ? draft.ts : undefined;
      out.ts = tsOld || new Date(`${out.date}T${out.time || '12:00'}:00+09:00`).getTime();
      await store.saveTx(out);
      close();
      toast(syncedNote() || (isNew ? '저장했어요' : '고쳤어요'), 2500);
    }

    draw();
  }, { full: true, back: '가계부' });
}
