// Reads a backup file from the old iPhone ledger app (a Core Data SQLite file, *.mmbak)
// and turns it into this app's data model. Pure: give it an open sql.js Database.
//
// What we learned from the real file (see README "가져오기"):
//  - ZINOUTCOME holds every entry. ZDO_TYPE: 0 income, 1 expense, 3 transfer out, 4 transfer in,
//    7 balance adjust (+), 8 balance adjust (-). ZISDEL=1 means deleted.
//  - ZDATE is seconds since 2001-01-01 UTC. Entries are shown in Korea time (UTC+9).
//  - A transfer is two rows (3 and 4) that share ZTXUIDTRANS.
//  - ZASSET.ZISDEL: 0 shown, 3 hidden but still counted in totals, 1 deleted (old history only).

const APPLE_EPOCH = 978307200; // seconds from 1970 to 2001-01-01 UTC
const KST_MS = 9 * 3600 * 1000;

function rows(db, sql) {
  const res = db.exec(sql);
  if (!res.length) return [];
  const { columns, values } = res[0];
  return values.map((v) => Object.fromEntries(columns.map((c, i) => [c, v[i]])));
}

function hasTable(db, name) {
  return rows(db, `select name from sqlite_master where type='table' and name='${name}'`).length > 0;
}

function toKst(appleSeconds) {
  const d = new Date((Number(appleSeconds) + APPLE_EPOCH) * 1000 + KST_MS);
  const p = (n) => String(n).padStart(2, '0');
  return {
    date: `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}`,
    time: `${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`,
    ts: (Number(appleSeconds) + APPLE_EPOCH) * 1000,
  };
}

function dayNum(s) {
  const m = String(s ?? '').match(/(\d{1,2})/);
  return m ? Number(m[1]) : null;
}

export function isLegacyBackup(db) {
  return hasTable(db, 'ZINOUTCOME') && hasTable(db, 'ZASSET') && hasTable(db, 'ZCATEGORY');
}

export function convertLegacy(db) {
  if (!isLegacyBackup(db)) throw new Error('가계부 백업 파일 형식이 아니에요.');

  // ZASSETGROUP.ZSTATUS 2 marks a card group.
  const groups = rows(db, 'select ZUID, ZASSETGROUPNAME, ZORDER, ZSTATUS from ZASSETGROUP where ifnull(ZISDEL,0)<>1')
    .map((g) => ({ id: 'g-' + g.ZUID, name: g.ZASSETGROUPNAME || '기타', order: g.ZORDER ?? 0, ...(Number(g.ZSTATUS) === 2 ? { kind: 'card' } : {}) }));
  const groupIds = new Set(groups.map((g) => g.id));

  const statusOf = { 0: 'active', 3: 'hidden', 1: 'archived' };
  const assetRows = rows(db, `select ZUID, ZNICNAME, ZGROUPUID, ZORDER, ifnull(ZISDEL,0) as DEL, ZMEMO,
      ZCARD_DAYFIN, ZCARD_DAYPAY, ZCARDASSETUID from ZASSET`);
  const assets = assetRows.map((a) => {
    const asset = {
      id: 'a-' + a.ZUID,
      name: a.ZNICNAME || '이름 없음',
      groupId: groupIds.has('g-' + a.ZGROUPUID) ? 'g-' + a.ZGROUPUID : null,
      order: a.ZORDER ?? 0,
      status: statusOf[a.DEL] ?? 'archived',
      memo: a.ZMEMO || '',
      legacyUid: a.ZUID,
    };
    if (a.ZCARD_DAYPAY) {
      asset.card = {
        payDay: dayNum(a.ZCARD_DAYPAY),
        closeDay: dayNum(a.ZCARD_DAYFIN),
        linkedAssetId: a.ZCARDASSETUID ? 'a-' + a.ZCARDASSETUID : null,
        legacyPay: a.ZCARD_DAYPAY,
        legacyFin: a.ZCARD_DAYFIN,
      };
    }
    return asset;
  });
  const assetIds = new Set(assets.map((a) => a.id));
  if (assets.some((a) => !a.groupId)) {
    const g = { id: 'g-etc', name: '기타', order: 999 };
    groups.push(g);
    for (const a of assets) if (!a.groupId) a.groupId = g.id;
  }

  const categories = rows(db, 'select ZUID, ZNAME, ZDOTYPE, ZORDER, ZPUID from ZCATEGORY where ifnull(ZISDEL,0)<>1')
    .map((c) => ({
      id: 'c-' + c.ZUID,
      type: Number(c.ZDOTYPE) === 0 ? 'income' : 'expense',
      name: c.ZNAME || '이름 없음',
      order: c.ZORDER ?? 0,
      parentId: c.ZPUID ? 'c-' + c.ZPUID : null,
      legacyUid: c.ZUID,
    }));
  const catIds = new Set(categories.map((c) => c.id));
  const uncategorized = {};
  const needUncat = (type) => {
    if (!uncategorized[type]) {
      const c = { id: `c-uncat-${type}`, type, name: '미분류', order: 9999, parentId: null };
      categories.push(c);
      catIds.add(c.id);
      uncategorized[type] = c.id;
    }
    return uncategorized[type];
  };

  const tags = hasTable(db, 'ZTAG')
    ? rows(db, 'select ZUID, ZNAME from ZTAG where ifnull(ZISDEL,0)<>1').map((t) => ({ id: 'tag-' + t.ZUID, name: t.ZNAME }))
    : [];

  const txRows = rows(db, `select ZUID, ZDO_TYPE, ZDATE, ZAMOUNT, ZASSETUID, ZTOASSETUID, ZCATEGORYUID,
      ZCONTENT, ZMEMO, ZSMSORIGINE, ZTXUIDTRANS, ZCARDDIVIDEMONTH
      from ZINOUTCOME where ifnull(ZISDEL,0)<>1 order by ZDATE`);

  const report = {
    deletedSkipped: rows(db, 'select count(*) as n from ZINOUTCOME where ZISDEL=1')[0].n,
    uncategorized: 0, unpairedTransfers: 0, unknownAsset: 0, renamedCategory: 0,
  };

  const tx = [];
  const transferIn = new Map(); // ZTXUIDTRANS -> row(type 4)
  for (const r of txRows) if (r.ZDO_TYPE === '4' && r.ZTXUIDTRANS) transferIn.set(r.ZTXUIDTRANS, r);
  const usedIn = new Set();

  const base = (r) => {
    const t = toKst(r.ZDATE);
    const e = {
      id: 't-' + r.ZUID,
      date: t.date, time: t.time, ts: t.ts,
      amount: Number(r.ZAMOUNT) || 0,
      assetId: 'a-' + r.ZASSETUID,
      content: r.ZCONTENT || '',
      memo: r.ZMEMO || '',
      legacyUid: r.ZUID,
    };
    if (r.ZSMSORIGINE) e.sms = r.ZSMSORIGINE;
    if (r.ZCARDDIVIDEMONTH && !['0', ''].includes(String(r.ZCARDDIVIDEMONTH))) e.legacyInstallment = String(r.ZCARDDIVIDEMONTH);
    if (!assetIds.has(e.assetId)) report.unknownAsset++;
    return e;
  };

  for (const r of txRows) {
    const t = r.ZDO_TYPE;
    if (t === '0' || t === '1') {
      const e = base(r);
      e.type = t === '0' ? 'income' : 'expense';
      const cid = 'c-' + r.ZCATEGORYUID;
      if (catIds.has(cid) && !cid.startsWith('c-uncat')) e.categoryId = cid;
      else { e.categoryId = needUncat(e.type); report.uncategorized++; }
      tx.push(e);
    } else if (t === '7' || t === '8') {
      const e = base(r);
      e.type = 'adjust';
      e.amount = (t === '7' ? 1 : -1) * e.amount; // keep the stored sign: it matches the old app's balances
      if (!e.content) e.content = '잔액 수정';
      tx.push(e);
    } else if (t === '3') {
      const e = base(r);
      e.type = 'transfer';
      const inRow = r.ZTXUIDTRANS ? transferIn.get(r.ZTXUIDTRANS) : null;
      if (inRow) { e.toAssetId = 'a-' + inRow.ZASSETUID; usedIn.add(inRow.ZUID); }
      else if (r.ZTOASSETUID) { e.toAssetId = 'a-' + r.ZTOASSETUID; report.unpairedTransfers++; }
      else { e.toAssetId = null; report.unpairedTransfers++; }
      tx.push(e);
    }
  }
  // Transfer-in rows without a matching out row: keep them as transfers into the asset.
  for (const r of txRows) {
    if (r.ZDO_TYPE === '4' && !usedIn.has(r.ZUID)) {
      const e = base(r);
      e.type = 'transfer';
      e.toAssetId = e.assetId;
      e.assetId = r.ZTOASSETUID ? 'a-' + r.ZTOASSETUID : null;
      report.unpairedTransfers++;
      tx.push(e);
    }
  }

  tx.sort((a, b) => a.ts - b.ts);
  report.count = tx.length;
  report.byType = tx.reduce((m, e) => ((m[e.type] = (m[e.type] || 0) + 1), m), {});
  report.firstDate = tx.length ? tx[0].date : null;
  report.lastDate = tx.length ? tx[tx.length - 1].date : null;
  report.assets = assets.length;
  report.assetsByStatus = assets.reduce((m, a) => ((m[a.status] = (m[a.status] || 0) + 1), m), {});
  report.categories = categories.length;
  report.groups = groups.length;
  report.withMemo = tx.filter((e) => e.memo).length;
  report.withSms = tx.filter((e) => e.sms).length;

  return { groups, assets, categories, tags, tx, report };
}
