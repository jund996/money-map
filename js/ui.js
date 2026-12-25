// Tiny DOM helpers: html templates, bottom sheets, toasts, icons.
import { escapeHtml } from './util.js';

export const esc = escapeHtml;

/** Build an element from an HTML string (first element child). */
export function el(html) {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
}

export function toast(msg, ms = 2200) {
  const t = el(`<div class="toast" role="status">${esc(msg)}</div>`);
  document.body.appendChild(t);
  setTimeout(() => t.remove(), ms);
}

/**
 * Open a bottom sheet. render(body, close) fills it; returns close().
 * opts: { title, full, action: { label, onClick } }
 */
export function sheet(title, render, opts = {}) {
  const bg = el(`<div class="sheet-bg"><div class="sheet ${opts.full ? 'full' : ''}" role="dialog" aria-label="${esc(title)}">
    <div class="sheet-head"><button class="btn-text ${opts.back ? 'back' : ''}" data-close>${opts.back ? `${icon.left}<span>${esc(opts.back)}</span>` : '닫기'}</button><h2>${esc(title)}</h2>
    <button class="btn-text" data-action ${opts.action ? '' : 'style="visibility:hidden"'}>${esc(opts.action?.label || '저장')}</button></div>
    <div class="sheet-body"></div></div></div>`);
  const close = () => { bg.remove(); opts.onClose?.(); };
  bg.addEventListener('click', (ev) => { if (ev.target === bg) close(); });
  bg.querySelector('[data-close]').onclick = close;
  if (opts.action) bg.querySelector('[data-action]').onclick = () => opts.action.onClick(close);
  document.body.appendChild(bg);
  render(bg.querySelector('.sheet-body'), close);
  return close;
}

export function confirmBox(message, okLabel = '확인', danger = false) {
  return new Promise((resolve) => {
    let done = false;
    const close = sheet('확인', (b, c) => {
      b.innerHTML = `<div class="form"><p class="note" style="font-size:15px;color:var(--text)">${esc(message)}</p>
        <button class="btn ${danger ? 'danger' : ''}" data-ok>${esc(okLabel)}</button>
        <button class="btn ghost" data-no>취소</button></div>`;
      b.querySelector('[data-ok]').onclick = () => { done = true; resolve(true); c(); };
      b.querySelector('[data-no]').onclick = () => c();
    }, { onClose: () => { if (!done) resolve(false); } });
    return close;
  });
}

const P = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
export const icon = {
  book: P('<path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z"/><path d="M5 17a3 3 0 0 1 3-3h11"/>'),
  chart: P('<circle cx="12" cy="12" r="8"/><path d="M12 4v8l6 4"/>'),
  target: P('<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r=".9" fill="currentColor"/>'),
  wallet: P('<rect x="3" y="6" width="18" height="13" rx="3"/><path d="M16 12h2"/><path d="M6 6V5a2 2 0 0 1 2-2h9"/>'),
  invest: P('<path d="M4 19h16"/><path d="M5 15l4-4 3 3 6-7"/><path d="M15 7h3v3"/>'),
  more: P('<circle cx="5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="19" cy="12" r="1.2"/>'),
  left: P('<path d="M15 5l-7 7 7 7"/>'),
  down: P('<path d="M6 9l6 6 6-6"/>'),
  right: P('<path d="M9 5l7 7-7 7"/>'),
  search: P('<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4-4"/>'),
  msg: P('<path d="M4 5h16v11H9l-5 4z"/><path d="M8 10h8"/>'),
  star: P('<path d="M12 4l2.4 5 5.6.7-4.1 3.8 1 5.5L12 16.4 7.1 19l1-5.5L4 9.7 9.6 9z"/>'),
  filter: P('<path d="M4 6h16M7 12h10M10 18h4"/>'),
};
