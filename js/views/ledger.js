// 가계부 tab: daily list, calendar, months of the year, summary. Plus quick entry and text-message paste.
import * as store from '../store.js';
import { state, derived, assetName, catName, realOn, realOut, viewTx, shownTx } from '../store.js';
import { periodRange, shiftMonth, won, todayYmd, addDays, parseYmd, ymd, periodOf } from '../util.js';
import { inRange, totals, byDay, searchTx, categoryBreakdown, normKey as normKeyLocal } from '../calc.js';
import { parseQuick, parseSms, readMessages, learnSms, learnMerchants, nearSame, MOVE_WORD, hasForeign } from '../parse.js';
import { fxRates, refreshFx } from '../fx.js';
import { esc, icon, sheet, toast } from '../ui.js';
import { monthNav, periodNote, sumStrip, dayGroupHtml, rowHtml, realBar, dimRows, syncedNote } from './common.js';
import { openEntry, defaultAssetId, pickCategory, pickAsset } from './entry.js';
import { reportBanner, reportActions } from './report.js';

const VIEWS = [['daily', '일일'], ['calendar', '달력'], ['monthly', '월별'], ['summary', '요약']];

export function render(ui) {
  if (ui.search) return renderSearch(ui);
  const sd = state.settings.monthStartDay;
  const range = periodRange(ui.year, ui.month, sd);
  const all = inRange(shownTx(), range.start, range.end);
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
    ${reportBanner()}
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
  const all = searchTx(shownTx(), s.q, { type: s.type || undefined }, { cat: catName, asset: (id) => assetById.get(id)?.name || '' });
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
  ...reportActions,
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
    selfNames: state.settings.selfNames || [], partner: partnerAsset, fx: fxRates() };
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

// Notifications deleted from the 새로 온 알림 screen, so they don't come back even when the sheet is
// closed before the last one (the inbox marks them read only at the end). Kept on this phone only.
const DISMISSED = 'moneyDismissed';
function dismissedKeys() {
  try { return new Set(JSON.parse(localStorage.getItem(DISMISSED) || '[]')); } catch { return new Set(); }
}
function dismiss(d) {
  try {
    const list = [...dismissedKeys(), ...[d.sms, d.sms2].filter(Boolean).map(smsKey)];
    localStorage.setItem(DISMISSED, JSON.stringify([...new Set(list)].slice(-500)));
  } catch { /* storage full or off: the inbox still drops it at the end */ }
}

/** Reads messages and notifications into drafts. Ones already written (or the same amount within 10 minutes) start unticked. */
function buildDrafts(text) {
  const c = smsContext();
  const all = readMessages(text, c.now).map((m) => parseSms(m.text, { ...c, at: m.at })).filter(Boolean);
  const batch = new Set();
  const gone = dismissedKeys();
  const kept = [];
  const near = (d) => {
    const day = new Set([addDays(d.date, -1), d.date, addDays(d.date, 1)]);
    return nearSame(d, kept) || nearSame(d, state.tx.filter((e) => day.has(e.date)));
  };
  const drafts = all.map((d) => {
    const k = smsKey(d.sms);
    // The same notification can show up in two captures,
    // and the same payment can come as a text message and as an app notification.
    const same = c.seen.has(k) || batch.has(k) || gone.has(k);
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
    const parse = async (text, fromFileList = false, direct = false) => {
      if (hasForeign(text)) await refreshFx();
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
    // One draft at a time: save or skip, then the next one opens. The header shows 1/3.
    let steps = [];
    let pos = 0;
    let savedN = 0;
    let skippedDups = 0;
    const amtFmt = (n) => (n ? Math.abs(n).toLocaleString('ko-KR') : '');
    const WD = ['일', '월', '화', '수', '목', '금', '토'];
    const wdOf = (s) => { const x = new Date(s + 'T00:00:00'); return Number.isNaN(x.getTime()) ? '' : `(${WD[x.getDay()]})`; };
    const counter = () => {
      const btn = body.closest('.sheet')?.querySelector('.sheet-head [data-action]');
      if (!btn) return;
      btn.style.visibility = steps.length ? 'visible' : 'hidden';
      btn.classList.add('counter');
      btn.onclick = null;
      btn.textContent = steps.length ? `${Math.min(pos + 1, steps.length)}/${steps.length}` : '';
    };
    const drawList = () => {
      steps = drafts.filter((d) => d.keep || d.like);
      skippedDups = drafts.length - steps.length;
      pos = 0; savedN = 0;
      if (!steps.length) {
        counter();
        body.innerHTML = `<div class="form"><p class="note">이미 적은 문자예요. 새로 넣을 내역이 없어요.</p>
          ${start?.drafts ? '' : '<button class="btn ghost" data-back>다시 붙여넣기</button>'}</div>`;
        body.querySelector('[data-back]')?.addEventListener('click', drawInput);
        return;
      }
      drawStep();
    };
    const read = (d) => {
      body.querySelectorAll('[data-f]').forEach((x) => {
        const k = x.dataset.f;
        if (k === 'amount') { const n = Number(x.value.replace(/[^\d]/g, '')); d.amount = d.amount < 0 ? -n : n; }
        else if (k === 'date') { if (x.value) d.date = x.value; }
        else d[k] = x.value;
      });
    };
    const finish = () => {
      close();
      opts.onSaved?.();
      toast(savedN ? `${savedN}건 저장했어요` : '알림을 삭제했어요');
    };
    const next = () => {
      pos += 1;
      if (pos >= steps.length) return finish();
      drawStep();
      body.scrollTop = 0;
    };
    const drawStep = () => {
      counter();
      const d = steps[pos];
      const last = pos === steps.length - 1;
      const isTransfer = d.type === 'transfer';
      const pickBtn = (field, label, id, name) => `<div class="field"><label>${label}</label><button class="pick ${id ? '' : 'empty'}" data-pick="${field}">${esc(id ? name : (field === 'categoryId' ? '분류 고르기' : '자산 고르기'))}</button></div>`;
      const fx = d.foreign ? (d.foreign.rate ? `${d.foreign.cur} ${d.foreign.amt}를 1${d.foreign.cur === 'USD' ? '달러' : ' ' + d.foreign.cur}에 ${d.foreign.rate.toLocaleString('ko-KR')}원으로 바꿨어요. 카드사가 청구하는 원화와 조금 다를 수 있어요.` : `${d.foreign.cur} ${d.foreign.amt} 결제예요. 환율을 가져오지 못해서 원화 금액을 넣어 주세요.`) : '';
      const note0 = d.like ? '같은 금액이 10분 안에 이미 있어요. 문자와 알림으로 두 번 온 것 같으면 삭제를 누르세요.'
        : d.auto ? d.auto
        : pos === 0 ? `${start?.drafts ? '앱이 닫혀 있는 동안 온 알림이에요. ' : ''}알림 내용으로 종류와 자산을 골라 두었어요.${skippedDups ? ` 이미 적은 문자 ${skippedDups}건은 뺐어요.` : ''}` : '';
      const note = [note0, fx].filter(Boolean).join(' ');
      body.innerHTML = `<div class="form entry-form ${d.type}">
        ${note ? `<p class="note">${esc(note)}</p>` : ''}
        <div class="typeseg outline">${[['income', '수입'], ['expense', '지출'], ['transfer', '이체']].map(([k, l]) => `<button type="button" class="${k} ${d.type === k ? 'on' : ''}" data-dtype="${k}">${l}</button>`).join('')}</div>
        <div class="fields">
          <div class="field"><label>날짜</label><div class="datetime">
            <input type="date" value="${esc(d.date || '')}" data-f="date"><span class="wd" data-wd>${d.date ? wdOf(d.date) : ''}</span>
            <input type="time" value="${esc(d.time || '')}" data-f="time"></div></div>
          <div class="field"><label>금액</label><div class="amount-wrap"><input class="amount num" inputmode="numeric" placeholder="0" value="${amtFmt(d.amount)}" data-f="amount" autocomplete="off"><span class="unit">원</span></div></div>
          ${isTransfer ? '' : pickBtn('categoryId', '분류', d.categoryId, catName(d.categoryId))}
          ${pickBtn('assetId', isTransfer ? '출금' : '자산', d.assetId, assetName(d.assetId))}
          ${isTransfer ? pickBtn('toAssetId', '입금', d.toAssetId, assetName(d.toAssetId)) : ''}
          <div class="field"><label>내용</label><input value="${esc(d.content || '')}" data-f="content" placeholder="${isTransfer ? '내 통장끼리 이체' : (d.shop ? esc(d.shop) : '무엇을 샀나요')}" autocomplete="off"></div>
        </div>
        <div class="fields"><div class="field memo"><textarea data-f="memo" rows="1" placeholder="메모">${esc(d.memo || '')}</textarea></div></div>
        <button class="btn save ${d.type}" data-save>${last ? '저장' : '저장하고 다음'}</button>
        <button class="btn ghost" data-skip>삭제</button>
        ${d.sms ? `<p class="note">받은 알림: ${esc(d.sms.replace(/\s+/g, ' ').slice(0, 140))}</p>` : ''}
        ${start?.drafts || pos ? '' : '<button class="btn ghost" data-back>다시 붙여넣기</button>'}
      </div>`;
      body.querySelectorAll('[data-dtype]').forEach((b) => b.onclick = () => { read(d); setType(d, b.dataset.dtype); drawStep(); });
      const dateIn = body.querySelector('[data-f="date"]');
      dateIn.onchange = () => { body.querySelector('[data-wd]').textContent = dateIn.value ? wdOf(dateIn.value) : ''; };
      const amtIn = body.querySelector('[data-f="amount"]');
      amtIn.oninput = () => { const n = Number(amtIn.value.replace(/[^\d]/g, '')); amtIn.value = n ? n.toLocaleString('ko-KR') : ''; };
      body.querySelectorAll('[data-pick]').forEach((b) => b.onclick = () => {
        read(d);
        const field = b.dataset.pick;
        const choose = (id) => { d[field] = id; drawStep(); };
        const refresh = () => { if (body.isConnected && steps[pos] === d) drawStep(); };
        if (field === 'categoryId') pickCategory(d.type, d.categoryId, choose, refresh);
        else pickAsset(d[field], choose, refresh);
      });
      body.querySelector('[data-skip]').onclick = () => { dismiss(d); next(); };
      body.querySelector('[data-back]')?.addEventListener('click', () => { steps = []; counter(); drawInput(); });
      body.querySelector('[data-save]').onclick = async () => {
        read(d);
        if (!d.amount) return toast('금액을 넣어 주세요');
        if (!d.date) return toast('날짜를 넣어 주세요');
        if (d.type === 'transfer') {
          if (!d.assetId || !d.toAssetId) return toast('출금 자산과 입금 자산을 골라 주세요', 2500);
          if (d.assetId === d.toAssetId) return toast('출금 자산과 입금 자산이 같아요');
        } else if (!d.assetId) return toast('자산을 골라 주세요');
        const rest = clean(d);
        const old = d.replaceId ? state.tx.find((e) => e.id === d.replaceId) : null;
        if (old) {
          const { categoryId: _c, real: _r, ...base } = old;
          await store.saveTx({ ...base, type: 'transfer', assetId: rest.assetId, toAssetId: rest.toAssetId, content: rest.content || old.content, sms: rest.sms, sms2: rest.sms2 });
        } else await store.saveTx(rest);
        await learnSelfNames([d]);
        merchantCache = null;
        savedN += 1;
        const fixed = syncedNote();
        if (fixed) toast(fixed, 2500);
        else if (!last) toast('저장했어요', 1200);
        next();
      };
    };
    drawInput();
    if (start?.drafts) { drafts = start.drafts; drawList(); }
    else if (start === 'clipboard') fromClipboard(body.querySelector('[data-text]'));
    else if (start === 'file') fromFile();
    else if (typeof start === 'string' && start.trim()) { body.querySelector('[data-text]').value = start; parse(start); }
  }, { full: true });
}
