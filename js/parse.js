// Turning typed text and pasted bank/card text messages into draft entries.
import { parseAmount, pad2, ymd } from './util.js';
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

// An account named with its last digits, like 입출금통장(1234), tells which account a bank notification is about.
const ACCT = /([가-힣A-Za-z][가-힣A-Za-z ]{0,11}?)\s*\((\d{3,4})\)/;

function smsSignature(text) {
  const body = String(text).replace(/\[Web발신\]/g, '');
  const a = body.match(ACCT);
  if (a) return 'acct:' + a[1].replace(/\s/g, '') + a[2];
  const lines = body.split(/\n+/).map((l) => l.trim()).filter(Boolean);
  const first = lines.find((l) => /[가-힣A-Za-z]/.test(l)) || '';
  return first.replace(/[\d*,.:/\-\s]/g, '').replace(/(승인|취소|일시불|할부|출금|입금|사용|결제|원).*$/, '').slice(0, 20);
}

/** Money coming in, read from a message or notification. */
export function isIncoming(text) {
  const body = String(text || '');
  if (/취소|환불/.test(body)) return false;
  const flow = body.replace(/입출금/g, '');
  if (/님(?:이|께서)\s*[^\n]{0,30}보냈/.test(body)) return true;
  return /입금|받았|들어왔/.test(flow) && !/출금|님에게|님께\s*[^\n]{0,20}보냈/.test(flow);
}

/** Words that mark a bank transfer rather than a card payment. */
export const MOVE_WORD = /(보냈|받았|이체|송금|입금|출금|→|->)/;

/** A name from a notification ("한*용" can be masked) against the user's own names. */
export function isSelfName(name, selfNames = []) {
  const n = String(name || '').replace(/\s/g, '');
  if (!n || n.length < 2) return false;
  return selfNames.some((s) => {
    const t = String(s || '').replace(/\s/g, '');
    if (!t || t.length !== n.length) return false;
    return [...n].every((ch, i) => ch === '*' || ch === t[i]);
  });
}

/** Learn which asset each kind of message belongs to, from past entries that came from messages. */
export function learnSms(tx) {
  const m = new Map();
  const add = (text, assetId) => {
    if (!text || !assetId) return;
    const s = smsSignature(text);
    if (!s) return;
    if (!m.has(s)) m.set(s, new Map());
    const c = m.get(s);
    c.set(assetId, (c.get(assetId) || 0) + 1);
  };
  for (const e of tx) {
    if (!e.sms) continue;
    // A transfer that came from a deposit notification belongs to the account the money went into.
    if (e.type === 'transfer') {
      add(e.sms, isIncoming(e.sms) ? e.toAssetId : e.assetId);
      add(e.sms2, isIncoming(e.sms2) ? e.toAssetId : e.assetId);
    } else add(e.sms, e.assetId);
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

// ---- Notification screenshots ----
// The iPhone shortcut takes a screenshot, reads its text on the phone and passes it here.
// That text holds the status bar, app names with "지금" or "5분 전", and often several notifications.

const REL = '(?:지금|방금|\\d{1,2}\\s*분\\s*전|\\d{1,2}\\s*시간\\s*전|어제|오전\\s*\\d{1,2}:\\d{2}|오후\\s*\\d{1,2}:\\d{2})';
const TIME_ONLY = new RegExp(`^${REL}$`);
const HEAD = new RegExp(`^([^,/원\\s][^,/원]{0,23}?)\\s+(${REL})$`);
const RELATIVE = /(지금|방금|분\s*전|시간\s*전)$/;
// The shortcut's first line: "가계부캡처" or "가계부알림", optionally with the time it ran, "2026-12-16 21:01".
const SHOT_MARK = /^\s*가계부\s*(?:캡처|알림)(?:\s+(\d{4})[-.\/]\s?(\d{1,2})[-.\/]\s?(\d{1,2})\.?\s+(\d{1,2}):(\d{2}))?\s*$/m;

/** When the shortcut ran, if it wrote it down. */
function markTime(text) {
  const m = String(text || '').match(SHOT_MARK);
  if (!m || !m[1]) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]));
}
const SCREEN_NOISE = /^(\d{1,2}:\d{2}|[\d\s%.]+|5G|LTE|4G|SOS|Wi-?Fi|알림\s*센터|알림|지우기|모두\s*지우기|더\s*보기|옵션|열기|보기|닫기|읽음|답장|공유|삭제|간략히\s*보기|\d+개의?\s*알림.*|\d{1,2}월\s*\d{1,2}일.*|잠금.*|밀어서.*|손전등|카메라|.*요일)$/;
export const MONEY_WORD = /(승인|결제|입금|출금|이체|보냈|받았|송금|사용|취소|환불|충전|인출|지급|들어왔|나갔)/;
const APP_NAME = /(토스|뱅크|은행|카드|페이|pay|증권|sol|kb|신한|우리|하나|농협|nh|카카오|미래에셋|국민|삼성|현대|롯데|bc|씨티|ibk|기업|새마을|우체국|메시지|wallet|지갑)/i;
// Amounts in another currency: "USD 12.99", "12.99 USD", "$12.99", "12.99달러".
const CODES = 'USD|EUR|JPY|GBP|CNY|HKD|SGD|AUD|CAD|CHF|THB|VND|TWD|PHP|IDR|MYR|NZD';
const NUM = '(\\d{1,3}(?:,\\d{3})+(?:\\.\\d+)?|\\d+(?:\\.\\d+)?)';
const FOREIGN = new RegExp(`(?:\\b(${CODES})\\s*${NUM})|(?:${NUM}\\s*(${CODES})\\b)|(US\\$|\\$|€|£|¥)\\s*${NUM}|${NUM}\\s*(달러|엔|유로|위안|파운드)`, 'i');
const SIGN_CUR = { 'US$': 'USD', $: 'USD', '€': 'EUR', '£': 'GBP', '¥': 'JPY', 달러: 'USD', 엔: 'JPY', 유로: 'EUR', 위안: 'CNY', 파운드: 'GBP' };
export const hasForeign = (text) => FOREIGN.test(String(text || ''));
/** "USD 12.99" -> { cur: 'USD', amt: 12.99 }, or null. */
export function foreignAmount(text) {
  const m = String(text || '').match(FOREIGN);
  if (!m) return null;
  const [cur, n] = m[1] ? [m[1].toUpperCase(), m[2]] : m[4] ? [m[4].toUpperCase(), m[3]] : m[5] ? [SIGN_CUR[m[5].toUpperCase()] || SIGN_CUR[m[5]], m[6]] : [SIGN_CUR[m[8]], m[7]];
  const amt = Number(String(n).replace(/,/g, ''));
  return cur && amt > 0 ? { cur, amt } : null;
}
const HAS_WON = /(\d[\d,.]*\s*원|₩\s*\d)/;
const HAS_MONEY = { test: (t) => HAS_WON.test(t) || FOREIGN.test(t) };

/** Does this text come from a screenshot of notifications rather than a copied text message? */
export function looksLikeShot(text) {
  const t = String(text || '');
  if (SHOT_MARK.test(t)) return true;
  return t.split('\n').some((l) => {
    const x = l.trim();
    if (TIME_ONLY.test(x)) return RELATIVE.test(x);
    const h = x.match(HEAD);
    return !!h && RELATIVE.test(h[2]);
  });
}

/** "5분 전", "오후 3:12", "어제" -> { date, time }, counted back from now. */
export function whenOf(tok, now = new Date()) {
  const t = String(tok || '').replace(/\s+/g, '');
  const d = new Date(now);
  let m;
  if ((m = t.match(/^(\d+)분전$/))) d.setMinutes(d.getMinutes() - Number(m[1]));
  else if ((m = t.match(/^(\d+)시간전$/))) d.setHours(d.getHours() - Number(m[1]));
  else if (t === '어제') { d.setDate(d.getDate() - 1); return { date: ymd(d), time: null }; }
  else if ((m = t.match(/^(오전|오후)(\d{1,2}):(\d{2})$/))) {
    let h = Number(m[2]) % 12;
    if (m[1] === '오후') h += 12;
    d.setHours(h, Number(m[3]), 0, 0);
    if (d > now) d.setDate(d.getDate() - 1);
  }
  return { date: ymd(d), time: `${pad2(d.getHours())}:${pad2(d.getMinutes())}` };
}

/** Notification screenshot text -> one block per notification that names an amount. */
export function notifBlocks(text, now = new Date()) {
  // "지금" and "5분 전" count back from when the shortcut ran, not from when the text is read.
  const ran = markTime(text);
  if (ran) now = ran;
  const lines = String(text || '').replace(/\r/g, '').split('\n').map((l) => l.trim())
    .filter((l) => l && !SHOT_MARK.test(l) && !/^-{3,}$/.test(l) && !SCREEN_NOISE.test(l));
  const blocks = [];
  const base = ran ? whenOf('지금', ran) : null;
  let cur = { lines: [], at: base, head: false };
  const open = (app, tok) => {
    if (cur.lines.length) blocks.push(cur);
    cur = { lines: app ? [app] : [], at: whenOf(tok, now), head: true };
  };
  for (const l of lines) {
    const h = !HAS_WON.test(l) && l.match(HEAD);
    if (TIME_ONLY.test(l)) {
      // The app name and the time can come out as two lines.
      const last = cur.lines[cur.lines.length - 1];
      const moveApp = last && !HAS_WON.test(last) && !MONEY_WORD.test(last) && !/\d{3,}/.test(last) && last.length <= 16
        && (APP_NAME.test(last) || !HAS_WON.test(cur.lines.join('\n')));
      if (moveApp) cur.lines.pop();
      open(moveApp ? last : '', l);
    } else if (h) open(h[1].trim(), h[2]);
    else cur.lines.push(l);
  }
  if (cur.lines.length) blocks.push(cur);
  // With no headers found, fall back to blank lines and [Web발신] like a pasted message.
  const list = blocks.some((b) => b.head) ? blocks : splitMessages(lines.join('\n')).map((t) => ({ lines: t.split('\n'), at: base }));
  return list.map((b) => ({ text: b.lines.join('\n'), at: b.at }))
    .filter((b) => HAS_MONEY.test(b.text) && MONEY_WORD.test(b.text));
}

/** Any paste, text messages or screenshot text -> [{ text, at }]. */
export function readMessages(text, now = new Date()) {
  const t = String(text || '').replace(/\r/g, '').trim();
  if (!t) return [];
  const chunks = /^\s*-{3,}\s*$/m.test(t) ? t.split(/^\s*-{3,}\s*$/m).map((s) => s.trim()).filter(Boolean) : [t];
  const out = [];
  for (const c of chunks) {
    if (looksLikeShot(c)) out.push(...notifBlocks(c, now));
    else out.push(...splitMessages(c).map((m) => ({ text: m, at: null })));
  }
  return out;
}

// "홍길동님에게 보냈어요", "홍길동님이 보냈어요" -> 홍길동
function transferName(body) {
  let m = body.match(/([가-힣A-Za-z][가-힣A-Za-z0-9*·()]{0,15})\s*님\s*(?:에게|께서|께|이|으로부터|한테)/);
  if (m) return m[1];
  m = body.match(/(?:^|\n)\s*([^\n→>]{1,20}?)\s*(?:→|->|>)\s*([^\n]{1,30})/);
  if (m) {
    const mine = (s) => /^(내|나의|my)\s|통장|계좌|입출금|저축|\(\d+\)/i.test(s.trim());
    if (mine(m[2]) && !mine(m[1])) return m[1].trim();
    if (mine(m[1]) && !mine(m[2])) return m[2].trim();
  }
  m = body.match(/\|\s*([^\n|]{1,20})/);
  if (m) return m[1].trim();
  m = body.match(/([가-힣A-Za-z][^\n]{0,15}?)에서\s*[\d,]+\s*원/);
  if (m) return m[1].trim();
  return '';
}

// Messages that mention money but record no payment or transfer: ads, notices of something still to come,
// statements and tax summaries ("연금 납입내역을 안내드립니다 … 연말정산에 참고"), terms changes.
const AD = /\(광고\)|\[광고\]|무료\s*수신\s*거부|수신거부/;
const PLANNED = /(할|될|하실)\s*예정|예정(이에요|입니다|이에요|금액|일)|(납부|출금|결제|이체|자동이체)\s*예정/;
const INFO = /안내\s*(드립|드려|해\s*드립)|참고(해|하시)|연말정산|세액\s*공제|납입\s*내역|상품\s*설명서|약관|개정|이용\s*내역\s*안내|명세서|쿠폰|이벤트|자동이체\s*(신규\s*)?등록/;
// A line that plainly records money moving: "12,000원 일시불", "입금 10,000원", "12,000원 출금", "[입금] 급여 3,000,000원".
const DONE = /(승인|일시불|할부|입금|출금|이체|송금|결제|보냈|받았|사용|인출|취소)[^\n]{0,24}\d[\d,]*\s*원|\d[\d,]*\s*원[^\n]{0,8}(승인|일시불|할부|입금|출금|이체|송금|결제|보냈|받았|사용|인출|취소)/;

/**
 * A message that is not a payment or transfer: an ad, a notice of a payment still to come, or an
 * information message (statements, tax summaries, terms changes) with no line that records money moving.
 */
export function isNotice(text) {
  const t = String(text || '');
  if (AD.test(t)) return true;
  if (PLANNED.test(t) && !/승인/.test(t)) return true;
  if (INFO.test(t)) {
    // "납입금액" holds the word 입금, so a recorded-money line only counts when it isn't part of 납입.
    const lines = t.replace(/납입금액|납입액/g, '납입').split('\n');
    return !lines.some((l) => DONE.test(l));
  }
  return false;
}

/**
 * One card/bank message -> draft entry.
 * ctx: { assets, smsMap (from learnSms), learned (from learnCategories), now: Date }
 */
export function parseSms(text, ctx = {}) {
  const raw = String(text || '').trim();
  if (!raw) return null;
  const body = raw.replace(/\[Web발신\]/g, '').trim();
  if (isNotice(body)) return null;
  const lines = body.split(/\n+/).map((l) => l.trim()).filter(Boolean);

  // First amount in won that is not a running total, balance or limit.
  let amount = NaN;
  // Text read from a picture can show a comma as a dot or with a space after it.
  for (const m of body.matchAll(/(?:₩\s*)?(\d{1,3}(?:[,.]\s?\d{3})+|\d+)\s*원|₩\s*(\d{1,3}(?:[,.]\s?\d{3})+|\d+)/g)) {
    if (NOISE.test(body.slice(Math.max(0, m.index - 8), m.index))) continue;
    amount = Number((m[1] || m[2]).replace(/[,.\s]/g, ''));
    break;
  }
  // Paid in another currency: turn it into won with the day's rate. With no rate the amount stays empty to fill in.
  let foreign = null;
  if (!Number.isFinite(amount)) {
    foreign = foreignAmount(body);
    if (foreign) {
      const rate = ctx.fx?.[foreign.cur] || null;
      foreign.rate = rate;
      amount = rate ? Math.round(foreign.amt * rate) : 0;
    }
  }
  if (!Number.isFinite(amount)) {
    const m = body.match(/(\d{1,3}(?:,\d{3})+)/);
    if (m) amount = Number(m[1].replace(/,/g, ''));
  }
  if (!Number.isFinite(amount) || (amount <= 0 && !foreign)) return null;

  const cancel = /취소|환불/.test(body);
  const income = isIncoming(body);
  let type = income ? 'income' : 'expense';

  const now = ctx.now || new Date();
  const at = ctx.at || null;
  let date = at?.date || ymd(now), time = at?.time || `${pad2(now.getHours())}:${pad2(now.getMinutes())}`;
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
  if (!merchant && (/(보냈|받았|이체|송금|입금|출금|→|\|)/.test(body) || /에서\s*[\d,]+\s*원/.test(body))) merchant = transferName(body);
  if (!merchant) {
    const cand = lines.filter((l) => !NOISE.test(l) && !/\d{2,}/.test(l) && !/\*/.test(l) && !/(승인|취소|입금|출금|카드|은행|보냈|받았|이체|송금)/.test(l));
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

  // Money moved between the user's own accounts: a transfer, with the other account guessed from past transfers.
  if (!cancel && MOVE_WORD.test(body) && isSelfName(merchant, ctx.selfNames)) {
    const dir = income ? 'in' : 'out';
    const partner = ctx.partner ? ctx.partner(dir, assetId) : null;
    return { type: 'transfer', amount, date, time, content: merchant,
      assetId: dir === 'out' ? assetId : partner, toAssetId: dir === 'in' ? assetId : partner,
      categoryId: null, sms: raw, dir, shop: merchant };
  }

  let categoryId = null;
  let content = merchant;
  const known = ctx.merchants && merchant ? ctx.merchants.get(type + '|' + normKey(merchant)) : null;
  if (known) { content = known.content || merchant; categoryId = known.categoryId || null; }
  if (!categoryId && ctx.learned && content) categoryId = ctx.learned.get(type + '|' + normKey(content)) || null;

  const out = { type, amount: cancel ? -amount : amount, date, time, content, assetId, categoryId, sms: raw, dir: income ? 'in' : 'out', shop: merchant };
  if (foreign) {
    out.foreign = foreign;
    out.memo = `${foreign.cur} ${foreign.amt.toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(foreign.amt) ? 0 : 2, maximumFractionDigits: 2 })}${foreign.rate ? ` (환율 ${foreign.rate.toLocaleString('ko-KR')}원)` : ''}`;
  }
  return out;
}

/**
 * Learn what the person usually writes for each shop named in a message:
 * merchant in the message -> the description and category they chose most often.
 */
// Payment services and big marketplaces: the shop name says nothing about what was bought.
const PAY_HUB = /(네이버|naver|카카오|kakao|토스|toss|페이코|payco|쿠팡|coupang|11번가|지마켓|g마켓|gmarket|옥션|auction|ssg|위메프|티몬|스마일페이|이니시스|inicis|kg|나이스|다날|danal|페이팔|paypal|애플|apple|구글|google|아마존|amazon|알리|ali|테무|temu)/i;

export function learnMerchants(tx) {
  // Recent choices count most: people change how they file a shop over the years.
  // A shop is only trusted when its recent entries agree. Payment services like 네이버페이 or 쿠팡
  // carry many different purchases, so their last note ("부인 생일선물") must not be copied onto the next one.
  const hist = new Map();
  const list = tx.filter((e) => e.sms && (e.type === 'expense' || e.type === 'income'))
    .sort((x, y) => (x.ts || 0) - (y.ts || 0));
  for (const e of list) {
    const p = parseSms(e.sms, {});
    if (!p || !p.content) continue;
    const k = e.type + '|' + normKey(p.content);
    if (!hist.has(k)) hist.set(k, []);
    hist.get(k).push({ content: e.content || '', categoryId: e.categoryId || null });
  }
  const best = new Map();
  for (const [k, all] of hist) {
    const recent = all.slice(-5);
    const generic = PAY_HUB.test(k);
    const top = (field) => {
      const c = new Map();
      for (const r of recent) if (r[field]) c.set(r[field], (c.get(r[field]) || 0) + 1);
      const [v, n] = [...c.entries()].sort((a, b) => b[1] - a[1])[0] || [null, 0];
      return { v, share: recent.length ? n / recent.length : 0 };
    };
    const last = recent.slice(-3);
    const sameNote = !generic && (last.length >= 2 ? last.every((r) => r.content === last[0].content) : recent.length === 1);
    const cat = top('categoryId');
    // A normal shop falls back to its latest category; a payment service needs a clear habit.
    const latestCat = recent[recent.length - 1].categoryId || null;
    const categoryId = generic ? (recent.length >= 3 && cat.share >= 0.8 ? cat.v : null) : (cat.share >= 0.6 ? cat.v : latestCat);
    best.set(k, {
      content: sameNote ? last[last.length - 1].content : '',
      categoryId,
    });
  }
  return best;
}


const minutesOf = (date, time) => {
  const [y, m, d] = date.split('-').map(Number);
  const [h, mi] = String(time || '12:00').split(':').map(Number);
  return Date.UTC(y, m - 1, d, h, mi) / 60000;
};

/**
 * The same payment often comes twice: as a card text message and as the bank app's notification.
 * Finds an entry with the same kind and amount within a few minutes of this draft.
 */
export function nearSame(d, list, minutes = 10) {
  if (!d || !d.date || !d.time) return null;
  const at = minutesOf(d.date, d.time);
  for (const e of list) {
    if (!e || e.type !== d.type || Number(e.amount) !== Number(d.amount) || !e.date || !e.time) continue;
    if (Math.abs(minutesOf(e.date, e.time) - at) <= minutes) return e;
  }
  return null;
}
