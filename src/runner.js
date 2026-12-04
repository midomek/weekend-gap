// Monday-morning runner (paper only, never trades): every US session at 9:00-9:05 ET it evaluates the frozen rules
// for every token and appends one decision per token to data/decisions.jsonl:
//   BUY  (rule A or B fired; entry = real Jupiter buy quote for SIZE USDC)  -> 3 hours later the real sell quote is
//        recorded as the result
//   SKIP (with the reason: no market break / gap not deep enough / no quote)
// Optional Telegram alert for BUY decisions (TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID in .env).
//   node --env-file=.env src/runner.js      (or: npm run runner)
import fs from 'node:fs';
import path from 'node:path';
import { getUniverse } from './universe.js';
import { liveGaps, marketState, SIZE_USDC } from './live.js';
import { nyTime } from './reference.js';

const FILE = path.resolve('data', 'decisions.jsonl');
fs.mkdirSync(path.dirname(FILE), { recursive: true });
const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const HOLD_MS = 3 * 3600_000;
const log = (...a) => console.log(new Date().toISOString(), ...a);
const append = (o) => fs.appendFileSync(FILE, JSON.stringify(o) + '\n');

async function telegram(text) {
  const { TELEGRAM_BOT_TOKEN: tok, TELEGRAM_CHAT_ID: chat } = process.env;
  if (!tok || !chat) return;
  try { await fetch(`https://api.telegram.org/bot${tok}/sendMessage`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ chat_id: chat, text }) }); } catch (e) { log('telegram failed', e.message); }
}

async function sellQuote(mint, amountRaw) {
  const r = await fetch(`https://lite-api.jup.ag/swap/v1/quote?inputMint=${mint}&outputMint=${USDC}&amount=${amountRaw}&slippageBps=100`);
  const q = r.ok ? await r.json() : null;
  return q?.outAmount ? Number(q.outAmount) / 1e6 : null;
}

async function closeLater(d) {
  await new Promise((r) => setTimeout(r, Math.max(0, d.at + HOLD_MS - Date.now())));
  const usdc = await sellQuote(d.mint, d.tokensRaw);
  const result = usdc != null ? usdc / SIZE_USDC - 1 : null;
  append({ ...d, kind: 'result', at: Date.now(), usdcOut: usdc, result });
  log(`${d.symbol} result ${result != null ? (result * 100).toFixed(2) + '%' : 'no quote'}`);
  await telegram(`Weekend Gap: ${d.symbol} closed after 3h (paper): ${result != null ? (result * 100).toFixed(2) + '%' : 'no quote'}`);
}

let doneDay = null;
async function tick() {
  const t = nyTime(Math.floor(Date.now() / 1000));
  if (!(t.h === 9 && t.m < 5) || doneDay === t.day || ['Sat', 'Sun'].includes(t.wd)) return;
  doneDay = t.day;
  const ms = await marketState();
  const universe = await getUniverse({});
  const rows = await liveGaps(universe);
  const buys = [];
  for (const x of rows) {
    const base = { kind: 'decision', day: t.day, at: Date.now(), symbol: x.symbol, ticker: x.ticker, mint: x.mint, gapDays: ms.gapDays, stock: x.stock, execPrice: x.execPrice, execGap: x.execGap, adjGap: x.adjGap, impactPct: x.impactPct };
    let decision = 'SKIP', reason;
    if (x.execGap == null) reason = 'no quote or no reference price';
    else if (!(ms.gapDays >= 2)) reason = `ordinary session (break ${ms.gapDays} day): rule needs a 2+ day break`;
    else if (x.execGap <= -0.01) { decision = 'BUY'; reason = `rule A: executable gap ${(x.execGap * 100).toFixed(2)}% <= -1.0%`; }
    else if (x.adjGap != null && x.adjGap <= -0.015) { decision = 'BUY'; reason = `rule B: adjusted gap ${(x.adjGap * 100).toFixed(2)}% <= -1.5%`; }
    else reason = `gap not deep enough (A needs <= -1.0%, B needs adjusted <= -1.5%)`;
    const d = { ...base, decision, reason };
    if (decision === 'BUY') d.tokensRaw = Math.round((SIZE_USDC / x.execPrice) * 10 ** (x.decimals ?? 8));
    append(d);
    if (decision === 'BUY') { buys.push(d); closeLater(d).catch((e) => log('close failed', e.message)); }
  }
  log(`${t.day}: ${rows.length} tokens, break ${ms.gapDays} d, BUY ${buys.length}`);
  if (buys.length) await telegram(`Weekend Gap ${t.day} 9:00 ET (paper): ${buys.map((b) => `${b.symbol} ${(b.execGap * 100).toFixed(2)}%`).join(', ')}. Signals on the same morning are one correlated bet.`);
}

log('Weekend Gap runner started (paper only). Checks every minute; acts at 9:00-9:05 ET on session days.');
setInterval(() => tick().catch((e) => log('tick failed', e.message)), 60_000);
tick().catch((e) => log('tick failed', e.message));
