// Weekend-gap backtest. For every US session and token:
//   signal time = end of the 8:00-9:00 ET pre-market hour; d = token price (Coingecko pool close) / stock pre-market close - 1
//   dAdj = d - median(d of the previous 20 sessions of the same token)  (xStocks carry a dividend multiplier -> constant premium)
//   trade = buy the token at the signal price, sell 3 hours later (about 2 h after the 9:30 open); net of a round-trip cost.
// Rules were FROZEN on 4 Dec 2026 from research on a different data source (Jupiter candles), before this code existed:
//   A: after a market break of >= 2 days (weekend/holiday) and d <= -1.0%
//   B: after a market break of >= 2 days and dAdj <= -1.5%
// Controls: the same rules on ordinary overnight sessions; all post-break sessions (random-entry background).
// Time split: first 60% of signal times = early, last 40% = late (two halves reported separately).
import { getUniverse } from './universe.js';
import { poolHourly } from './history.js';
import { stockHourly } from './reference.js';

export const RULES = {
  A: { label: 'Weekend, raw discount >= 1.0%', test: (e) => e.gapDays >= 2 && e.d <= -0.01 },
  B: { label: 'Weekend, dividend-adjusted discount >= 1.5%', test: (e) => e.gapDays >= 2 && e.dAdj != null && e.dAdj <= -0.015 },
};
export const COSTS = [0.003, 0.006, 0.01];
const HOLD_H = 3;

const median = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
export function stats(rets) {
  if (!rets.length) return { n: 0 };
  const s = [...rets].sort((a, b) => a - b);
  const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
  const sd = Math.sqrt(rets.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, rets.length - 1));
  const no3 = s.slice(0, Math.max(0, s.length - 3));
  return { n: rets.length, mean, median: median(rets), winRate: rets.filter((x) => x > 0).length / rets.length, worst: s[0], best: s[s.length - 1], sd,
    meanWithoutTop3: no3.length ? no3.reduce((a, b) => a + b, 0) / no3.length : null, se: sd / Math.sqrt(rets.length) };
}

/** Build every (token, session) event with gross 3-hour return. */
export async function buildEvents(universe, { log = () => {} } = {}) {
  const events = [];
  for (const t of universe) {
    const st = await stockHourly(t.ticker);
    if (!st) { log(`${t.symbol}: no reference prices for ${t.ticker}`); continue; }
    const px = await poolHourly(t.pool);
    const hist = [];
    let n = 0;
    for (const s of st.sessions) {
      if (!s.preEnd || s.gapDays == null) continue;
      const entry = px.get(s.preEnd), exit = px.get(s.preEnd + HOLD_H * 3600);
      if (!entry || !exit) continue;
      const d = entry / s.preClose - 1;
      const prev = hist.slice(-20);
      const dAdj = prev.length >= 10 ? d - median(prev) : null;
      hist.push(d);
      events.push({ symbol: t.symbol, ticker: t.ticker, day: s.day, t: s.preEnd, gapDays: s.gapDays, stock: s.preClose, entry, exit, d, dAdj, gross: exit / entry - 1 });
      n++;
    }
    log(`${t.symbol.padEnd(7)} ${t.ticker.padEnd(6)} hours ${String(px.size).padStart(5)} sessions with a signal ${n}`);
  }
  return events.sort((a, b) => a.t - b.t);
}

/** Summaries per rule, per period and per cost, plus controls and an equity curve for the main rule. */
export function summarize(events) {
  const ts = events.map((e) => e.t).sort((a, b) => a - b);
  const cut = ts[Math.floor(ts.length * 0.6)], cut2 = ts[Math.floor(ts.length * 0.8)];
  const period = (e) => (e.t < cut ? 'early' : e.t < cut2 ? 'late-1' : 'late-2');
  const out = { from: ts[0], to: ts[ts.length - 1], splitAt: [cut, cut2], tokens: [...new Set(events.map((e) => e.symbol))].length, sessions: events.length, rules: {}, controls: {} };
  for (const [k, r] of Object.entries(RULES)) {
    const sel = events.filter(r.test);
    out.rules[k] = { label: r.label, byCost: {} };
    for (const c of COSTS) {
      const row = {};
      for (const p of ['all', 'early', 'late-1', 'late-2']) row[p] = stats(sel.filter((e) => p === 'all' || period(e) === p).map((e) => e.gross - c));
      out.rules[k].byCost[c] = row;
    }
    // control: same threshold on ordinary overnight sessions
    const ctrl = events.filter((e) => e.gapDays === 1 && (k === 'A' ? e.d <= -0.01 : e.dAdj != null && e.dAdj <= -0.015));
    out.controls[`${k}-overnight`] = stats(ctrl.map((e) => e.gross - 0.006));
  }
  out.controls['all-post-break-sessions'] = stats(events.filter((e) => e.gapDays >= 2).map((e) => e.gross - 0.006));
  let eq = 1; out.equityB = events.filter(RULES.B.test).map((e) => { eq *= 1 + (e.gross - 0.006) * 0.1; return { t: e.t, eq, symbol: e.symbol, r: e.gross - 0.006 }; });
  return out;
}

export async function runBacktest({ category = 'xstocks-ecosystem', minLiquidityUsd = 100_000, log = console.error } = {}) {
  const universe = await getUniverse({ category, minLiquidityUsd });
  if (!universe.length) throw new Error(`no tokens in ${category} with a stablecoin pool >= $${minLiquidityUsd}`);
  const events = await buildEvents(universe, { log });
  return { category, generatedAt: new Date().toISOString(), universe, events, summary: summarize(events) };
}
