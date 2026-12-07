// Usage (from the repo root): node --env-file=.env scripts/late-run.mjs
// One-off run of the frozen Weekend Gap rule (same logic as src/runner.js tick) when the scheduled 9:00 ET run was too
// slow on public API limits. Every record is labelled late:true with the reason. Keeps running 3 h to record results.
import fs from 'node:fs';
import path from 'node:path';
import { getUniverse } from '../src/universe.js';
import { liveGaps, marketState, SIZE_USDC } from '../src/live.js';
import { nyTime } from '../src/reference.js';
const FILE = path.resolve('data', 'decisions.jsonl');
const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', HOLD_MS = 3 * 3600_000;
const NOTE = 'late run: the scheduled 9:00 ET run used public Coingecko limits and could not finish before the 9:30 open, so the same frozen rule was run once with the API key';
const append = (o) => fs.appendFileSync(FILE, JSON.stringify(o) + '\n');
async function sellQuote(mint, amountRaw) { const r = await fetch(`https://lite-api.jup.ag/swap/v1/quote?inputMint=${mint}&outputMint=${USDC}&amount=${amountRaw}&slippageBps=100`); const q = r.ok ? await r.json() : null; return q?.outAmount ? Number(q.outAmount) / 1e6 : null; }
const t = nyTime(Math.floor(Date.now() / 1000));
const ms = await marketState();
if (!(ms.state.startsWith('pre-market'))) { console.log('market not in pre-market, refusing', ms); process.exit(1); }
const rows = await liveGaps(await getUniverse({}));
const buys = [];
for (const x of rows) {
  const base = { kind: 'decision', late: true, note: NOTE, runAtET: `${String(t.h).padStart(2, '0')}:${String(t.m).padStart(2, '0')}`, day: t.day, at: Date.now(), symbol: x.symbol, ticker: x.ticker, mint: x.mint, gapDays: ms.gapDays, stock: x.stock, execPrice: x.execPrice, execGap: x.execGap, adjGap: x.adjGap, impactPct: x.impactPct };
  let decision = 'SKIP', reason;
  if (x.execGap == null) reason = 'no quote or no reference price';
  else if (!(ms.gapDays >= 2)) reason = `ordinary session (break ${ms.gapDays} day): rule needs a 2+ day break`;
  else if (x.execGap <= -0.01) { decision = 'BUY'; reason = `rule A: executable gap ${(x.execGap * 100).toFixed(2)}% <= -1.0%`; }
  else if (x.adjGap != null && x.adjGap <= -0.015) { decision = 'BUY'; reason = `rule B: adjusted gap ${(x.adjGap * 100).toFixed(2)}% <= -1.5%`; }
  else reason = 'gap not deep enough (A needs <= -1.0%, B needs adjusted <= -1.5%)';
  const d = { ...base, decision, reason };
  if (decision === 'BUY') { d.tokensRaw = Math.round((SIZE_USDC / x.execPrice) * 10 ** (x.decimals ?? 8)); buys.push(d); }
  append(d);
}
console.log(`${t.day} ${base0()} ${rows.length} tokens, break ${ms.gapDays} d, BUY ${buys.length}`);
function base0() { return `${t.h}:${t.m} ET`; }
for (const d of buys) setTimeout(async () => { const usdc = await sellQuote(d.mint, d.tokensRaw).catch(() => null); append({ ...d, kind: 'result', at: Date.now(), usdcOut: usdc, result: usdc != null ? usdc / SIZE_USDC - 1 : null }); console.log(d.symbol, 'result', usdc); }, Math.max(0, d.at + HOLD_MS - Date.now()));
if (!buys.length) process.exit(0);
