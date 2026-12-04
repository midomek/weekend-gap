// Live gap per token:
//   screenGap     = Coingecko onchain token price / stock price (incl. pre/post market) - 1
//   execGap       = price you would actually pay (Jupiter quote for SIZE USDC -> token) / stock price - 1
//   adjGap        = execGap - typical premium of this token (median gap of its last 20 sessions, from the backtest file)
// plus the market state (pre-market after a break = the window where the frozen rule may fire).
import fs from 'node:fs';
import { get } from './cg.js';
import { stockNow, stockHourly, nyTime } from './reference.js';

const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
export const SIZE_USDC = 200;

async function jupQuote(outputMint, decimals) {
  try {
    const r = await fetch(`https://lite-api.jup.ag/swap/v1/quote?inputMint=${USDC}&outputMint=${outputMint}&amount=${SIZE_USDC * 1e6}&slippageBps=100`);
    if (!r.ok) return null;
    const q = await r.json();
    if (!q.outAmount) return null;
    return { price: SIZE_USDC / (Number(q.outAmount) / 10 ** decimals), impactPct: Number(q.priceImpactPct) * 100, route: q.routePlan?.map((x) => x.swapInfo?.label).join(' > ') };
  } catch { return null; }
}

/** Market state from the reference calendar: 'pre-market after break' | 'pre-market' | 'regular' | 'closed'. */
export async function marketState() {
  const now = Math.floor(Date.now() / 1000); const t = nyTime(now); const mins = t.h * 60 + t.m;
  const spy = await stockHourly('SPY');
  const last = spy?.sessions?.filter((s) => s.day < t.day).pop();
  const weekday = !['Sat', 'Sun'].includes(t.wd);
  const gapDays = last ? Math.round((Date.parse(t.day) - Date.parse(last.day)) / 86_400_000) : null;
  let state = 'closed';
  if (weekday && mins >= 240 && mins < 570) state = gapDays >= 2 ? 'pre-market after break' : 'pre-market';
  else if (weekday && mins >= 570 && mins < 960) state = 'regular';
  return { nyTime: `${t.day} ${String(t.h).padStart(2, '0')}:${String(t.m).padStart(2, '0')} ET`, state, gapDays, signalWindow: state === 'pre-market after break' && t.h === 9 && t.m < 30 };
}

export async function liveGaps(universe, { backtestFile = 'data/backtest-xstocks-ecosystem.json' } = {}) {
  let typical = {};
  try {
    const bt = JSON.parse(fs.readFileSync(backtestFile, 'utf8'));
    const by = {}; for (const e of bt.events) (by[e.symbol] ||= []).push(e.d);
    for (const [s, a] of Object.entries(by)) { const l = a.slice(-20).sort((x, y) => x - y); typical[s] = l[Math.floor(l.length / 2)]; }
  } catch { /* no backtest yet -> no adjustment */ }
  const addrs = universe.map((t) => t.mint);
  const prices = {};
  for (let i = 0; i < addrs.length; i += 30) {
    const j = await get(`/onchain/simple/networks/solana/token_price/${addrs.slice(i, i + 30).join(',')}`, {}, 60_000);
    Object.assign(prices, j?.data?.attributes?.token_prices || {});
  }
  const rows = [];
  for (const t of universe) {
    const s = await stockNow(t.ticker);
    const cg = Number(prices[t.mint] || prices[t.mint.toLowerCase()]) || null;
    const q = await jupQuote(t.mint, t.decimals ?? 8);
    const screenGap = cg && s ? cg / s.price - 1 : null;
    const execGap = q && s ? q.price / s.price - 1 : null;
    const typ = typical[t.symbol] ?? null;
    rows.push({ symbol: t.symbol, ticker: t.ticker, mint: t.mint, decimals: t.decimals ?? 8, stock: s?.price ?? null, stockAt: s?.at ?? null, cgPrice: cg, execPrice: q?.price ?? null,
      impactPct: q?.impactPct ?? null, route: q?.route ?? null, screenGap, execGap, typicalGap: typ, adjGap: execGap != null && typ != null ? execGap - typ : null,
      liquidityUsd: t.liquidityUsd, pool: t.pool, dex: t.dex });
  }
  return rows;
}
