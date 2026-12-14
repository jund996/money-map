// Full backup (JSON) and spreadsheet export (CSV). The JSON file restores everything.

export const BACKUP_KIND = 'gagyebu-backup';
export const BACKUP_VERSION = 1;

export function makeBackup(snap) {
  return {
    kind: BACKUP_KIND,
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    counts: { tx: snap.tx.length, assets: snap.assets.length, categories: snap.categories.length },
    data: snap,
  };
}

export function readBackup(text) {
  let obj;
  try { obj = JSON.parse(text); } catch { throw new Error('백업 파일을 읽을 수 없어요.'); }
  if (obj?.kind !== BACKUP_KIND || !obj.data) throw new Error('이 앱의 백업 파일이 아니에요.');
  if (obj.version > BACKUP_VERSION) throw new Error('더 새로운 버전의 앱에서 만든 백업이에요. 앱을 새로고침한 뒤 다시 해 주세요.');
  const d = obj.data;
  for (const k of ['tx', 'assets', 'groups', 'categories']) if (!Array.isArray(d[k])) throw new Error('백업 파일 일부가 비어 있어요.');
  return { tags: [], recurring: [], budgets: [], settings: {}, ...d };
}

const TYPE_KO = { income: '수입', expense: '지출', transfer: '이체', adjust: '잔액수정' };

function csvCell(v) {
  const s = String(v ?? '');
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** CSV with a BOM so Excel opens Korean text correctly. */
export function makeCsv(tx, names) {
  const head = ['날짜', '시간', '구분', '자산', '받는자산', '분류', '내용', '금액', '메모'];
  const rows = [...tx].sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')))
    .map((e) => [
      e.date, e.time || '', TYPE_KO[e.type] || e.type, names.asset(e.assetId),
      e.type === 'transfer' ? names.asset(e.toAssetId) : '',
      e.type === 'income' || e.type === 'expense' ? names.cat(e.categoryId) : '',
      e.content || '', Math.round(e.amount * 100) / 100, e.memo || '',
    ]);
  return '﻿' + [head, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n');
}
