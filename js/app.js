// App shell: tabs, shared view state, rendering and actions.
import { hasForeign } from './parse.js';
import { refreshFx } from './fx.js';
import * as store from './store.js';
import { state } from './store.js';
import { requestPersist } from './db.js';
import { icon, sheet, el, toast } from './ui.js';
import { periodOf, todayYmd, shiftMonth } from './util.js';
import { openEntry } from './views/entry.js';
import { pickMonthHtml } from './views/common.js';
import { toggleReal, realList } from './views/real.js';
import * as ledger from './views/ledger.js';
import { inboxConf, fetchInbox, closeIssues } from './inbox.js';
import { investCached, fetchInvest } from './invest.js';
import { planInvestCash } from './investcash.js';
import { planLoans } from './loans.js';
import * as stats from './views/stats.js';
import * as budget from './views/budget.js';
import * as assets from './views/assets.js';
import * as more from './views/more.js';
import * as investView from './views/invest.js';

const TABS = [
  ['ledger', '가계부', icon.book, ledger],
  ['stats', '통계', icon.chart, stats],
  ['budget', '예산', icon.target, budget],
  ['assets', '자산', icon.wallet, assets],
  ['invest', '투자', icon.invest, investView],
  ['more', '더보기', icon.more, more],
];

const ui = {
  tab: 'ledger', ledgerView: 'daily', statsView: 'stats', statsType: 'expense',
  year: 0, month: 0, search: null, showArchived: false, calSel: null,
  rerender: (keepFocus) => render(keepFocus),
  backup: () => more.backupNow(),
};

const common = {
  prevMonth: () => { Object.assign(ui, shiftMonth(ui.year, ui.month, -1)); render(); },
  nextMonth: () => { Object.assign(ui, shiftMonth(ui.year, ui.month, 1)); render(); },
  pickMonth: () => {
    sheet('달 고르기', (body, close) => {
      let y = ui.year;
      const draw = () => {
        body.innerHTML = pickMonthHtml({ year: y, month: y === ui.year ? ui.month : 0 });
        body.querySelectorAll('[data-y]').forEach((b) => b.onclick = () => { y = Number(b.dataset.y); draw(); });
        body.querySelectorAll('[data-m]').forEach((b) => b.onclick = () => { ui.year = y; ui.month = Number(b.dataset.m); close(); render(); });
        body.querySelector('[data-today]').onclick = () => { setToday(); close(); render(); };
      };
      draw();
    });
  },
  realView: (t) => toggleReal(t.dataset.screen),
  realList: (t) => realList(t.dataset.s, t.dataset.e),
  edit: (t) => { const e = state.tx.find((x) => x.id === t.dataset.id); if (e) openEntry(e); },
};

function setToday() { Object.assign(ui, periodOf(todayYmd(), state.settings.monthStartDay)); }

let root, view, tabbar;

function render(keepFocus = false) {
  if (!state.loaded) return;
  const mod = TABS.find((t) => t[0] === ui.tab)[3];
  const active = document.activeElement;
  const focusName = keepFocus && active && view.contains(active) ? active.name : null;
  const caret = focusName ? active.selectionStart : null;
  const out = mod.render(ui);
  view.innerHTML = out.html;
  view.onclick = (ev) => {
    const t = ev.target.closest('[data-act]');
    if (!t || !view.contains(t)) return;
    const fn = out.actions?.[t.dataset.act] || common[t.dataset.act];
    if (fn) { ev.preventDefault(); fn(t, ui); }
  };
  out.after?.(view);
  if (focusName) {
    const i = view.querySelector(`[name="${focusName}"]`);
    if (i) { i.focus(); try { i.setSelectionRange(caret, caret); } catch {} }
  }
  tabbar.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.tab === ui.tab));
}

/** A link like …/#sms=<message> (from a shortcut or a bookmark) opens the text-message entry with that text. */
function openFromLink() {
  const h = new URLSearchParams(location.hash.slice(1));
  const q = new URLSearchParams(location.search);
  const text = h.get('sms') || q.get('sms');
  if (!text) return;
  history.replaceState(null, '', location.pathname);
  ui.tab = 'ledger'; render();
  ledger.openSms(ui, text);
}

async function start() {
  root = document.getElementById('app');
  root.innerHTML = '';
  view = el('<main id="view"></main>');
  tabbar = el(`<nav class="tabbar">${TABS.map(([k, l, ic]) => `<button data-tab="${k}">${ic}<span>${l}</span></button>`).join('')}</nav>`);
  root.append(view, tabbar);
  tabbar.onclick = (ev) => {
    const b = ev.target.closest('[data-tab]');
    if (!b) return;
    if (ui.tab === b.dataset.tab) { window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
    ui.tab = b.dataset.tab; ui.search = null;
    render(); window.scrollTo(0, 0);
  };
  store.onChange(() => render());
  store.onChange(scheduleLoans);
  try {
    await store.load();
  } catch (e) {
    view.innerHTML = `<div class="empty">저장 공간을 열지 못했어요.<br>${String(e.message || e)}<br><br>사생활 보호 모드라면 일반 모드에서 열어 주세요.</div>`;
    return;
  }
  setToday();
  state.invest = investCached();
  ui.smsPrompt = !!state.settings.smsShortcut && !inboxConf();
  render();
  openFromLink();
  window.addEventListener('hashchange', openFromLink);
  requestPersist().catch(() => {});
  checkInbox();
  checkInvest();
  // When the app comes back after midnight or after days away, catch up repeat items and today's month.
  document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState !== 'visible') return;
    if (state.settings.smsShortcut && !inboxConf() && !ui.smsPrompt) { ui.smsPrompt = true; if (ui.tab === 'ledger') render(); }
    checkInbox();
    checkInvest();
    const n = await store.runRecurring();
    if (n) store.touch();
  });
}

// Notifications the Shortcut left in the private inbox while the app was closed.
let inboxBusy = false;
let inboxWarned = false;
async function checkInbox() {
  const conf = inboxConf();
  if (!conf || inboxBusy || !navigator.onLine) return;
  // Don't cover a sheet the user is working in. The next open picks the notifications up.
  if (document.querySelector('.sheet-bg')) return;
  inboxBusy = true;
  try {
    const items = await fetchInbox(conf);
    if (!items.length || document.querySelector('.sheet-bg')) return;
    // A transfer between own accounts sends two notifications a few seconds apart.
    // Wait for the second one so both become a single transfer.
    const newest = Math.max(...items.map((i) => i.at || 0));
    const age = Date.now() - newest;
    if (age < 15000 && age > -60000) { setTimeout(checkInbox, Math.min(16000, 15500 - age)); return; }
    const nums = items.map((i) => i.number);
    const done = () => closeIssues(conf, nums);
    const text = items.map((i) => i.text).join('\n');
    if (hasForeign(text)) await refreshFx();
    if (document.querySelector('.sheet-bg')) return;
    ledger.autoImport(ui, text, { onSaved: done, onNone: done });
  } catch (e) {
    if (e.status === 401 && !inboxWarned) { inboxWarned = true; toast('알림 받는 곳의 토큰을 확인해 주세요 (더보기 → 문자·알림 자동 입력)', 3500); }
  } finally {
    inboxBusy = false;
  }
}
// 투자 평가액: prices change once a day, so a look every 10 minutes at most is plenty.
let investAt0 = 0;
async function checkInvest() {
  const conf = inboxConf();
  if (!conf || !navigator.onLine || Date.now() - investAt0 < 600000) return;
  investAt0 = Date.now();
  try {
    const data = await fetchInvest(conf);
    const same = JSON.stringify(data) === JSON.stringify(state.invest);
    state.invest = data;
    const moved = await syncInvestCash();
    if (same && !moved) return;
    if ((ui.tab === 'assets' || ui.tab === 'invest' || moved) && !document.querySelector('.sheet-bg')) render();
  } catch { /* offline or no access: keep the copy on this phone */ }
}
// After a pick on the 자산 tab the inbox job takes about a minute; look again then.
window.addEventListener('money-invest-refresh', () => setTimeout(() => { investAt0 = 0; checkInvest(); }, 70000));
// An investment account whose cash is a bank account here: keep that bank account in step with the trades.
async function syncInvestCash() {
  if (!state.invest) return false;
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  const { save, settings } = planInvestCash(state.tx, state.assets, state.invest, state.settings.investCash || {}, { date: todayYmd(), time: `${p(d.getHours())}:${p(d.getMinutes())}` });
  for (const e of save) await store.saveTx(e);
  if (settings) await store.saveSettings({ investCash: settings });
  if (save.length) toast(save.some((e) => String(e.ref).startsWith('fix:')) ? '투자 계좌와 같은 통장의 잔액을 실제 현금에 맞췄어요' : '주식 체결만큼 통장 잔액을 바꿨어요', 3000);
  return save.length > 0;
}
// 부채 상환: after any change, each loan payment gets its 원금 split (loans.js). A run that changes nothing stops the loop.
let loanTimer = 0, loanBusy = false;
function scheduleLoans() {
  if (!(state.settings.loans || []).length && !state.tx.some((e) => e.auto === 'loan')) return;
  clearTimeout(loanTimer);
  loanTimer = setTimeout(async () => {
    if (loanBusy) return;
    loanBusy = true;
    try {
      const { save, remove } = planLoans(state.tx, state.settings.loans || []);
      if (save.length || remove.length) await store.applyAuto(save, remove);
    } finally { loanBusy = false; }
  }, 300);
}

window.addEventListener('online', () => checkInbox());
window.addEventListener('focus', () => checkInbox());
window.addEventListener('pageshow', () => checkInbox());
// While the app stays open, look for new notifications every 20 seconds.
setInterval(() => { if (document.visibilityState === 'visible') checkInbox(); }, 20000);

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  // When a new version takes over, reload once so the screen uses the new files.
  const hadController = !!navigator.serviceWorker.controller;
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadController && !reloaded) { reloaded = true; location.reload(); }
  });
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then((reg) => {
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
  }).catch(() => {});
}

start();
