// Turning typed text and pasted bank/card text messages into draft entries.
import { parseAmount, todayYmd, pad2 } from './util.js';
import { normKey } from './calc.js';

/**
 * "커피 4,000원" / "4000 커피" / "택시 1.2만" / "급여 +3,000,000"
 * -> { type, amount, content } or null
 */
export function parseQuick(text) {
  const t = String(text || '').trim();
  if (!t) return null;
  const m = t.match(/([+-]?)\s*(\d[\d,]*(?:\.\d+)?)\s*(만|천)?\s*원?/);
  if (!m) return null;
  const amount = parseAmount(m[2].replace(/,/g, '') + (m[3] || ''));
  if (!Number.isFinite(amount) || amount <= 0) return null;
  const income = m[1] === '+' || t.startsWith('+');
  const content = (t.slice(0, m.index) + ' ' + t.slice(m.index + m[0].length)).replace(/^\s*\+/, '').replace(/\s+/g, ' ').trim();
  return { type: income ? 'income' : 'expense', amount, content };
}

const NOISE = /(누적|잔액|한도|포인트|이용가능|남은|결제예정|청구)/;

function smsSignature(text) {
  const lines = String(text).replace(/\[Web발신\]/g, '').split(/\n+/).map((l) => l.trim()).filter(Boolean);
  const first = lines.find((l) => /[가-힣A-Za-z]/.test(l)) || '';
  return first.replace(/[\d*,.:/\-\s]/g, '').replace(/(승인|취소|일시불|할부|출금|입금|사용|결제|원).*$/, '').slice(0, 20);
}

/** Learn which asset each kind of message belongs to, from past entries that came from messages. */
export function learnSms(tx) {
  const m = new Map();
  for (const e of tx) {
    if (!e.sms || !e.assetId) continue;
    const s = smsSignature(e.sms);
    if (!s) continue;
    if (!m.has(s)) m.set(s, new Map());
    const c = m.get(s);
    c.set(e.assetId, (c.get(e.assetId) || 0) + 1);
  }
  const best = new Map();
  for (const [s, c] of m) best.set(s, [...c.entries()].sort((a, b) => b[1] - a[1])[0][0]);
  return best;
}

function coreName(name) {
  return normKey(name).replace(/(카드|통장|은행|계좌|체크|신용)/g, '');
}

/** Split a paste that holds several messages. */
export function splitMessages(text) {
  const t = String(text || '').replace(/\r/g, '').trim();
  if (!t) return [];
  // A line of dashes is the separator the iPhone shortcut writes between messages.
  if (/^\s*-{3,}\s*$/m.test(t)) return t.split(/^\s*-{3,}\s*$/m).map((s) => s.trim()).filter(Boolean);
  let parts = t.split(/(?=\[Web발신\])/).map((s) => s.trim()).filter(Boolean);
  if (parts.length === 1) parts = t.split(/\n\s*\n/).map((s) => s.trim()).filter(Boolean);
  return parts;
}

/**
 * One card/bank message -> draft entry.
 * ctx: { assets, smsMap (from learnSms), learned (from learnCategories), now: Date }
 */
export function parseSms(text, ctx = {}) {
  const raw = String(text || '').trim();
  if (!raw) return null;
  const body = raw.replace(/\[Web발신\]/g, '').trim();
  const lines = body.split(/\n+/).map((l) => l.trim()).filter(Boolean);

  // First amount in won that is not a running total, balance or limit.
  let amount = NaN;
  for (const m of body.matchAll(/(\d{1,3}(?:,\d{3})+|\d+)\s*원/g)) {
    if (NOISE.test(body.slice(Math.max(0, m.index - 8), m.index))) continue;
    amount = Number(m[1].replace(/,/g, ''));
    break;
  }
  if (!Number.isFinite(amount)) {
    const m = body.match(/(\d{1,3}(?:,\d{3})+)/);
    if (m) amount = Number(m[1].replace(/,/g, ''));
  }
  if (!Number.isFinite(amount) || amount <= 0) return null;

  const cancel = /취소/.test(body);
  const income = !cancel && /입금/.test(body) && !/출금/.test(body);
  const type = income ? 'income' : 'expense';

  const now = ctx.now || new Date();
  let date = todayYmd(), time = `${pad2(now.getHours())}:${pad2(now.getMinutes())}`;
  let merchant = '';
  const dm = body.match(/(\d{1,2})[/.-](\d{1,2})\s*(\d{1,2}):(\d{2})/);
  if (dm) {
    let y = now.getFullYear();
    const mo = Number(dm[1]);
    if (mo > now.getMonth() + 1) y -= 1;
    date = `${y}-${pad2(mo)}-${pad2(Number(dm[2]))}`;
    time = `${pad2(Number(dm[3]))}:${dm[4]}`;
    // The shop name usually follows the date and time, before any running total.
    let rest = body.slice(dm.index + dm[0].length).replace(/^[ \t]+/, '');
    if (rest.startsWith('\n')) rest = rest.trimStart();
    rest = rest.split('\n')[0];
    const cutAt = [rest.search(NOISE), rest.search(/\d[\d,]*\s*원/)].filter((i) => i >= 0);
    if (cutAt.length) rest = rest.slice(0, Math.min(...cutAt));
    merchant = rest.trim();
  }
  if (!merchant) {
    const cand = lines.filter((l) => !NOISE.test(l) && !/\d{2,}/.test(l) && !/\*/.test(l) && !/(승인|취소|입금|출금|카드|은행)/.test(l));
    merchant = cand[cand.length - 1] || '';
  }
  merchant = merchant.replace(/\s*(일시불|할부.*)$/, '').trim();

  let assetId = null;
  const sig = smsSignature(raw);
  if (ctx.smsMap && sig && ctx.smsMap.has(sig)) assetId = ctx.smsMap.get(sig);
  if (!assetId && ctx.assets) {
    const nb = normKey(body);
    let best = 0;
    for (const a of ctx.assets) {
      if (a.status === 'archived') continue;
      const c = coreName(a.name);
      if (c.length >= 2 && nb.includes(c) && c.length > best) { best = c.length; assetId = a.id; }
    }
  }

  let categoryId = null;
  let content = merchant;
  const known = ctx.merchants && merchant ? ctx.merchants.get(type + '|' + normKey(merchant)) : null;
  if (known) { content = known.content || merchant; categoryId = known.categoryId || null; }
  if (!categoryId && ctx.learned && content) categoryId = ctx.learned.get(type + '|' + normKey(content)) || null;

  return { type, amount: cancel ? -amount : amount, date, time, content, assetId, categoryId, sms: raw };
}

/**
 * Learn what the person usually writes for each shop named in a message:
 * merchant in the message -> the description and category they chose most often.
 */
export function learnMerchants(tx) {
  // Most recent choice wins: people change how they file a shop over the years.
  const best = new Map();
  const list = tx.filter((e) => e.sms && (e.type === 'expense' || e.type === 'income'))
    .sort((x, y) => (x.ts || 0) - (y.ts || 0));
  for (const e of list) {
    const p = parseSms(e.sms, {});
    if (!p || !p.content) continue;
    best.set(e.type + '|' + normKey(p.content), { content: e.content || '', categoryId: e.categoryId || null });
  }
  return best;
}

