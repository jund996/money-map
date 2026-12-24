// Notification inbox: the iPhone Shortcut posts each card/bank notification as an issue
// in the user's own private GitHub repository, and the app reads the open ones when it opens.
// The token stays in this phone's local storage only. It is never part of the backup or the repo.
import { pad2, ymd } from './util.js';

const KEY = 'moneyInbox';

export function inboxConf() {
  try {
    const c = JSON.parse(localStorage.getItem(KEY) || 'null');
    return c && c.repo && c.token ? c : null;
  } catch { return null; }
}

export function setInbox(conf) {
  if (conf) localStorage.setItem(KEY, JSON.stringify({ repo: conf.repo, token: conf.token }));
  else localStorage.removeItem(KEY);
}

/** Owner guessed from the app's own address, so the repository field can start filled in. */
export function defaultRepo(host = location.host) {
  const m = /^([a-z0-9-]+)\.github\.io$/i.exec(host || '');
  return m ? `${m[1]}/money-inbox` : '';
}

function api(conf, path, init = {}) {
  const headers = {
    Authorization: `Bearer ${conf.token}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  if (init.body) headers['Content-Type'] = 'application/json';
  return fetch(`https://api.github.com/repos/${conf.repo}${path}`, { ...init, headers, cache: 'no-store' });
}

export class InboxError extends Error {
  constructor(status) { super(`inbox ${status}`); this.status = status; }
}

/** One issue as the text the message reader takes: a marker line with the time it arrived, then the notification. */
export function issueText(issue) {
  const d = new Date(issue.created_at);
  const mark = `가계부알림 ${ymd(d)} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  const title = String(issue.title || '').trim();
  const parts = [];
  if (title && !/^가계부/.test(title)) parts.push(title);
  if (issue.body) parts.push(String(issue.body).trim());
  return `${mark}\n${parts.join('\n')}\n---`;
}

// Stock trade notifications (체결) and picks made on the 자산 tab are read by the inbox's own job,
// which updates the investment holdings. They are not money spent, so the ledger leaves them alone and open.
export const PICK_TITLE = '가계부투자선택';
export function isTradeIssue(i) {
  if ((i.labels || []).some((l) => /^money-/.test(l.name || l))) return true;
  if (i.title === PICK_TITLE) return true;
  const t = `${i.title || ''}\n${i.body || ''}`;
  return /체결/.test(t) && /(매수|매도)/.test(t) && /(체결수량|체결금액|\d\s*주)/.test(t);
}

/** Open notifications, oldest first. */
export async function fetchInbox(conf) {
  const res = await api(conf, '/issues?state=open&per_page=100&sort=created&direction=asc');
  if (!res.ok) throw new InboxError(res.status);
  const list = (await res.json()).filter((i) => !i.pull_request && !isTradeIssue(i));
  return list.map((i) => ({ number: i.number, text: issueText(i), at: Date.parse(i.created_at) || 0 }));
}

/** Mark notifications as read by closing their issues. */
export async function closeIssues(conf, numbers) {
  for (const n of numbers) {
    try {
      await api(conf, `/issues/${n}`, { method: 'PATCH', body: JSON.stringify({ state: 'closed', state_reason: 'completed' }) });
    } catch { /* try again next open */ }
  }
}

/** Checks the repository and token. Returns '' when fine, or a short Korean reason. */
export async function testInbox(conf) {
  try {
    const res = await api(conf, '/issues?state=open&per_page=1');
    if (res.ok) return '';
    if (res.status === 401) return '토큰이 맞지 않거나 기한이 지났어요.';
    if (res.status === 404 || res.status === 403) return '저장소를 찾지 못했어요. 이름과 토큰의 저장소 권한을 봐 주세요.';
    return `GitHub가 ${res.status} 오류를 보냈어요.`;
  } catch {
    return '인터넷에 연결되지 않았어요.';
  }
}

/** Tells the inbox's job which account a 체결 belongs to (asked once per account). */
export async function sendPick(conf, id, acc) {
  const res = await api(conf, '/issues', { method: 'POST', body: JSON.stringify({ title: PICK_TITLE, body: JSON.stringify({ id, acc }) }) });
  return res.ok;
}
