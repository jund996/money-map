// 연금 세액공제 한도: how much of this year's 연금저축 and IRP contributions counts for the tax credit.
// Limits (국세청): 연금저축 up to 6,000,000원 a year, 연금저축 and 퇴직연금(IRP) together up to 9,000,000원.
// Credit rate: 15% with 총급여 5,500만원 or less (종합소득 4,500만원 or less), else 12%; 지방소득세 adds a tenth (16.5% / 13.2%).
// What was paid comes from Mirae's own 연금납입내역 message (kept in the investment data by the inbox job),
// plus money the inbox job saw paid in for buys after that message's date.

export const SAVING_MAX = 6_000_000;
export const TOTAL_MAX = 9_000_000;
export const RATES = { low: 0.165, high: 0.132 };

/** Which pension kind an investment account is: 'saving' (연금저축), 'irp', or null (DC and the rest don't count here). */
export function pensionKind(a) {
  const t = `${a?.kind || ''} ${a?.name || ''}`;
  if (/연금저축/.test(t)) return 'saving';
  if (/IRP|개인형\s*퇴직/i.test(t)) return 'irp';
  return null;
}

/**
 * This year's pension contributions and what is left of the limit.
 * Returns null when nothing is known for the year.
 */
export function pensionStatus(invest, today) {
  const year = today.slice(0, 4);
  const msg = invest?.pension?.[year] || null;
  const contrib = invest?.contrib?.[year] || {};
  let saving = msg ? Number(msg.saving) || 0 : 0;
  let irp = msg ? Number(msg.irp) || 0 : 0;
  let after = 0;
  let any = !!msg;
  for (const a of invest?.accounts || []) {
    if ((a.owner || 'me') !== 'me') continue;
    const k = pensionKind(a);
    if (!k) continue;
    for (const [day, amt] of Object.entries(contrib[a.id] || {})) {
      if (msg && day <= msg.asOf) continue;
      any = true;
      after += Number(amt) || 0;
      if (k === 'saving') saving += Number(amt) || 0; else irp += Number(amt) || 0;
    }
  }
  if (!any) return null;
  const savingCounted = Math.min(saving, SAVING_MAX);
  const counted = Math.min(savingCounted + irp, TOTAL_MAX);
  const left = TOTAL_MAX - counted;
  // More 연금저축 only helps while it is under its own limit; IRP fills the rest.
  const leftSaving = Math.min(Math.max(0, SAVING_MAX - saving), left);
  const deadline = `${year}-12-31`;
  const daysLeft = Math.max(0, Math.round((Date.parse(deadline) - Date.parse(today)) / 86400000));
  return {
    year, saving, irp, paid: saving + irp, counted, left, leftSaving,
    over: saving + irp - counted, asOf: msg?.asOf || null, after, deadline, daysLeft,
    credit: { low: Math.round(counted * RATES.low), high: Math.round(counted * RATES.high) },
    more: { low: Math.round(left * RATES.low), high: Math.round(left * RATES.high) },
  };
}
