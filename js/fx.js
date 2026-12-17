// Exchange rates for card payments made in another currency.
// Rates are won per one unit, from the ECB reference rates (frankfurter.dev), kept for a day.
const KEY = 'fxRates';
const URL = 'https://api.frankfurter.dev/v1/latest?base=KRW';

/** { USD: 1452.1, ... } won per unit, or {} when never fetched. */
export function fxRates() {
  try { return JSON.parse(localStorage.getItem(KEY) || '{}').rates || {}; } catch { return {}; }
}

/** Fetch new rates when the saved ones are older than 12 hours. Never throws. */
export async function refreshFx(force = false) {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || '{}');
    if (!force && saved.at && Date.now() - saved.at < 12 * 3600e3) return saved.rates || {};
    const r = await fetch(URL, { cache: 'no-store' });
    if (!r.ok) return saved.rates || {};
    const j = await r.json();
    const rates = {};
    for (const [k, v] of Object.entries(j.rates || {})) if (v > 0) rates[k] = Math.round((1 / v) * 100) / 100;
    localStorage.setItem(KEY, JSON.stringify({ at: Date.now(), date: j.date, rates }));
    return rates;
  } catch { return fxRates(); }
}
