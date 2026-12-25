// In-memory state backed by IndexedDB. Views read `state` and call the save functions.
import * as db from './db.js';
import { uid, todayYmd, daysInMonth, pad2 } from './util.js';
import { balances, learnCategories } from './calc.js';
import { excluded, installments, BIG_DEFAULT } from './real.js';
import { smsBalances, balanceAfter } from './networth.js';

export const DEFAULT_SETTINGS = {
  monthStartDay: 1,
  backupEveryDays: 7,
  lastBackupAt: null,
  lastAssetId: null,
  carryOver: false,
  // 실제 지출 보기, per screen: leave out money that came back and big one-off spending.
  realView: { ledger: false, stats: true, budget: true },
  realBig: BIG_DEFAULT,
  // 알림 잔액 맞추기: a bank notification that states the balance sets that account's balance.
  smsBalance: true,
};

export const state = {
  tx: [], assets: [], groups: [], categories: [], tags: [], recurring: [], budgets: [],
  settings: { ...DEFAULT_SETTINGS },
  // 투자 평가액 read from the private inbox (invest.js). Not part of backups.
  invest: null,
  loaded: false,
};

let cache = null;
const listeners = new Set();
export function onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }
function changed() { cache = null; for (const fn of listeners) fn(); }
/** Tell views that data changed outside the save functions. */
export function touch() { changed(); }

/** Derived data, rebuilt lazily after any change. */
export function derived() {
  if (cache) return cache;
  const assetById = new Map(state.assets.map((a) => [a.id, a]));
  const catById = new Map(state.categories.map((c) => [c.id, c]));
  const groupById = new Map(state.groups.map((g) => [g.id, g]));
  cache = {
    assetById, catById, groupById,
    balances: balances(state.tx),
    learned: learnCategories(state.tx),
  };
  return cache;
}

/** A card group: marked as one in the old app's backup, or named with 카드. Its assets are cards. */
export const isCardGroup = (g) => !!g && (g.kind === 'card' || /카드/.test(g.name || ''));
export const isCardAsset = (a) => !!a && isCardGroup(derived().groupById.get(a.groupId));

/** Installment payments (a car on 할부): kept apart from the monthly budget and from 목돈 (see real.js). */
export function instIds() {
  const d = derived();
  if (!d.inst) d.inst = installments(shownTx(), { catName });
  return d.inst;
}

/** Entries that 실제 지출 보기 leaves out (see real.js). */
export function realOut() {
  const d = derived();
  if (!d.realOut) d.realOut = excluded(shownTx(), { big: state.settings.realBig ?? BIG_DEFAULT, regular: state.settings.coach?.fixed || [], inst: instIds() });
  return d.realOut;
}
/** Whether a screen ('ledger' | 'stats' | 'budget') shows real spending. */
export const realOn = (screen) => !!{ ...DEFAULT_SETTINGS.realView, ...(state.settings.realView || {}) }[screen];
/** 목돈 예산 is set: a yearly amount and the categories it covers (see lump.js). */
export const lumpOn = () => (state.settings.lump?.yearly || 0) > 0;
export const lumpCats = () => new Set(lumpOn() ? state.settings.lump.cats || [] : []);
/** What 실제 지출 보기 leaves out on a screen (an empty map when it is off there). */
export const outFor = (screen) => (realOn(screen) ? realOut() : new Map());
/**
 * The entries a screen counts: all of them, or without those 실제 지출 보기 leaves out.
 * With 목돈 예산 set, the budget screen also leaves out lump-category spending: the monthly budget is for the rest.
 */
/**
 * Entries that count anywhere: those on a hidden asset (숨기기) are left out of every list, total and chart.
 * A transfer stays while one side is shown, so that side's balance is right; it goes when no shown side is left.
 */
export function shownTx() {
  const d = derived();
  if (!d.shown) {
    const hidden = new Set(state.assets.filter((a) => a.status === 'hidden').map((a) => a.id));
    if (!hidden.size) d.shown = state.tx;
    else {
      const out = (id) => !id || hidden.has(id);
      d.shown = state.tx.filter((e) => (e.type === 'transfer' ? !(out(e.assetId) && out(e.toAssetId)) : !hidden.has(e.assetId)));
    }
  }
  return d.shown;
}

export function viewTx(screen) {
  const real = realOn(screen);
  const lump = screen === 'budget' && lumpOn();
  // The budget screen leaves installment payments out: they are a fixed amount owed, not spending to budget.
  const inst = screen === 'budget' ? instIds() : null;
  if (!real && !lump && !(inst && inst.size)) return shownTx();
  const d = derived();
  const ck = `tx${real ? 'R' : ''}${lump ? 'L' : ''}${inst ? 'I' : ''}`;
  if (!d[ck]) {
    const x = real ? realOut() : new Map();
    const cats = lump ? lumpCats() : new Set();
    d[ck] = shownTx().filter((e) => !x.has(e.id) && !(inst && inst.has(e.id)) && !(e.type === 'expense' && cats.has(e.categoryId || 'none')));
  }
  return d[ck];
}

export const assetName = (id) => derived().assetById.get(id)?.name ?? (id ? '알 수 없는 자산' : '');
export const catName = (id) => derived().catById.get(id)?.name ?? '미분류';

export function sortedAssets({ includeArchived = false } = {}) {
  const { groupById } = derived();
  return state.assets
    .filter((a) => includeArchived || a.status !== 'archived')
    .sort((a, b) => (groupById.get(a.groupId)?.order ?? 0) - (groupById.get(b.groupId)?.order ?? 0) || a.order - b.order);
}

export function sortedCategories(type) {
  return state.categories.filter((c) => c.type === type).sort((a, b) => a.order - b.order);
}

function seed() {
  const g = [
    { id: uid(), name: '현금', order: 1 },
    { id: uid(), name: '은행', order: 2 },
    { id: uid(), name: '카드', order: 3 },
  ];
  const cash = { id: uid(), name: '현금', groupId: g[0].id, order: 1, status: 'active' };
  const ex = ['식비', '외식', '생활품', '교통비', '통신비', '의료비', '육아', '문화생활', '경조사', '기타'];
  const inc = ['급여', '상여', '용돈', '이자', '기타수입'];
  const cats = [
    ...ex.map((name, i) => ({ id: uid(), type: 'expense', name, order: i + 1 })),
    ...inc.map((name, i) => ({ id: uid(), type: 'income', name, order: i + 1 })),
  ];
  return { groups: g, assets: [cash], categories: cats };
}

export async function load() {
  const [tx, assets, groups, categories, tags, recurring, budgets, meta] = await Promise.all(
    ['tx', 'assets', 'groups', 'categories', 'tags', 'recurring', 'budgets', 'meta'].map((s) => db.getAll(s)),
  );
  Object.assign(state, { tx, assets, groups, categories, tags, recurring, budgets });
  const s = meta.find((m) => m.key === 'settings');
  state.settings = { ...DEFAULT_SETTINGS, ...(s?.value || {}) };
  if (!assets.length && !tx.length) {
    const sd = seed();
    Object.assign(state, sd);
    await Promise.all([db.putMany('groups', sd.groups), db.putMany('assets', sd.assets), db.putMany('categories', sd.categories)]);
  }
  state.loaded = true;
  await runRecurring();
  changed();
}

export async function saveSettings(patch) {
  state.settings = { ...state.settings, ...patch };
  await db.put('meta', { key: 'settings', value: state.settings });
  changed();
}

function upsert(list, item) {
  const i = list.findIndex((x) => x.id === item.id);
  if (i >= 0) list[i] = item; else list.push(item);
}

export async function saveTx(e) {
  const now = Date.now();
  const item = { ...e, id: e.id || uid(), updatedAt: now, createdAt: e.createdAt || now };
  if (!item.ts) item.ts = new Date(`${item.date}T${item.time || '12:00'}:00+09:00`).getTime();
  const prev = state.tx.find((x) => x.id === item.id) || null;
  const sync = state.settings.smsBalance !== false && item.type !== 'adjust' && smsBalances(item).length > 0
    && (!prev || prev.balSync || prev.sms !== item.sms || prev.sms2 !== item.sms2);
  if (sync) item.balSync = true;
  await db.put('tx', item);
  upsert(state.tx, item);
  if (sync) await syncSmsBalance(item);
  if (item.assetId && item.type !== 'adjust') await saveSettings({ lastAssetId: item.assetId });
  else changed();
  return item;
}

export async function deleteTx(id) {
  await db.del('tx', id);
  // A balance fix made from this entry's notification goes with it.
  const fixes = state.tx.filter((e) => e.auto === 'sms' && e.fromId === id);
  for (const f of fixes) await db.del('tx', f.id);
  state.tx = state.tx.filter((e) => e.id !== id && !(e.auto === 'sms' && e.fromId === id));
  changed();
}

let synced = [];
/** Balance fixes made by the last saves, for the screen to mention once. */
export function takeSynced() { const s = synced; synced = []; return s; }

/**
 * 알림 잔액 맞추기: a bank notification says what the account holds right after it.
 * When the app's balance at that moment differs (a skipped notification, a cash withdrawal, interest),
 * a 잔액 수정 entry right after this one makes up the difference. It is tied to the entry (fromId),
 * so saving the entry again updates it and deleting the entry removes it. Card texts state no balance.
 */
async function syncSmsBalance(item) {
  for (const b of smsBalances(item)) {
    const a = state.assets.find((x) => x.id === b.assetId);
    // Cards state no balance, and cash never gets a bank notification: an entry filed there was filed by mistake.
    const g = state.groups.find((x) => x.id === a?.groupId);
    if (!a || a.status === 'archived' || isCardAsset(a) || /현금/.test(a.name) || /현금/.test(g?.name || '')) continue;
    const mine = (e) => e.auto === 'sms' && e.fromId === item.id && e.assetId === b.assetId;
    const old = state.tx.find(mine);
    const cur = balanceAfter(state.tx.filter((e) => !mine(e)), b.assetId, item);
    const diff = Math.round(b.balance - cur);
    if (Math.abs(diff) < 1) {
      if (old) { await db.del('tx', old.id); state.tx = state.tx.filter((e) => e.id !== old.id); }
      continue;
    }
    const now = Date.now();
    const fix = {
      ...(old || {}), id: old?.id || uid(), type: 'adjust', amount: diff, assetId: b.assetId,
      date: item.date, time: item.time, ts: (item.ts || 0) + 1, createdAt: old?.createdAt || (item.createdAt || now) + 1,
      updatedAt: now, content: '잔액 수정 (알림)', memo: `알림 잔액 ${b.balance.toLocaleString('ko-KR')}원`, auto: 'sms', fromId: item.id,
    };
    await db.put('tx', fix);
    upsert(state.tx, fix);
    if (!old || old.amount !== diff) synced.push({ assetId: b.assetId, name: a.name, diff, balance: b.balance });
  }
}

/**
 * Entries made by the app itself (loan splits and the like): saved and removed in one go, with one redraw.
 * Each saved entry keeps its id when it has one.
 */
export async function applyAuto(save = [], remove = []) {
  if (!save.length && !remove.length) return;
  const now = Date.now();
  const items = save.map((e) => ({ ...e, id: e.id || uid(), updatedAt: now, createdAt: e.createdAt || now, ts: e.ts || new Date(`${e.date}T${e.time || '12:00'}:00+09:00`).getTime() }));
  if (items.length) await db.putMany('tx', items);
  if (remove.length) await db.del('tx', remove);
  const gone = new Set(remove);
  state.tx = state.tx.filter((e) => !gone.has(e.id));
  for (const it of items) upsert(state.tx, it);
  changed();
}

export async function saveItem(store, item) {
  const it = { ...item, id: item.id || uid() };
  await db.put(store, it);
  upsert(state[store], it);
  changed();
  return it;
}

export async function deleteItem(store, id) {
  await db.del(store, id);
  state[store] = state[store].filter((x) => x.id !== id);
  changed();
}

export async function saveOrder(store, ids) {
  const items = ids.map((id, i) => ({ ...state[store].find((x) => x.id === id), order: i + 1 }));
  await db.putMany(store, items);
  for (const it of items) upsert(state[store], it);
  changed();
}

/** Delete a category; its entries move to 미분류 of the same type. */
export async function deleteCategory(id) {
  const c = derived().catById.get(id);
  if (!c) return;
  let target = state.categories.find((x) => x.type === c.type && x.name === '미분류' && x.id !== id);
  if (!target) target = await saveItem('categories', { type: c.type, name: '미분류', order: 9999 });
  const moved = state.tx.filter((e) => e.categoryId === id).map((e) => ({ ...e, categoryId: target.id }));
  await db.putMany('tx', moved);
  for (const m of moved) upsert(state.tx, m);
  await deleteItem('categories', id);
}

/** Set an asset's balance by adding a 잔액 수정 entry for the difference. */
export async function setBalance(assetId, target) {
  const cur = derived().balances.get(assetId) || 0;
  const diff = target - cur;
  if (Math.abs(diff) < 0.5) return null;
  const d = new Date();
  return saveTx({ type: 'adjust', amount: diff, assetId, date: todayYmd(), time: `${pad2(d.getHours())}:${pad2(d.getMinutes())}`, content: '잔액 수정' });
}

export async function replaceAll(data) {
  await db.replaceAll({ ...data, meta: [{ key: 'settings', value: { ...DEFAULT_SETTINGS, ...(data.settings || {}) } }] });
  await load();
}

/**
 * Bring in data converted from the old app.
 * mode 'replace': everything here is replaced.
 * mode 'merge': keep what is here; add only entries (and assets/categories) that are new.
 */
export async function importLegacy(data, mode) {
  if (mode === 'replace') {
    await replaceAll({ ...data, recurring: state.recurring, budgets: state.budgets, settings: state.settings });
    return { added: data.tx.length };
  }
  const have = new Set(state.tx.map((e) => e.legacyUid || e.id));
  const newTx = data.tx.filter((e) => !have.has(e.legacyUid));
  const ids = (list) => new Set(list.map((x) => x.id));
  const ga = ids(state.groups), aa = ids(state.assets), ca = ids(state.categories);
  const newGroups = data.groups.filter((x) => !ga.has(x.id));
  const newAssets = data.assets.filter((x) => !aa.has(x.id));
  const newCats = data.categories.filter((x) => !ca.has(x.id));
  await db.putMany('groups', newGroups);
  await db.putMany('assets', newAssets);
  await db.putMany('categories', newCats);
  await db.putMany('tx', newTx);
  state.groups.push(...newGroups);
  state.assets.push(...newAssets);
  state.categories.push(...newCats);
  state.tx.push(...newTx);
  changed();
  return { added: newTx.length, assets: newAssets.length, categories: newCats.length };
}

/** Create entries for repeat items that came due since they last ran. */
export async function runRecurring(today = todayYmd()) {
  const created = [];
  const done = new Set(state.tx.filter((e) => e.recurringId).map((e) => e.recurringId + '|' + e.date));
  for (const r of state.recurring) {
    if (r.paused) continue;
    let [y, m] = (r.lastRun || r.startDate).split('-').map(Number);
    const from = r.lastRun ? r.lastRun : null;
    let guard = 0;
    while (guard++ < 240) {
      const d = `${y}-${pad2(m)}-${pad2(Math.min(r.day, daysInMonth(y, m)))}`;
      if (d > today || (r.endDate && d > r.endDate)) break;
      if (d >= r.startDate && (!from || d > from) && !done.has(r.id + '|' + d)) {
        created.push({
          id: uid(), type: r.type, amount: r.amount, assetId: r.assetId, toAssetId: r.toAssetId || undefined,
          categoryId: r.categoryId || undefined, content: r.content || '', memo: '', date: d, time: '09:00',
          ts: new Date(`${d}T09:00:00+09:00`).getTime(), recurringId: r.id, createdAt: Date.now(),
        });
      }
      m += 1; if (m === 13) { m = 1; y += 1; }
    }
    if (r.lastRun !== today) { r.lastRun = today; await db.put('recurring', r); }
  }
  if (created.length) { await db.putMany('tx', created); state.tx.push(...created); }
  return created.length;
}

export function snapshot() {
  const { tx, assets, groups, categories, tags, recurring, budgets, settings } = state;
  return { tx, assets, groups, categories, tags, recurring, budgets, settings };
}
