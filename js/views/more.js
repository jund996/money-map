// 더보기 tab: settings, categories, recurring items, backup/restore, CSV, import from the old app, storage.
import * as store from '../store.js';
import { state, derived, assetName, catName, sortedCategories } from '../store.js';
import * as db from '../db.js';
import { won, parseAmount, todayYmd } from '../util.js';
import { balances, assetTotals, totals, inRange } from '../calc.js';
import { makeBackup, readBackup, makeCsv } from '../backup.js';
import { esc, sheet, toast, confirmBox } from '../ui.js';
import { assetOptions } from './entry.js';
import { editAsset } from './assets.js';
import { openReport } from './report.js';
import { inboxConf, setInbox, defaultRepo, testInbox } from '../inbox.js';

export const APP_VERSION = '0.14.11';

export function render(ui) {
  const s = state.settings;
  const last = s.lastBackupAt ? new Date(s.lastBackupAt).toLocaleDateString('ko-KR') : '아직 없음';
  const li = (act, label, sub = '') => `<div class="li chev" data-act="${act}"><div class="l">${label}${sub ? `<div class="s">${sub}</div>` : ''}</div></div>`;
  const html = `<header class="topbar"><div class="topbar-row"><h1>더보기</h1></div></header>
    <div class="card"><h3>가계부 설정</h3>
      ${li('startDay', '한 달 시작일', `매달 ${s.monthStartDay}일부터`)}
      ${li('categories', '분류 관리', `지출 ${sortedCategories('expense').length}개 · 수입 ${sortedCategories('income').length}개`)}
      ${li('assetsManage', '자산·그룹 관리', `자산 ${state.assets.filter((a) => a.status !== 'archived').length}개`)}
      ${li('recurring', '반복 내역', state.recurring.length ? `${state.recurring.length}개` : '매달 같은 날 자동으로 넣기')}
      ${li('report', '월간 리포트', '지난달 지출·순자산·투자를 한 화면에')}
      ${li('smsSetup', '문자·알림 자동 입력', inboxConf() ? '알림 받는 곳 연결됨 · 열면 바로 들어와요' : s.smsShortcut ? '켜짐 · 아이폰 단축어 연결' : '단축어로 카드 문자·이체 알림 넘기기')}
    </div>
    <div class="card"><h3>데이터 지키기</h3>
      ${li('backup', '백업 파일 만들기', `마지막 백업: ${last}`)}
      ${li('restore', '백업 파일로 되돌리기')}
      ${li('backupEvery', '백업 알림', `${s.backupEveryDays}일마다`)}
      ${li('csv', '엑셀용 파일(CSV) 내보내기')}
      ${li('storage', '저장 공간 상태')}
    </div>
    <div class="card"><h3>옮겨오기</h3>
      ${li('importLegacy', '편한가계부 백업 가져오기', '.mmbak 파일')}
    </div>
    <div class="card"><h3>기타</h3>
      ${li('reset', '모든 데이터 지우기')}
      <div class="li"><div class="l">앱 버전</div><div class="r sub">${APP_VERSION}</div></div>
    </div>
    <p class="note" style="padding:0 20px">데이터는 이 기기 안에만 저장돼요. 홈 화면에서 앱을 지우면 데이터도 같이 지워지니, 백업 파일을 iCloud Drive 같은 곳에 꼭 보관해 주세요.</p>`;
  return { html, actions };
}

// ---------- files ----------

function stamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}

/** Hand a file to the share sheet (iPhone: "파일에 저장"), or download it. Returns true when handed over. */
export async function shareFile(name, text, type) {
  const file = new File([text], name, { type });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: name }); return true; }
    catch (err) { if (err?.name === 'AbortError') return false; }
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  return true;
}

export async function backupNow() {
  const json = JSON.stringify(makeBackup(store.snapshot()));
  const ok = await shareFile(`gagyebu-backup-${stamp()}.json`, json, 'application/json');
  if (ok) { await store.saveSettings({ lastBackupAt: Date.now() }); toast('백업 파일을 만들었어요'); }
}

function pickFile(accept = '') {
  return new Promise((resolve) => {
    const i = document.createElement('input');
    i.type = 'file';
    if (accept) i.accept = accept;
    i.onchange = () => resolve(i.files[0] || null);
    i.click();
  });
}

async function restore() {
  const f = await pickFile();
  if (!f) return;
  let data;
  try { data = readBackup(await f.text()); } catch (e) { return toast(e.message, 3500); }
  const ok = await confirmBox(`이 파일에는 내역 ${data.tx.length.toLocaleString()}건이 있어요. 지금 앱에 있는 데이터를 모두 이 파일 내용으로 바꿀까요?`, '바꾸기', true);
  if (!ok) return;
  await store.replaceAll(data);
  toast('백업 파일로 되돌렸어요');
}

async function exportCsv() {
  const csv = makeCsv(state.tx, { asset: assetName, cat: catName });
  await shareFile(`gagyebu-${stamp()}.csv`, csv, 'text/csv');
}

// ---------- import from the old app ----------

let sqlPromise = null;
function loadSql() {
  if (!sqlPromise) {
    sqlPromise = new Promise((resolve, reject) => {
      if (globalThis.initSqlJs) return resolve(globalThis.initSqlJs);
      const s = document.createElement('script');
      s.src = 'vendor/sql-wasm.js';
      s.onload = () => resolve(globalThis.initSqlJs);
      s.onerror = () => reject(new Error('파일 읽는 도구를 불러오지 못했어요. 인터넷 연결을 확인해 주세요.'));
      document.head.appendChild(s);
    }).then((init) => init({ locateFile: (f) => 'vendor/' + f }));
  }
  return sqlPromise;
}

async function importLegacy() {
  const f = await pickFile();
  if (!f) return;
  const buf = new Uint8Array(await f.arrayBuffer());
  const head = new TextDecoder().decode(buf.slice(0, 15));
  if (head !== 'SQLite format 3') {
    if (buf[0] === 0x7b) return toast('이 앱의 백업 파일 같아요. "백업 파일로 되돌리기"를 써 주세요', 3500);
    return toast('편한가계부 백업 파일(.mmbak)이 아니에요', 3000);
  }
  toast('파일을 읽는 중이에요…', 4000);
  let data;
  try {
    const SQL = await loadSql();
    const { convertLegacy } = await import('../legacy.js');
    const sdb = new SQL.Database(buf);
    try { data = convertLegacy(sdb); } finally { sdb.close(); }
  } catch (e) { return toast(e.message || '파일을 읽지 못했어요', 4000); }
  previewImport(data);
}

function previewImport(data) {
  const bal = balances(data.tx);
  const t = assetTotals(data.assets, bal);
  const dates = data.tx.map((e) => e.date).sort();
  const lastDate = dates[dates.length - 1] || todayYmd();
  const ym = lastDate.slice(0, 7);
  const mt = totals(inRange(data.tx, `${ym}-01`, `${ym}-31`));
  const r = data.report || {};
  const hasData = state.tx.length > 0;
  sheet('편한가계부 가져오기', (body, close) => {
    body.innerHTML = `<div class="form">
      <p class="note">아래 숫자가 편한가계부 화면과 같은지 먼저 비교해 보세요.</p>
      <div class="card" style="margin:0 0 8px"><div class="stat-grid num">
        <div><div class="k">내역</div><div class="v">${data.tx.length.toLocaleString()}건</div></div>
        <div><div class="k">기간</div><div class="v" style="font-size:14px">${dates[0] || '-'} ~ ${lastDate}</div></div>
        <div><div class="k">자산 / 부채</div><div class="v" style="font-size:14px">${won(t.assets)} / ${won(t.liabilities)}</div></div>
        <div><div class="k">순자산</div><div class="v">${won(t.net)}</div></div>
        <div><div class="k">${Number(ym.slice(5))}월 수입</div><div class="v inc">${won(mt.income)}</div></div>
        <div><div class="k">${Number(ym.slice(5))}월 지출</div><div class="v exp">${won(mt.expense)}</div></div>
        <div><div class="k">자산 / 분류</div><div class="v">${data.assets.length} / ${data.categories.length}</div></div>
        <div><div class="k">분류 없는 내역</div><div class="v">${r.uncategorized ?? 0}건</div></div>
      </div></div>
      ${hasData ? `<p class="note">이 앱에 이미 내역 ${state.tx.length.toLocaleString()}건이 있어요. 혹시 모르니 먼저 백업 파일을 만들어 두세요.</p>
        <button class="btn ghost" data-backup>지금 백업 파일 만들기</button>
        <button class="btn" data-merge>새 내역만 더하기</button>
        <p class="note">편한가계부에서 새로 적은 내역만 더해요. 이미 가져온 내역은 다시 넣지 않아요.</p>
        <button class="btn danger" data-replace>전부 바꾸기</button>
        <p class="note">이 앱의 내역·자산·분류를 모두 지우고 파일 내용으로 바꿔요.</p>`
      : '<button class="btn" data-replace>가져오기</button>'}
    </div>`;
    body.querySelector('[data-backup]')?.addEventListener('click', backupNow);
    body.querySelector('[data-merge]')?.addEventListener('click', async () => {
      const res = await store.importLegacy(data, 'merge');
      close(); toast(`새 내역 ${res.added.toLocaleString()}건을 더했어요`, 3000);
    });
    body.querySelector('[data-replace]').onclick = async () => {
      if (hasData && !(await confirmBox('이 앱의 데이터를 모두 지우고 편한가계부 데이터로 바꿀까요?', '바꾸기', true))) return;
      await store.importLegacy(data, 'replace');
      await db.requestPersist();
      close(); toast(`내역 ${data.tx.length.toLocaleString()}건을 가져왔어요`, 3000);
    };
  }, { full: true });
}

// ---------- settings sheets ----------

function startDay() {
  sheet('한 달 시작일', (body, close) => {
    body.innerHTML = `<div class="form"><p class="note">월급날에 맞춰 한 달을 나누고 싶을 때 바꾸세요. 예: 25일로 하면 12월은 11월 25일부터 12월 24일까지예요.</p>
      <div style="display:grid;grid-template-columns:repeat(7,1fr);gap:6px">${Array.from({ length: 28 }, (_, i) => i + 1).map((d) => `<button class="chip ${d === state.settings.monthStartDay ? 'on' : ''}" data-d="${d}" style="text-align:center;padding:9px 0">${d}</button>`).join('')}</div></div>`;
    body.querySelectorAll('[data-d]').forEach((b) => b.onclick = async () => { await store.saveSettings({ monthStartDay: Number(b.dataset.d) }); close(); });
  });
}

function backupEvery() {
  sheet('백업 알림', (body, close) => {
    body.innerHTML = `<div class="form"><p class="note">마지막 백업 후 이 기간이 지나면 가계부 화면 위에 알려 드려요.</p>
      <div class="chips">${[3, 7, 14, 30].map((d) => `<button class="chip ${d === state.settings.backupEveryDays ? 'on' : ''}" data-d="${d}">${d}일</button>`).join('')}</div></div>`;
    body.querySelectorAll('[data-d]').forEach((b) => b.onclick = async () => { await store.saveSettings({ backupEveryDays: Number(b.dataset.d) }); close(); });
  });
}

export function categories(startType = 'expense', onClose) {
  let type = startType === 'income' ? 'income' : 'expense';
  sheet('분류 관리', (body) => {
    const draw = () => {
      const cats = sortedCategories(type);
      const count = new Map();
      for (const e of state.tx) if (e.categoryId) count.set(e.categoryId, (count.get(e.categoryId) || 0) + 1);
      body.innerHTML = `<div class="form"><div class="seg"><button class="${type === 'expense' ? 'on' : ''}" data-t="expense">지출</button><button class="${type === 'income' ? 'on' : ''}" data-t="income">수입</button></div></div>
        <div class="card">${cats.map((c, i) => `<div class="li${c.hidden ? ' dim' : ''}"><div class="l" data-rename="${esc(c.id)}">${esc(c.name)}<div class="s">${c.hidden ? '숨김 · ' : ''}${(count.get(c.id) || 0).toLocaleString()}건</div></div>
          <button class="mini-btn" data-up="${i}" ${i === 0 ? 'disabled' : ''}>위로</button>
          <button class="mini-btn${c.hidden ? ' on' : ''}" data-hide="${esc(c.id)}">${c.hidden ? '보이기' : '숨기기'}</button>
          ${c.hidden ? `<button class="mini-btn" data-rm="${esc(c.id)}">지우기</button>` : ''}</div>`).join('')}</div>
        <div class="form"><button class="btn ghost" data-add>분류 추가</button><p class="note">숨긴 분류는 내역을 넣을 때 분류 목록에 나오지 않아요. 지난 내역과 통계는 그대로예요. 숨긴 분류에만 지우기 버튼이 생기고, 지운 분류의 내역은 "미분류"로 옮겨져요. 이름을 누르면 바꿀 수 있어요.</p></div>`;
      body.querySelectorAll('[data-t]').forEach((b) => b.onclick = () => { type = b.dataset.t; draw(); });
      body.querySelectorAll('[data-up]').forEach((b) => b.onclick = async () => {
        const i = Number(b.dataset.up);
        const ids = cats.map((c) => c.id);
        [ids[i - 1], ids[i]] = [ids[i], ids[i - 1]];
        await store.saveOrder('categories', ids); draw();
      });
      body.querySelectorAll('[data-rename]').forEach((b) => b.onclick = async () => {
        const c = derived().catById.get(b.dataset.rename);
        const name = prompt('분류 이름', c.name);
        if (name && name.trim()) { await store.saveItem('categories', { ...c, name: name.trim() }); draw(); }
      });
      body.querySelectorAll('[data-hide]').forEach((b) => b.onclick = async () => {
        const c = derived().catById.get(b.dataset.hide);
        const out = { ...c, hidden: !c.hidden };
        if (!out.hidden) delete out.hidden;
        await store.saveItem('categories', out); draw();
      });
      body.querySelectorAll('[data-rm]').forEach((b) => b.onclick = async () => {
        const c = derived().catById.get(b.dataset.rm);
        const n = count.get(c.id) || 0;
        if (!(await confirmBox(n ? `"${c.name}" 분류를 지우면 내역 ${n.toLocaleString()}건이 "미분류"로 옮겨져요. 지울까요?` : `"${c.name}" 분류를 지울까요?`, '지우기', true))) return;
        await store.deleteCategory(c.id); draw();
      });
      body.querySelector('[data-add]').onclick = async () => {
        const name = prompt('새 분류 이름');
        if (name && name.trim()) { await store.saveItem('categories', { type, name: name.trim(), order: cats.length + 1 }); draw(); }
      };
    };
    draw();
  }, { full: true, onClose });
}

export function assetsManage(onClose) {
  sheet('자산·그룹 관리', (body) => {
    const draw = () => {
      const groups = [...state.groups].sort((a, b) => a.order - b.order);
      body.innerHTML = groups.map((g, gi) => {
        const items = state.assets.filter((a) => a.groupId === g.id && a.status !== 'archived').sort((a, b) => a.order - b.order);
        return `<div class="card"><div class="grp-head"><span data-gname="${esc(g.id)}">${esc(g.name)}</span>
          <span><button class="mini-btn" data-gup="${gi}" ${gi === 0 ? 'disabled' : ''}>위로</button> <button class="mini-btn" data-grm="${esc(g.id)}">지우기</button></span></div>
          ${items.map((a, i) => `<div class="li"><div class="l" data-asset="${esc(a.id)}">${esc(a.name)}${a.status === 'hidden' ? '<div class="s">숨김</div>' : ''}</div>
            <button class="mini-btn" data-aup="${esc(g.id)}:${i}" ${i === 0 ? 'disabled' : ''}>위로</button></div>`).join('') || '<div class="li mut">자산 없음</div>'}</div>`;
      }).join('') + `<div class="form"><button class="btn ghost" data-addasset>자산 추가</button><button class="btn ghost" data-addgroup>그룹 추가</button>
        <p class="note">이름을 누르면 바꿀 수 있어요. 자산이 남아 있는 그룹은 지울 수 없어요.</p></div>`;
      body.querySelectorAll('[data-asset]').forEach((b) => b.onclick = () => editAsset(derived().assetById.get(b.dataset.asset)));
      body.querySelectorAll('[data-gname]').forEach((b) => b.onclick = async () => {
        const g = derived().groupById.get(b.dataset.gname);
        const name = prompt('그룹 이름', g.name);
        if (name && name.trim()) await store.saveItem('groups', { ...g, name: name.trim() });
      });
      body.querySelectorAll('[data-gup]').forEach((b) => b.onclick = async () => {
        const i = Number(b.dataset.gup); const ids = groups.map((g) => g.id);
        [ids[i - 1], ids[i]] = [ids[i], ids[i - 1]];
        await store.saveOrder('groups', ids);
      });
      body.querySelectorAll('[data-aup]').forEach((b) => b.onclick = async () => {
        const [gid, si] = b.dataset.aup.split(':'); const i = Number(si);
        const ids = state.assets.filter((a) => a.groupId === gid && a.status !== 'archived').sort((a, b2) => a.order - b2.order).map((a) => a.id);
        [ids[i - 1], ids[i]] = [ids[i], ids[i - 1]];
        await store.saveOrder('assets', ids);
      });
      body.querySelectorAll('[data-grm]').forEach((b) => b.onclick = async () => {
        const g = derived().groupById.get(b.dataset.grm);
        if (state.assets.some((a) => a.groupId === g.id && a.status !== 'archived')) return toast('자산을 다른 그룹으로 옮긴 뒤 지울 수 있어요');
        if (!(await confirmBox(`"${g.name}" 그룹을 지울까요?`, '지우기', true))) return;
        await store.deleteItem('groups', g.id);
      });
      body.querySelector('[data-addasset]').onclick = () => editAsset(null);
      body.querySelector('[data-addgroup]').onclick = async () => {
        const name = prompt('새 그룹 이름');
        if (name && name.trim()) await store.saveItem('groups', { name: name.trim(), order: groups.length + 1 });
      };
    };
    const off = store.onChange(() => { if (body.isConnected) draw(); else off(); });
    draw();
  }, { full: true, onClose });
}

function recurring() {
  sheet('반복 내역', (body) => {
    const draw = () => {
      body.innerHTML = `<div class="card">${state.recurring.map((r) => `<div class="li chev" data-r="${esc(r.id)}"><div class="l">${esc(r.content || catName(r.categoryId))}
        <div class="s">매달 ${r.day}일 · ${esc(assetName(r.assetId))}${r.type === 'transfer' ? ' → ' + esc(assetName(r.toAssetId)) : ''}${r.paused ? ' · 멈춤' : ''}</div></div>
        <div class="r num ${r.type === 'income' ? 'inc' : r.type === 'expense' ? 'exp' : ''}">${won(r.amount)}</div></div>`).join('') || '<div class="empty">월세, 통신비, 적금처럼 매달 같은 날 나가는 돈을 넣어 두면 그날 자동으로 적어 드려요.</div>'}</div>
        <div class="form"><button class="btn ghost" data-add>반복 내역 추가</button></div>`;
      body.querySelectorAll('[data-r]').forEach((b) => b.onclick = () => editRecurring(state.recurring.find((r) => r.id === b.dataset.r), draw));
      body.querySelector('[data-add]').onclick = () => editRecurring(null, draw);
    };
    draw();
  }, { full: true });
}

function editRecurring(r, done) {
  const isNew = !r;
  const x = r ? { ...r } : { type: 'expense', day: new Date().getDate(), startDate: todayYmd(), assetId: state.settings.lastAssetId };
  sheet(isNew ? '반복 내역 추가' : '반복 내역', (body, close) => {
    const draw = () => {
      const cats = x.type === 'transfer' ? [] : sortedCategories(x.type);
      body.innerHTML = `<div class="form"><div class="typeseg">${[['expense', '지출'], ['income', '수입'], ['transfer', '이체']].map(([k, l]) => `<button class="${k} ${x.type === k ? 'on' : ''}" data-type="${k}">${l}</button>`).join('')}</div>
        <div class="fields">
          <div class="field"><label>금액</label><input class="amount num" inputmode="decimal" data-f="amount" value="${x.amount ?? ''}"></div>
          <div class="field"><label>매달</label><select data-f="day">${Array.from({ length: 31 }, (_, i) => i + 1).map((d) => `<option value="${d}" ${d === Number(x.day) ? 'selected' : ''}>${d}일${d >= 29 ? ' (없는 달은 말일)' : ''}</option>`).join('')}</select></div>
          <div class="field"><label>${x.type === 'transfer' ? '보내는 자산' : '자산'}</label><select data-f="assetId">${assetOptions(x.assetId)}</select></div>
          ${x.type === 'transfer' ? `<div class="field"><label>받는 자산</label><select data-f="toAssetId">${assetOptions(x.toAssetId, { allowEmpty: true })}</select></div>`
            : `<div class="field"><label>분류</label><select data-f="categoryId"><option value="">미분류</option>${cats.filter((c) => !c.hidden || c.id === x.categoryId).map((c) => `<option value="${esc(c.id)}" ${c.id === x.categoryId ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></div>`}
          <div class="field"><label>내용</label><input data-f="content" value="${esc(x.content || '')}"></div>
          <div class="field"><label>시작일</label><input type="date" data-f="startDate" value="${esc(x.startDate)}"></div>
          <div class="field"><label>종료일</label><input type="date" data-f="endDate" value="${esc(x.endDate || '')}"></div>
        </div>
        <button class="btn" data-save>저장</button>
        ${isNew ? '' : `<button class="btn ghost" data-pause>${x.paused ? '다시 시작' : '잠시 멈추기'}</button><button class="btn danger" data-del>지우기</button>`}
        <p class="note">시작일이 지난 날짜면 그 사이 내역도 한 번에 적혀요. 이미 적힌 내역은 지워도 남아요.</p></div>`;
      body.querySelectorAll('[data-type]').forEach((b) => b.onclick = () => { read(); x.type = b.dataset.type; x.categoryId = null; draw(); });
      body.querySelector('[data-save]').onclick = save;
      body.querySelector('[data-pause]')?.addEventListener('click', async () => { x.paused = !x.paused; await store.saveItem('recurring', x); close(); done(); });
      body.querySelector('[data-del]')?.addEventListener('click', async () => {
        if (!(await confirmBox('이 반복 내역을 지울까요? 이미 적힌 내역은 그대로 남아요.', '지우기', true))) return;
        await store.deleteItem('recurring', x.id); close(); done();
      });
    };
    const read = () => body.querySelectorAll('[data-f]').forEach((i) => { x[i.dataset.f] = i.value; });
    async function save() {
      read();
      const amount = parseAmount(x.amount);
      if (!Number.isFinite(amount) || amount <= 0) return toast('금액을 넣어 주세요');
      if (!x.assetId) return toast('자산을 골라 주세요');
      if (x.type === 'transfer' && (!x.toAssetId || x.toAssetId === x.assetId)) return toast('받는 자산을 골라 주세요');
      const out = { ...x, amount, day: Number(x.day) };
      if (!out.endDate) delete out.endDate;
      if (!out.categoryId) delete out.categoryId;
      if (out.type !== 'transfer') delete out.toAssetId;
      if (!isNew && (r.startDate !== out.startDate || r.day !== out.day)) delete out.lastRun;
      await store.saveItem('recurring', out);
      const n = await store.runRecurring();
      store.touch();
      close(); done();
      toast(n ? `저장했어요. 내역 ${n}건을 적었어요` : '저장했어요');
    }
    draw();
  }, { full: true });
}

async function storage() {
  const est = await db.storageEstimate();
  const persisted = await navigator.storage?.persisted?.();
  const mb = (n) => (n / 1024 / 1024).toFixed(1) + 'MB';
  sheet('저장 공간 상태', (body) => {
    body.innerHTML = `<div class="form"><div class="card" style="margin:0 0 8px"><div class="stat-grid">
        <div><div class="k">쓰는 공간</div><div class="v">${est?.usage != null ? mb(est.usage) : '알 수 없음'}</div></div>
        <div><div class="k">쓸 수 있는 공간</div><div class="v">${est?.quota != null ? mb(est.quota) : '알 수 없음'}</div></div>
        <div><div class="k">오래 보관 설정</div><div class="v">${persisted ? '켜짐' : '꺼짐'}</div></div>
        <div><div class="k">내역</div><div class="v">${state.tx.length.toLocaleString()}건</div></div></div></div>
      ${persisted ? '' : '<button class="btn" data-persist>오래 보관 켜기</button>'}
      <p class="note">"오래 보관"이 켜져 있으면 저장 공간이 부족해도 기기가 데이터를 함부로 지우지 않아요. 아이폰에서는 홈 화면에 추가한 앱에서 켜져요. 그래도 홈 화면에서 앱을 지우면 데이터가 사라지니 백업 파일은 꼭 만들어 두세요.</p></div>`;
    body.querySelector('[data-persist]')?.addEventListener('click', async () => {
      const ok = await db.requestPersist();
      toast(ok ? '켜졌어요' : '이 브라우저에서는 켤 수 없어요. 홈 화면에 추가한 뒤 다시 해 보세요', 3500);
    });
  });
}

async function resetAll() {
  if (!(await confirmBox('이 앱의 모든 내역·자산·분류·설정을 지워요. 되돌릴 수 없어요. 먼저 백업 파일을 만들어 두셨나요?', '모두 지우기', true))) return;
  if (!(await confirmBox('정말 지울까요?', '지우기', true))) return;
  await store.replaceAll({ tx: [], assets: [], groups: [], categories: [], tags: [], recurring: [], budgets: [], settings: {} });
  toast('모두 지웠어요');
}

/** Settings and Shortcut steps for the private notification inbox. */
function inboxCard() {
  const conf = inboxConf();
  const repo = conf?.repo || defaultRepo() || '계정/money-inbox';
  const url = `https://api.github.com/repos/${esc(repo)}/issues`;
  return `<div class="card" style="margin:4px 0 8px"><h3>앱을 열면 알림이 바로 들어오게 하기</h3><div style="padding:4px 14px 12px;font-size:14px;line-height:1.7">
    단축어가 알림을 내 GitHub의 <b>비공개 저장소</b>에 올려 두고, 이 앱은 열릴 때 그걸 가져와요. 붙여넣기를 누를 필요가 없어요. 토큰은 이 폰에만 저장되고 백업 파일에도 들어가지 않아요.
    ${conf ? `<p style="margin:8px 0 0"><b>연결됨:</b> ${esc(conf.repo)}</p>` : ''}
    <div class="fields" style="margin-top:8px">
      <div class="field"><label>저장소</label><input data-inbox-repo value="${esc(repo)}" autocapitalize="off" autocorrect="off" spellcheck="false"></div>
      <div class="field"><label>토큰</label><input data-inbox-token type="password" placeholder="${conf ? '바꿀 때만 넣으세요' : 'github_pat_로 시작'}" autocapitalize="off" autocorrect="off" spellcheck="false"></div>
    </div>
    <div class="fields"><div class="field"><label>내 이름</label><input data-self value="${esc((state.settings.selfNames || []).join(', '))}" placeholder="예: 홍길동"></div></div>
    <p class="note" style="margin:2px 0 0">알림에 내 이름이 보내거나 받은 사람으로 나오면 내 통장끼리 옮긴 걸로 보고 이체로 골라 둬요. 이체로 저장한 이름도 알아서 더해져요.</p>
    <p class="note" data-inbox-msg style="min-height:1.2em"></p>
    <button class="btn" data-inbox-save>${conf ? '다시 확인하고 저장' : '연결하기'}</button>
    ${conf ? '<button class="btn ghost" data-inbox-off>연결 끊기</button>' : ''}
    <p style="margin:12px 0 4px"><b>1. 토큰 만들기 (한 번만)</b></p>
    GitHub 웹 → 프로필 사진 → Settings → Developer settings → Personal access tokens → <b>Fine-grained tokens</b> → Generate new token.<br>
    이름은 <b>가계부알림</b>, 기간은 1년, Repository access는 <b>Only select repositories</b>에서 <b>${esc(repo.split('/')[1] || 'money-inbox')}</b> 하나만, Permissions에서 <b>Issues</b>를 <b>Read and write</b>로 고르고 만드세요. 나온 토큰을 복사해 위 칸에 붙여 넣고 연결하기를 누르세요.
    <p style="margin:12px 0 4px"><b>2. 단축어에 동작 하나 더하기</b></p>
    알림 자동화가 돌리는 단축어(예: 가계부알림)를 열고 맨 아래에 <b>URL의 콘텐츠 가져오기</b>를 넣으세요. 검색 칸에 URL을 치면 나와요. 화살표를 펼쳐 이렇게 채우세요.<br>
    &nbsp;&nbsp;URL: <b style="word-break:break-all">${url}</b><br>
    &nbsp;&nbsp;방법: <b>POST</b><br>
    &nbsp;&nbsp;헤더 1: 키 <b>Authorization</b>, 값 <b>Bearer</b> 한 칸 띄고 토큰<br>
    &nbsp;&nbsp;헤더 2: 키 <b>Accept</b>, 값 <b>application/vnd.github+json</b><br>
    &nbsp;&nbsp;요청 본문: <b>JSON</b> → 텍스트 필드 <b>title</b>에 <b>가계부알림</b>, 텍스트 필드 <b>body</b>에 <b>단축어 입력</b><br>
    클립보드 복사 동작은 이제 지워도 돼요. 시간은 알림이 올라간 때로 알아서 적혀요.
    <p style="margin:12px 0 0">토큰 기간이 끝나면 새로 만들어 위 칸과 단축어 두 곳에 넣어 주세요.</p>
  </div></div>`;
}

function smsSetup() {
  sheet('문자·알림 자동 입력', (body) => {
    const host = location.host || '이 앱 주소';
    const draw = () => {
      const on = !!state.settings.smsShortcut;
      body.innerHTML = `<div class="form">
        <p class="note">아이폰은 다른 앱이 문자나 알림을 읽지 못하게 막아 두어서, 단축어가 대신 넘겨줘요. 카드 문자가 오면 단축어가 그 내용을 복사하고 파일에 모아 두고, 이 앱에서는 버튼 한 번으로 넣을 수 있어요.</p>
        <button class="btn ${on ? 'ghost' : ''}" data-toggle>${on ? '끄기' : '켜기'}</button>
        <p class="note">켜 두면 앱을 열 때마다 가계부 화면 위에 "붙여넣기" 버튼이 보여요.</p>
        ${inboxCard()}
        <div class="card" style="margin:4px 0 8px"><h3>단축어 설정 (한 번만)</h3><div style="padding:4px 14px 12px;font-size:14px;line-height:1.7">
          1. 단축어 앱 아래 <b>자동화</b> 탭에서 <b>+</b>를 누르고 <b>메시지</b>를 고르세요.<br>
          2. <b>메시지에 포함된 내용</b>에 <b>승인</b>을 적거나, <b>보낸 사람</b>에 카드사 번호를 넣으세요. <b>즉시 실행</b>을 고르고 다음을 누르세요.<br>
          3. <b>새로운 빈 단축어</b>를 고르고 동작 세 개를 차례로 넣으세요.<br>
          &nbsp;&nbsp;① <b>텍스트</b>: 첫 줄에 <b>단축어 입력</b>(메시지 내용), 둘째 줄에 <b>---</b><br>
          &nbsp;&nbsp;② <b>텍스트 파일에 추가</b>: 파일 경로 <b>가계부문자.txt</b> (단축어 폴더), 내용은 위 텍스트<br>
          &nbsp;&nbsp;③ <b>클립보드에 복사</b>: 메시지 내용<br>
          4. 저장하면 끝이에요. 동작 이름은 iOS 버전에 따라 조금 다를 수 있어요. 검색 칸에 "추가", "클립보드"를 쳐 보세요.
        </div></div>
        <div class="card" style="margin:0 0 8px"><h3>알림 캡처로 넣기 (토스·은행 앱 알림)</h3><div style="padding:4px 14px 12px;font-size:14px;line-height:1.7">
          이체·결제 알림이 떠 있을 때 휴대폰 뒷면을 두 번 두드리면, 화면 글자를 읽어 문자처럼 담아 둬요. 글자 읽기는 휴대폰 안에서만 하고, 캡처 사진은 사진첩에 남지 않아요.<br>
          1. 단축어 앱 <b>단축어</b> 탭에서 <b>+</b>를 누르고 이름을 <b>가계부 캡처</b>로 정하세요.<br>
          2. 동작을 차례로 넣으세요.<br>
          &nbsp;&nbsp;① <b>스크린샷 찍기</b><br>
          &nbsp;&nbsp;② <b>이미지에서 텍스트 추출</b>: 입력은 스크린샷<br>
          &nbsp;&nbsp;③ <b>텍스트</b>: 첫 줄에 <b>가계부캡처</b>와 <b>현재 날짜</b>(날짜 형식은 사용자 지정 <b>yyyy-MM-dd HH:mm</b>), 둘째 줄에 <b>추출된 텍스트</b>, 셋째 줄에 <b>---</b><br>
          &nbsp;&nbsp;④ <b>텍스트 파일에 추가</b>: 파일 경로 <b>가계부문자.txt</b>, 내용은 위 텍스트<br>
          &nbsp;&nbsp;⑤ <b>클립보드에 복사</b>: 위 텍스트<br>
          &nbsp;&nbsp;⑥ (있으면 편해요) <b>알림 보기</b>: "가계부에 담았어요"<br>
          3. 설정 → 손쉬운 사용 → 터치 → <b>뒷면 탭</b> → <b>이중 탭</b>에서 <b>가계부 캡처</b>를 고르세요. 동작 버튼이 있는 아이폰은 동작 버튼에 넣어도 돼요.<br>
          4. 알림이 지나갔으면 화면 위에서 알림 센터를 내린 채로 두드려도 돼요. 여러 알림이 한 번에 읽히고, 이미 적은 알림은 알아서 빼 드려요.
        </div></div>
        <div class="card" style="margin:0 0 8px"><h3>앱 알림 자동으로 모으기 (iOS 27 이상)</h3><div style="padding:4px 14px 12px;font-size:14px;line-height:1.7">
          iOS 27부터는 카드·은행 앱 알림이 오면 단축어가 저절로 돌아요. 두드릴 필요가 없어요.<br>
          1. 단축어 앱 <b>자동화</b> 탭에서 <b>+</b>를 누르고 <b>알림</b>을 고르세요.<br>
          2. <b>앱</b>에서 토스, 현대카드처럼 결제·이체 알림을 보내는 앱을 고르세요. <b>메시지</b>에 <b>원</b>이 들어 있을 때로 걸러 두면 광고 알림이 덜 걸려요. <b>즉시 실행</b>을 고르세요.<br>
          3. <b>새로운 빈 단축어</b>에 동작을 넣으세요.<br>
          &nbsp;&nbsp;① <b>텍스트</b>: 첫 줄에 <b>가계부알림</b>과 <b>현재 날짜</b>(형식 yyyy-MM-dd HH:mm), 둘째 줄에 <b>단축어 입력</b>, 셋째 줄에 <b>---</b><br>
          &nbsp;&nbsp;② <b>텍스트 파일에 추가</b>: 파일 경로 <b>가계부문자.txt</b>, 내용은 위 텍스트<br>
          &nbsp;&nbsp;③ (고르기) <b>클립보드에 복사</b>: 넣으면 앱에서 붙여넣기 한 번으로 바로 들어가요. 그 대신 그때 복사해 둔 다른 글은 지워져요.<br>
          4. 앱을 한 번에 여러 개 고를 수 없으면 앱마다 하나씩 만드세요.<br>
          5. 처음 한 번은 알림이 온 뒤 파일 앱에서 <b>가계부문자.txt</b>를 열어 알림 글이 들어왔는지 봐 주세요. 첫 줄만 있고 내용이 비어 있으면 ①의 <b>단축어 입력</b>을 눌러 <b>본문</b>이나 <b>메시지</b> 항목으로 바꿔 보세요.<br>
          같은 결제가 문자와 알림으로 두 번 와도, 금액이 같고 10분 안이면 한 건만 넣어요.
        </div></div>
        <div class="card" style="margin:0 0 8px"><h3>쓰는 법</h3><div style="padding:4px 14px 12px;font-size:14px;line-height:1.7">
          방금 온 문자나 방금 담은 알림: 앱을 열고 위쪽 <b>붙여넣기</b>를 누르세요.<br>
          여러 개 한꺼번에: 가계부 화면 아래 말풍선 버튼 → <b>모아둔 문자 파일 불러오기</b> → iCloud Drive의 단축어 폴더에서 <b>가계부문자.txt</b>를 고르세요. 이미 적은 문자는 알아서 빼 드려요.
        </div></div>
        <p class="note">시험해 볼 것: 단축어에 <b>URL 열기</b> 동작으로 <b>webapp://${esc(host)}</b> 를 넣으면 홈 화면 앱이 바로 열릴 수도 있어요. 사파리가 열리면 그 동작은 빼 주세요. 사파리와 홈 화면 앱은 데이터를 따로 저장해서, 사파리에서 입력한 내용은 이 앱에 들어오지 않아요.</p>
      </div>`;
      body.querySelector('[data-toggle]').onclick = async () => { await store.saveSettings({ smsShortcut: !on }); draw(); };
      const repoIn = body.querySelector('[data-inbox-repo]');
      const tokIn = body.querySelector('[data-inbox-token]');
      const msg = body.querySelector('[data-inbox-msg]');
      body.querySelector('[data-inbox-save]')?.addEventListener('click', async () => {
        const conf = { repo: repoIn.value.trim().replace(/^https?:\/\/github\.com\//, '').replace(/\/+$/, ''), token: tokIn.value.trim() || inboxConf()?.token || '' };
        if (!/^[\w.-]+\/[\w.-]+$/.test(conf.repo) || !conf.token) { msg.textContent = '저장소 이름(계정/저장소)과 토큰을 넣어 주세요.'; return; }
        msg.textContent = '확인하는 중…';
        const bad = await testInbox(conf);
        if (bad) { msg.textContent = bad; return; }
        setInbox(conf);
        toast('알림 받는 곳을 연결했어요');
        draw();
      });
      body.querySelector('[data-self]')?.addEventListener('change', async (ev) => {
        const names = [...new Set(ev.target.value.split(/[,\s]+/).map((n) => n.trim()).filter((n) => n.length >= 2))];
        await store.saveSettings({ selfNames: names });
        toast('이름을 저장했어요');
      });
      body.querySelector('[data-inbox-off]')?.addEventListener('click', () => { setInbox(null); toast('연결을 끊었어요'); draw(); });
    };
    draw();
  }, { full: true });
}

const actions = {
  report: () => openReport(),
  smsSetup,
  startDay, backupEvery, recurring, storage,
  categories: () => categories(),
  assetsManage: () => assetsManage(),
  backup: () => backupNow(),
  restore: () => restore(),
  csv: () => exportCsv(),
  importLegacy: () => importLegacy(),
  reset: () => resetAll(),
};
