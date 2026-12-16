// 가계부 tab: daily list, calendar, months of the year, summary. Plus quick entry and text-message paste.
import * as store from '../store.js';
import { state, derived, assetName, catName, realOn, realOut, viewTx, sortedCategories } from '../store.js';
import { periodRange, shiftMonth, won, todayYmd, addDays, parseYmd, ymd, periodOf } from '../util.js';
import { inRange, totals, byDay, searchTx, categoryBreakdown, normKey as normKeyLocal } from '../calc.js';
import { parseQuick, parseSms, readMessages, learnSms, learnMerchants, nearSame, MOVE_WORD } from '../parse.js';
import { esc, icon, sheet, toast } from '../ui.js';
import { monthNav, periodNote, sumStrip, dayGroupHtml, rowHtml, realBar, dimRows } from './common.js';
import { openEntry, defaultAssetId, assetOptions } from './entry.js';

const VIEWS = [['daily', '일일'], ['calendar', '달력'], ['monthly', '월별'], ['summary', '요약']];

export function render(ui) {
  if (ui.search) return renderSearch(ui);
  const sd = state.settings.monthStartDay;
  const range = periodRange(ui.year, ui.month, sd);
  const all = inRange(state.tx, range.start, range.end);
  // 실제 지출로 보기: rows that are left out stay in the list, tagged, but don't count in any total.
  const real = realOn('ledger');
  const outIds = real ? realOut() : null;
  const list = real ? all.filter((e) => !outIds.has(e.id)) : all;
  const t = totals(list);
  let body = '';
  dimRows(outIds);
  if (ui.ledgerView === 'daily') body = daily(all, outIds);
  else if (ui.ledgerView === 'calendar') body = calendar(ui, all, range, outIds);
  else if (ui.ledgerView === 'monthly') body = monthly(ui);
  else body = summary(ui, list, t, range);
  dimRows(null);

  const html = `<header class="topbar">
      <div class="topbar-row">
        <button class="icon-btn" data-act="openSearch" aria-label="검색">${icon.search}</button>
        ${monthNav(ui)}
        <button class="icon-btn" data-act="favorites" aria-label="즐겨찾기">${icon.star}</button>
      </div>
      ${periodNote(range)}
      <div class="seg">${VIEWS.map(([k, l]) => `<button class="${ui.ledgerView === k ? 'on' : ''}" data-act="view" data-v="${k}">${l}</button>`).join('')}</div>
    </header>
    ${ui.smsPrompt ? '<div class="banner"><span>카드 문자나 알림 캡처를 담아 두셨나요?</span><span class="banner-acts"><button data-act="smsClip">붙여넣기</button><button class="banner-x" data-act="smsDismiss" aria-label="안내 닫기">×</button></span></div>' : ''}
    ${backupBanner()}
    ${ui.ledgerView === 'monthly' ? '' : sumStrip(t)}
    ${ui.ledgerView === 'monthly' ? realBar('ledger', yearSpan(ui), `${ui.year}년`) : realBar('ledger', range, `${ui.month}월`)}
    ${body}
    <form class="quick" data-quick>
      <button type="button" class="qbtn" data-act="sms" aria-label="복사한 문자 붙여넣기">${icon.msg}</button>
      <input name="q" placeholder="예: 점심 9000" autocomplete="off" enterkeyhint="done">
      <button type="button" class="fab" data-act="add" aria-label="새 내역">+</button>
    </form>`;
  return { html, actions, after: (root) => bindQuick(root, ui) };
}

function backupBanner() {
  const s = state.settings;
  if (!state.tx.length) return '';
  const days = s.lastBackupAt ? (Date.now() - s.lastBackupAt) / 86400000 : Infinity;
  if (days < (s.backupEveryDays || 7)) return '';
  const msg = s.lastBackupAt ? `마지막 백업 후 ${Math.floor(days)}일이 지났어요.` : '아직 백업 파일을 만든 적이 없어요.';
  return `<div class="banner"><span>${msg}</span><button data-act="backupNow">지금 백업</button></div>`;
}

/** Days with their totals; entries in outIds stay listed but aren't counted. */
function dayGroups(list, outIds) {
  const groups = byDay(list);
  if (outIds) for (const g of groups) Object.assign(g, totals(g.items.filter((e) => !outIds.has(e.id))));
  return groups;
}

function yearSpan(ui) {
  const sd = state.settings.monthStartDay;
  return { start: periodRange(ui.year, 1, sd).start, end: periodRange(ui.year, 12, sd).end };
}

function daily(list, outIds) {
  if (!list.length) return '<div class="empty">이 달에는 내역이 없어요.<br>아래 칸에 "점심 9000"처럼 적어 보세요.</div>';
  return dayGroups(list, outIds).map(dayGroupHtml).join('');
}

function calendar(ui, list, range, outIds) {
  const days = new Map(dayGroups(list, outIds).map((g) => [g.date, g]));
  let start = range.start;
  while (parseYmd(start).getDay() !== 0) start = addDays(start, -1);
  let end = range.end;
  while (parseYmd(end).getDay() !== 6) end = addDays(end, 1);
  const today = todayYmd();
  if (!ui.calSel || ui.calSel < range.start || ui.calSel > range.end) ui.calSel = today >= range.start && today <= range.end ? today : range.start;
  let cells = '';
  for (let d = start; d <= end; d = addDays(d, 1)) {
    const g = days.get(d);
    const other = d < range.start || d > range.end;
    cells += `<div class="cal-cell ${other ? 'other' : ''} ${d === today ? 'today' : ''} ${d === ui.calSel ? 'sel' : ''}" data-act="calDay" data-d="${d}">
      <div class="dn">${Number(d.slice(8))}</div>
      ${g?.income ? `<div class="inc num">${won(g.income)}</div>` : ''}${g?.expense ? `<div class="exp num">${won(g.expense)}</div>` : ''}</div>`;
  }
  const sel = days.get(ui.calSel);
  return `<div class="cal"><div class="cal-grid">${['일', '월', '화', '수', '목', '금', '토'].map((w) => `<div class="h">${w}</div>`).join('')}${cells}</div></div>
    ${sel ? dayGroupHtml(sel) : `<div class="empty" style="padding:24px">${Number(ui.calSel.slice(5, 7))}월 ${Number(ui.calSel.slice(8))}일에는 내역이 없어요.</div>`}`;
}

function monthly(ui) {
  const sd = state.settings.monthStartDay;
  let rows = '', ti = 0, te = 0;
  for (let m = 12; m >= 1; m--) {
    const r = periodRange(ui.year, m, sd);
    const t = totals(inRange(viewTx('ledger'), r.start, r.end));
    ti += t.income; te += t.expense;
    if (!t.income && !t.expense) continue;
    rows += `<div class="li" data-act="goMonth" data-m="${m}"><div class="l"><b>${m}월</b></div>
      <div class="r num"><div><span class="inc">${won(t.income)}</span> · <span class="exp">${won(t.expense)}</span></div>
      <div class="sub" style="font-size:13px">${won(t.income - t.expense)}</div></div></div>`;
  }
  return `${sumStrip({ income: ti, expense: te })}<div class="card"><h3>${ui.year}년</h3>${rows || '<div class="empty">이 해에는 내역이 없어요.</div>'}</div>`;
}

function summary(ui, list, t, range) {
  const prev = shiftMonth(ui.year, ui.month, -1);
  const pr = periodRange(prev.year, prev.month, state.settings.monthStartDay);
  const pt = totals(inRange(viewTx('ledger'), pr.start, pr.end));
  const today = todayYmd();
  const lastDay = today >= range.start && today <= range.end ? today : range.end;
  const dayCount = Math.max(1, Math.round((parseYmd(lastDay) - parseYmd(range.start)) / 86400000) + 1);
  const diff = t.expense - pt.expense;

  const byAsset = new Map();
  for (const e of list) if (e.type === 'expense') byAsset.set(e.assetId, (byAsset.get(e.assetId) || 0) + e.amount);
  const assetRows = [...byAsset.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8)
    .map(([id, v]) => `<div class="li"><div class="l">${esc(assetName(id))}</div><div class="r num exp">${won(v)}</div></div>`).join('');
  const cb = categoryBreakdown(list, 'expense');
  const catRows = cb.rows.slice(0, 5).map((r) => `<div class="li"><div class="l">${esc(catName(r.categoryId))}<div class="s">${r.count}건</div></div><div class="r num">${won(r.amount)}<div class="sub" style="font-size:12px">${r.pct.toFixed(1)}%</div></div></div>`).join('');

  return `<div class="card"><div class="stat-grid num">
      <div><div class="k">하루 평균 지출</div><div class="v">${won(t.expense / dayCount)}</div></div>
      <div><div class="k">지난달 지출</div><div class="v">${won(pt.expense)}</div></div>
      <div><div class="k">지난달보다</div><div class="v ${diff > 0 ? 'exp' : 'inc'}">${diff > 0 ? '+' : ''}${won(diff)}</div></div>
      <div><div class="k">내역 수</div><div class="v">${list.length}건</div></div>
    </div></div>
    <div class="card"><h3>자산별 지출</h3>${assetRows || '<div class="li mut">지출이 없어요</div>'}</div>
    <div class="card"><h3>많이 쓴 분류</h3>${catRows || '<div class="li mut">지출이 없어요</div>'}</div>`;
}

function renderSearch(ui) {
  const s = ui.search;
  const { assetById } = derived();
  const all = searchTx(state.tx, s.q, { type: s.type || undefined }, { cat: catName, asset: (id) => assetById.get(id)?.name || '' });
  const t = totals(all);
  const shown = all.slice().sort((a, b) => (b.date + (b.time || '')).localeCompare(a.date + (a.time || ''))).slice(0, 300);
  const types = [['', '전체'], ['expense', '지출'], ['income', '수입'], ['transfer', '이체']];
  const html = `<header class="topbar"><div class="topbar-row"><h1>검색</h1><button class="btn-text" style="color:var(--accent);font-weight:600" data-act="closeSearch">닫기</button></div></header>
    <form class="searchbox" data-searchform><input name="q" value="${esc(s.q)}" placeholder="내용, 메모, 분류, 자산, 금액" autocomplete="off" enterkeyhint="search"></form>
    <div class="chips" style="padding:0 10px">${types.map(([k, l]) => `<button class="chip ${(s.type || '') === k ? 'on' : ''}" data-act="searchType" data-t="${k}">${l}</button>`).join('')}</div>
    ${s.q || s.type ? `${sumStrip(t)}<div class="sub" style="padding:0 20px;font-size:13px">${all.length}건${all.length > 300 ? ' 중 최근 300건' : ''}</div>${byDay(shown).map(dayGroupHtml).join('')}` : '<div class="empty">찾을 말을 적어 주세요.</div>'}`;
  return {
    html, actions,
    after: (root) => {
      const f = root.querySelector('[data-searchform]');
      const inp = f.querySelector('input');
      let tm;
      inp.oninput = () => { clearTimeout(tm); tm = setTimeout(() => { s.q = inp.value; ui.rerender(true); }, 250); };
      f.onsubmit = (ev) => { ev.preventDefault(); inp.blur(); s.q = inp.value; ui.rerender(); };
      if (ui.focusSearch) { ui.focusSearch = false; inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
    },
  };
}

function bindQuick(root, ui) {
  const f = root.querySelector('[data-quick]');
  if (!f) return;
  f.onsubmit = (ev) => {
    ev.preventDefault();
    const text = f.querySelector('input').value.trim();
    if (!text) return openEntry(newDraft(ui));
    const p = parseQuick(text);
    const draft = newDraft(ui);
    if (p) {
      draft.type = p.type; draft.amount = p.amount; draft.content = p.content;
      draft.categoryId = derived().learned.get(p.type + '|' + normKeyLocal(p.content)) || undefined;
    } else draft.content = text;
    f.querySelector('input').value = '';
    f.querySelector('input').blur();
    openEntry(draft);
  };
}


function newDraft(ui) {
  const today = todayYmd();
  const p = periodOf(today, state.settings.monthStartDay);
  let date = today;
  if (ui.ledgerView === 'calendar' && ui.calSel) date = ui.calSel;
  else if (p.year !== ui.year || p.month !== ui.month) date = periodRange(ui.year, ui.month, state.settings.monthStartDay).start;
  return { date };
}

const actions = {
  view: (t, ui) => { ui.ledgerView = t.dataset.v; ui.rerender(); },
  calDay: (t, ui) => { ui.calSel = t.dataset.d; ui.rerender(); },
  goMonth: (t, ui) => { ui.month = Number(t.dataset.m); ui.ledgerView = 'daily'; ui.rerender(); },
  add: (t, ui) => {
    const f = document.querySelector('[data-quick]');
    if (f && f.querySelector('input').value.trim()) return f.requestSubmit();
    openEntry(newDraft(ui));
  },
  openSearch: (t, ui) => { ui.search = { q: '', type: '' }; ui.focusSearch = true; ui.rerender(); },
  closeSearch: (t, ui) => { ui.search = null; ui.rerender(); },
  searchType: (t, ui) => { ui.search.type = t.dataset.t; ui.rerender(); },
  favorites: (t, ui) => openFavorites(ui),
  sms: (t, ui) => openSms(ui, 'clipboard'),
  smsDismiss: (t, ui) => { ui.smsPrompt = false; ui.rerender(); },
  smsClip: (t, ui) => { ui.smsPrompt = false; ui.rerender(); openSms(ui, 'clipboard'); },
  backupNow: (t, ui) => ui.backup(),
};

function openFavorites(ui) {
  sheet('즐겨찾기', (body, close) => {
    const draw = () => {
      const favs = state.settings.favorites || [];
      body.innerHTML = `<div class="card" style="margin:0 10px">${favs.length ? favs.map((f) => `<div class="li" data-use="${esc(f.id)}">
          <div class="l">${esc(f.content || catName(f.categoryId))}<div class="s">${esc(catName(f.categoryId))} · ${esc(assetName(f.assetId))}</div></div>
          <div class="r num ${f.type === 'income' ? 'inc' : 'exp'}">${f.amount != null ? won(f.amount) : ''}</div>
          <button class="mini-btn" data-rm="${esc(f.id)}">빼기</button></div>`).join('')
        : '<div class="empty">아직 없어요. 내역을 열고 "즐겨찾기에 추가"를 누르면 여기 생겨요.</div>'}</div>`;
      body.querySelectorAll('[data-use]').forEach((r) => r.onclick = (ev) => {
        if (ev.target.closest('[data-rm]')) return;
        const f = favs.find((x) => x.id === r.dataset.use);
        close();
        const { id, ...rest } = f;
        openEntry({ ...rest, amount: rest.amount ?? '', ...newDraft(ui) });
      });
      body.querySelectorAll('[data-rm]').forEach((b) => b.onclick = async () => {
        await store.saveSettings({ favorites: favs.filter((x) => x.id !== b.dataset.rm) });
        draw();
      });
    };
    draw();
  });
}

let merchantCache = null;
function smsContext() {
  // Learning from ~10k past messages takes a moment, so keep it until the data changes.
  const key = state.tx.length;
  if (!merchantCache || merchantCache.key !== key) {
    const seen = new Set();
    for (const e of state.tx) { if (e.sms) seen.add(smsKey(e.sms)); if (e.sms2) seen.add(smsKey(e.sms2)); }
    merchantCache = { key, smsMap: learnSms(state.tx), merchants: learnMerchants(state.tx), seen };
  }
  return { assets: state.assets, smsMap: merchantCache.smsMap, merchants: merchantCache.merchants, learned: derived().learned, now: new Date(), seen: merchantCache.seen,
    selfNames: state.settings.selfNames || [], partner: partnerAsset };
}

/** The account on the other side of a transfer, from the latest transfer that used this account. */
function partnerAsset(dir, assetId) {
  if (!assetId) return null;
  let best = null;
  for (const e of state.tx) {
    if (e.type !== 'transfer') continue;
    const hit = dir === 'in' ? e.toAssetId === assetId && e.assetId : e.assetId === assetId && e.toAssetId;
    if (hit && (!best || (e.ts || 0) > (best.ts || 0))) best = e;
  }
  if (!best) return null;
  return dir === 'in' ? best.assetId : best.toAssetId;
}

const minuteOf = (d) => {
  const [y, mo, da] = d.date.split('-').map(Number);
  const [h, mi] = String(d.time || '12:00').split(':').map(Number);
  return Date.UTC(y, mo - 1, da, h, mi) / 60000;
};
const within = (a, b, m = 10) => Math.abs(minuteOf(a) - minuteOf(b)) <= m;
// A bank movement, not a card payment: only these can be half of a transfer between own accounts.
const moveLike = (text) => MOVE_WORD.test(text || '') && !/승인|결제/.test(text || '');

/** Money out of one account and the same amount into another within minutes: one transfer. */
function pairTransfers(drafts) {
  const out = [];
  const used = new Set();
  for (const d of drafts) {
    if (used.has(d)) continue;
    // Both notifications already read as transfers (own name on each): fill in the other account from the second.
    if (d.type === 'transfer' && !d.dup && d.dir) {
      const o = drafts.find((x) => x !== d && !used.has(x) && x.type === 'transfer' && x.like && x.dir && x.dir !== d.dir
        && Math.abs(x.amount) === Math.abs(d.amount) && within(x, d));
      if (o) {
        used.add(o);
        out.push(d.dir === 'out' ? { ...d, toAssetId: o.toAssetId || d.toAssetId, sms2: o.sms } : { ...d, assetId: o.assetId || d.assetId, sms2: o.sms });
        continue;
      }
    }
    if (d.dup || d.type === 'transfer' || !moveLike(d.sms)) { out.push(d); continue; }
    const other = drafts.find((o) => o !== d && !used.has(o) && !o.dup && o.type !== 'transfer' && o.type !== d.type
      && Math.abs(o.amount) === Math.abs(d.amount) && moveLike(o.sms) && within(o, d));
    if (!other) { out.push(d); continue; }
    used.add(other);
    const [outD, inD] = d.type === 'expense' ? [d, other] : [other, d];
    out.push({ ...outD, type: 'transfer', categoryId: null, assetId: outD.assetId, toAssetId: inD.assetId,
      content: inD.content || outD.content, sms: outD.sms, sms2: inD.sms, keep: true, auto: '두 알림을 이체 한 건으로 합쳤어요' });
  }
  return out;
}

/** A new notification whose other half is already in the ledger: turn that entry into a transfer. */
function pairWithSaved(d) {
  if (d.dup || d.type === 'transfer' || !moveLike(d.sms)) return d;
  const day = new Set([addDays(d.date, -1), d.date, addDays(d.date, 1)]);
  const want = d.type === 'income' ? 'expense' : 'income';
  const old = state.tx.find((e) => e.type === want && e.sms && !e.sms2 && day.has(e.date)
    && Math.abs(e.amount) === Math.abs(d.amount) && moveLike(e.sms) && within(e, d));
  if (!old) return d;
  const [from, to] = d.type === 'income' ? [old.assetId, d.assetId] : [d.assetId, old.assetId];
  return { ...d, type: 'transfer', categoryId: null, assetId: from, toAssetId: to, date: old.date, time: old.time,
    content: d.type === 'income' ? d.content || old.content : old.content || d.content,
    sms: d.type === 'income' ? old.sms : d.sms, sms2: d.type === 'income' ? d.sms : old.sms,
    replaceId: old.id, keep: true, auto: '이미 적은 내역과 합쳐 이체로 바꿔요' };
}

/** A draft as an entry: drop the list's own marks and the fields that don't fit its kind. */
function clean(d) {
  const { keep, dup, like, dir, auto, replaceId, shop, ...rest } = d;
  if (!rest.memo) delete rest.memo;
  if (rest.type === 'transfer') delete rest.categoryId;
  else { delete rest.toAssetId; delete rest.sms2; }
  if (!rest.categoryId) delete rest.categoryId;
  if (!rest.toAssetId) delete rest.toAssetId;
  if (!rest.sms2) delete rest.sms2;
  return rest;
}

/** Names seen on transfers the user saved are their own names, for spotting the next one. */
async function learnSelfNames(saved) {
  const names = new Set(state.settings.selfNames || []);
  const before = names.size;
  for (const d of saved) {
    if (d.type !== 'transfer') continue;
    const n = String(d.content || '').replace(/\s/g, '');
    if (/^[가-힣]{2,4}$/.test(n)) names.add(n);
  }
  if (names.size !== before) await store.saveSettings({ selfNames: [...names] });
}

function smsKey(t) { return String(t).replace(/\[Web발신\]/g, '').replace(/\s+/g, ''); }

/** Reads messages and notifications into drafts. Ones already written (or the same amount within 10 minutes) start unticked. */
function buildDrafts(text) {
  const c = smsContext();
  const all = readMessages(text, c.now).map((m) => parseSms(m.text, { ...c, at: m.at })).filter(Boolean);
  const batch = new Set();
  const kept = [];
  const near = (d) => {
    const day = new Set([addDays(d.date, -1), d.date, addDays(d.date, 1)]);
    return nearSame(d, kept) || nearSame(d, state.tx.filter((e) => day.has(e.date)));
  };
  const drafts = all.map((d) => {
    const k = smsKey(d.sms);
    // The same notification can show up in two captures,
    // and the same payment can come as a text message and as an app notification.
    const same = c.seen.has(k) || batch.has(k);
    const like = !same && near(d);
    const dup = same || !!like;
    batch.add(k);
    if (!dup) kept.push(d);
    return { ...d, assetId: d.type === 'transfer' ? d.assetId : d.assetId || defaultAssetId(), keep: !dup, dup, like: !!like };
  });
  return pairTransfers(drafts).map(pairWithSaved);
}

/**
 * Notifications the Shortcut sent while the app was closed. Opens the draft list only when
 * something new is in them; otherwise calls onNone so they can be marked as read.
 */
export function autoImport(ui, text, opts = {}) {
  const drafts = buildDrafts(text);
  if (!drafts.some((d) => d.keep)) { opts.onNone?.(); return false; }
  openSms(ui, { drafts }, opts);
  return true;
}

/**
 * Text-message entry. start: 'clipboard' reads the clipboard at once (needs the tap that opened it),
 * 'file' opens the file picker, a string is parsed straight away.
 */
export function openSms(ui, start = null, opts = {}) {
  sheet(start?.drafts ? '새로 온 알림' : '문자로 입력', (body, close) => {
    let drafts = null;
    const drawInput = () => {
      body.innerHTML = `<div class="form">
        <button class="btn" data-paste>복사한 문자 붙여넣기</button>
        <button class="btn ghost" data-file>모아둔 문자 파일 불러오기</button>
        <p class="note">카드·은행 문자를 길게 눌러 복사한 뒤 위 버튼을 누르세요. 다음부터는 아래 문자 버튼만 눌러도 바로 읽어요. 아래 칸에 직접 붙여 넣어도 돼요. 여러 개를 한꺼번에 넣어도 돼요.</p>
        <div class="fields"><div class="field" style="grid-template-columns:1fr"><textarea data-text rows="7" placeholder="[Web발신]&#10;○○카드 승인&#10;12,000원 일시불&#10;12/14 12:30 가게이름"></textarea></div></div>
        <button class="btn ghost" data-parse>칸에 넣은 문자 읽기</button></div>`;
      const ta = body.querySelector('[data-text]');
      body.querySelector('[data-parse]').onclick = () => parse(ta.value);
      body.querySelector('[data-paste]').onclick = () => fromClipboard(ta);
      body.querySelector('[data-file]').onclick = fromFile;
    };
    const fromClipboard = async (ta) => {
      try {
        const t = await navigator.clipboard.readText();
        if (ta) ta.value = t;
        parse(t, false, true);
      } catch { toast('붙여넣기를 하지 못했어요. 아래 칸을 길게 눌러 붙여 넣어 주세요', 3000); }
    };
    const fromFile = () => {
      const i = document.createElement('input');
      i.type = 'file';
      i.onchange = async () => { const f = i.files[0]; if (f) parse(await f.text(), true); };
      i.click();
    };
    // direct: one new message goes straight to the entry form as a draft.
    const parse = (text, fromFileList = false, direct = false) => {
      drafts = buildDrafts(text);
      if (!drafts.length) return toast('결제·이체 내용을 찾지 못했어요. 문자를 그대로 복사했는지, 캡처에 알림이 보였는지 봐 주세요', 3000);
      if (fromFileList) drafts.reverse();
      if (direct && drafts.length === 1 && !drafts[0].dup) {
        close();
        openEntry(clean(drafts[0]));
        return;
      }
      drawList();
    };
    const catOptions = (type, selected) => {
      const list = sortedCategories(type).filter((c) => !c.hidden || c.id === selected);
      return `<option value="">미분류</option>` + list.map((c) => `<option value="${c.id}" ${c.id === selected ? 'selected' : ''}>${esc(c.name)}</option>`).join('');
    };
    // Changing the kind keeps the account the notification was about on the right side.
    const setType = (d, type) => {
      if (d.type === type) return;
      const own = d.dir === 'in' ? (d.type === 'transfer' ? d.toAssetId : d.assetId) : d.assetId;
      if (type === 'transfer') {
        if (d.dir === 'in') { d.toAssetId = own; d.assetId = partnerAsset('in', own); }
        else { d.assetId = own; d.toAssetId = partnerAsset('out', own); }
        d.categoryId = null;
      } else {
        d.assetId = own || d.assetId || defaultAssetId();
        d.toAssetId = undefined;
        d.categoryId = derived().learned.get(type + '|' + normKeyLocal(d.content || '')) || null;
      }
      d.type = type;
    };
    const drawList = () => {
      const dups = drafts.filter((d) => d.dup && !d.like).length;
      const likes = drafts.filter((d) => d.like).length;
      body.innerHTML = `<div class="form"><p class="note">${start?.drafts ? '앱이 닫혀 있는 동안 온 알림이에요. ' : ''}종류와 자산을 알림 내용으로 골라 두었어요. 맞는지 보고 저장하세요.${dups ? ` 이미 적은 문자 ${dups}건은 빼 두었어요.` : ''}${likes ? ` 같은 금액이 10분 안에 이미 있는 ${likes}건도 빼 두었어요. 문자와 알림으로 두 번 온 것 같아요. 따로 쓴 거라면 체크해 주세요.` : ''}</p>
        ${drafts.map((d, i) => `<div class="card draft-card" style="margin:0 0 8px">
          <div class="li"><label style="display:flex;gap:10px;align-items:center;flex:1"><input type="checkbox" data-keep="${i}" ${d.keep ? 'checked' : ''}>
            <div class="l"><b>${esc(d.shop || d.content || (d.type === 'transfer' ? '내 통장끼리 이체' : '알림'))}</b><div class="s">${d.like ? '같은 금액이 이미 있어요' : d.dup ? '이미 적은 문자' : d.auto ? esc(d.auto) : d.keep ? '저장할게요' : '저장하지 않아요'}</div></div></label>
            <div class="r num ${d.type === 'income' ? 'inc' : d.type === 'expense' ? 'exp' : ''}">${won(d.amount)}</div></div>
          <div class="typeseg outline" style="margin:0 12px 6px">${[['income', '수입'], ['expense', '지출'], ['transfer', '이체']].map(([k, l]) => `<button type="button" class="${k} ${d.type === k ? 'on' : ''}" data-dtype="${i}" data-v="${k}">${l}</button>`).join('')}</div>
          ${d.type === 'transfer'
            ? `<div class="field" style="border-top:1px solid var(--line)"><label>보낸 자산</label><select data-from="${i}">${assetOptions(d.assetId, { allowEmpty: true, emptyLabel: '고르세요' })}</select></div>
               <div class="field" style="border-top:1px solid var(--line)"><label>받은 자산</label><select data-to="${i}">${assetOptions(d.toAssetId, { allowEmpty: true, emptyLabel: '고르세요' })}</select></div>`
            : `<div class="field" style="border-top:1px solid var(--line)"><label>자산</label><select data-asset="${i}">${assetOptions(d.assetId)}</select></div>
               <div class="field" style="border-top:1px solid var(--line)"><label>분류</label><select data-cat="${i}">${catOptions(d.type, d.categoryId)}</select></div>`}
          <div class="field" style="border-top:1px solid var(--line)"><label>내용</label><input data-content="${i}" value="${esc(d.content || '')}" placeholder="${d.type === 'transfer' ? '내 통장끼리 이체' : '무엇을 샀나요'}"></div>
          <div class="field" style="border-top:1px solid var(--line)"><label>금액</label><input data-amt="${i}" inputmode="numeric" value="${won(Math.abs(d.amount))}"></div>
          <div class="field" style="border-top:1px solid var(--line)"><label>날짜</label><div style="display:flex;gap:6px"><input type="date" data-date="${i}" value="${d.date}" style="flex:1.4"><input type="time" data-time="${i}" value="${d.time || ''}" style="flex:1"></div></div>
          <div class="field" style="border-top:1px solid var(--line)"><label>메모</label><input data-memo="${i}" value="${esc(d.memo || '')}" placeholder="적고 싶은 말"></div>
        </div>`).join('')}
        <button class="btn" data-saveall>${drafts.filter((d) => d.keep).length}건 저장</button>
        <button class="btn ghost" data-back>다시 붙여넣기</button></div>`;
      body.querySelectorAll('[data-keep]').forEach((c) => c.onchange = () => { drafts[c.dataset.keep].keep = c.checked; drawList(); });
      body.querySelectorAll('[data-dtype]').forEach((b) => b.onclick = () => { setType(drafts[b.dataset.dtype], b.dataset.v); drawList(); });
      body.querySelectorAll('[data-asset]').forEach((x) => x.onchange = () => { drafts[x.dataset.asset].assetId = x.value; });
      body.querySelectorAll('[data-from]').forEach((x) => x.onchange = () => { drafts[x.dataset.from].assetId = x.value || null; });
      body.querySelectorAll('[data-to]').forEach((x) => x.onchange = () => { drafts[x.dataset.to].toAssetId = x.value || null; });
      body.querySelectorAll('[data-cat]').forEach((x) => x.onchange = () => { drafts[x.dataset.cat].categoryId = x.value || null; });
      body.querySelectorAll('[data-content]').forEach((x) => x.oninput = () => { drafts[x.dataset.content].content = x.value; });
      body.querySelectorAll('[data-memo]').forEach((x) => x.oninput = () => { drafts[x.dataset.memo].memo = x.value; });
      body.querySelectorAll('[data-date]').forEach((x) => x.onchange = () => { if (x.value) drafts[x.dataset.date].date = x.value; });
      body.querySelectorAll('[data-time]').forEach((x) => x.onchange = () => { drafts[x.dataset.time].time = x.value; });
      body.querySelectorAll('[data-amt]').forEach((x) => {
        x.oninput = () => {
          const n = Number(x.value.replace(/[^\d]/g, ''));
          const d = drafts[x.dataset.amt];
          d.amount = d.amount < 0 ? -n : n;
          x.value = n ? won(n) : '';
          body.querySelectorAll('.draft-card .r.num')[x.dataset.amt].textContent = won(d.amount);
        };
      });
      body.querySelector('[data-back]').onclick = drawInput;
      body.querySelector('[data-saveall]').onclick = async () => {
        const keep = drafts.filter((d) => d.keep);
        if (keep.some((d) => !d.amount)) return toast('금액을 넣어 주세요');
        const bad = keep.find((d) => d.type === 'transfer' && (!d.assetId || !d.toAssetId || d.assetId === d.toAssetId));
        if (bad) return toast(bad.assetId && bad.assetId === bad.toAssetId ? '보낸 자산과 받은 자산이 같아요' : '이체의 보낸 자산과 받은 자산을 골라 주세요', 2500);
        for (const d of keep) {
          const rest = clean(d);
          if (d.replaceId) {
            const old = state.tx.find((e) => e.id === d.replaceId);
            if (old) {
              const { categoryId: _c, real: _r, ...base } = old;
              await store.saveTx({ ...base, type: 'transfer', assetId: rest.assetId, toAssetId: rest.toAssetId, content: rest.content || old.content, sms: rest.sms, sms2: rest.sms2 });
              continue;
            }
          }
          await store.saveTx(rest);
        }
        await learnSelfNames(keep);
        merchantCache = null;
        close();
        opts.onSaved?.();
        toast(`${keep.length}건 저장했어요`);
      };
    };
    drawInput();
    if (start?.drafts) { drafts = start.drafts; drawList(); }
    else if (start === 'clipboard') fromClipboard(body.querySelector('[data-text]'));
    else if (start === 'file') fromFile();
    else if (typeof start === 'string' && start.trim()) { body.querySelector('[data-text]').value = start; parse(start); }
  }, { full: true });
}
