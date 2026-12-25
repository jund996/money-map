// Well-known ETFs listed in Korea that can be bought in 연금저축, IRP and 퇴직연금 DC, by kind of 자산 배분.
// 총보수 (연, %) as published: 금융투자협회 공시 2026-11-30 (via TMS ETF Radar), 매일신문 2026-03-06 (ETF체크),
// 삼성자산운용 2026-11-05, 미래에셋 TIGER 연금 page. Fees change, so the app shows the date with them.
// safe: counts as 안전자산 in DC·IRP (bond, cash-like, 채권혼합), so it is outside the 70% 위험자산 limit.
// stock: the share that is stocks (for 채권혼합 about half). index: products that follow the same thing share an index key.

export const FEES_AS_OF = '2026-12';

export const ETFS = [
  // 국내주식
  { code: '148020', name: 'RISE 200', kind: 'kr', fee: 0.017, index: 'kospi200' },
  { code: '105190', name: 'ACE 200', kind: 'kr', fee: 0.017, index: 'kospi200' },
  { code: '102110', name: 'TIGER 200', kind: 'kr', fee: 0.05, index: 'kospi200' },
  { code: '069500', name: 'KODEX 200', kind: 'kr', fee: 0.15, index: 'kospi200' },
  { code: '091230', name: 'TIGER 반도체', kind: 'kr', fee: 0.46, index: 'kr-semis', theme: true },
  // 미국주식
  { code: '360200', name: 'ACE 미국S&P500', kind: 'us', fee: 0.0047, index: 'sp500' },
  { code: '379780', name: 'RISE 미국S&P500', kind: 'us', fee: 0.0047, index: 'sp500' },
  { code: '379800', name: 'KODEX 미국S&P500', kind: 'us', fee: 0.0062, index: 'sp500' },
  { code: '360750', name: 'TIGER 미국S&P500', kind: 'us', fee: 0.0068, index: 'sp500' },
  { code: '379810', name: 'KODEX 미국나스닥100', kind: 'us', fee: 0.0062, index: 'nasdaq100' },
  { code: '426030', name: 'TIME 미국나스닥100액티브', kind: 'us', fee: 0.8, index: 'nasdaq100', active: true },
  { code: '446720', name: 'SOL 미국배당다우존스', kind: 'us', fee: 0.01, index: 'us-div' },
  // 기타 해외주식
  { code: '251350', name: 'KODEX MSCI선진국', kind: 'world', fee: 0.3, index: 'msci-world', note: 'MSCI World라 약 70%는 미국 주식이에요' },
  // 채권
  { code: '365780', name: 'ACE 국고채10년', kind: 'bond', fee: 0.02, safe: true, index: 'ktb10' },
  { code: '273130', name: 'KODEX 종합채권(AA-이상)액티브', kind: 'bond', fee: 0.045, safe: true, index: 'kr-agg' },
  { code: '114820', name: 'TIGER 국채3년', kind: 'bond', safe: true, index: 'ktb3' },
  { code: '329750', name: 'TIGER 미국달러단기채권액티브', kind: 'bond', fee: 0.3, safe: true, index: 'usd-short', note: '달러 자산이라 환율에 따라 움직여요' },
  // 현금성
  { code: '475630', name: 'TIGER CD1년금리액티브(합성)', kind: 'cash', fee: 0.0098, safe: true, index: 'cd' },
  { code: '449170', name: 'TIGER KOFR금리액티브(합성)', kind: 'cash', safe: true, index: 'kofr' },
  // 채권혼합: about half stocks, but 안전자산 in DC·IRP
  { code: '438080', name: 'ACE 미국S&P500미국채혼합50액티브', kind: 'mix', mix: 'us', stock: 0.5, fee: 0.15, safe: true, index: 'sp500-mix' },
  { code: '490490', name: 'SOL 미국배당미국채혼합50', kind: 'mix', mix: 'us', stock: 0.5, fee: 0.15, safe: true, index: 'us-div-mix' },
  { code: '0104H0', name: 'KoAct 미국나스닥채권혼합50액티브', kind: 'mix', mix: 'us', stock: 0.5, fee: 0.25, safe: true, index: 'nasdaq-mix', active: true },
  { code: '0261H0', name: 'KODEX 미국나스닥100미국채혼합50', kind: 'mix', mix: 'us', stock: 0.5, fee: 0.25, safe: true, index: 'nasdaq-mix' },
  { code: '329650', name: 'KODEX TRF3070', kind: 'mix', mix: 'world', stock: 0.3, fee: 0.24, safe: true, index: 'trf3070' },
];

const byCode = new Map(ETFS.map((e) => [e.code, e]));
export const etfOf = (code) => byCode.get(String(code || '').replace(/^A/, '')) || null;

/** The cheapest plain index ETF for a kind (no themes, no active funds), and one or two more like it. */
export function picksFor(kind, n = 3) {
  return ETFS.filter((e) => e.kind === kind && !e.theme && !e.active).sort((a, b) => (a.fee ?? 9) - (b.fee ?? 9)).slice(0, n);
}

/** A cheaper ETF that follows the same index as a held one, when the fee gap is at least 0.1%p a year. */
export function cheaperTwin(code) {
  const e = etfOf(code);
  if (!e || e.fee == null) return null;
  const best = ETFS.filter((x) => x.index === e.index && x.code !== e.code && x.fee != null).sort((a, b) => a.fee - b.fee)[0];
  return best && e.fee - best.fee >= 0.1 ? best : null;
}
