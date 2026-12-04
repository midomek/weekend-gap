// Command line entry: node src/cli.js <universe|backtest|live> [options]
import { getUniverse } from './universe.js';
import { keyMode } from './cg.js';

const [cmd, ...args] = process.argv.slice(2);
const opt = Object.fromEntries(args.map((a) => a.replace(/^--/, '').split('=')));
console.error(`Coingecko: ${keyMode()}`);
if (cmd === 'universe') {
  const u = await getUniverse({ category: opt.category || 'xstocks-ecosystem', max: Number(opt.max || 30) });
  for (const t of u) console.log(`${t.symbol.padEnd(8)} ${t.ticker.padEnd(6)} liq $${Math.round(t.liquidityUsd / 1e3)}k vol24h $${Math.round(t.volume24hUsd / 1e3)}k ${t.dex} ${t.poolName}`);
  console.log(`${u.length} tokens`);
} else if (cmd === 'backtest') {
  const fs = await import('node:fs');
  const { runBacktest } = await import('./backtest.js');
  const category = opt.category || 'xstocks-ecosystem';
  const res = await runBacktest({ category, minLiquidityUsd: Number(opt.minliq || 100000) });
  if (!res.events.length) { console.log('no events'); process.exit(0); }
  fs.mkdirSync('data', { recursive: true });
  fs.writeFileSync(`data/backtest-${category}.json`, JSON.stringify(res));
  const s = res.summary; const pct = (x) => (x == null ? '   -   ' : `${x >= 0 ? '+' : ''}${(x * 100).toFixed(2)}%`);
  console.log(`\n${category}: ${s.tokens} tokens, ${s.sessions} token-sessions, ${new Date(s.from * 1000).toISOString().slice(0, 10)} .. ${new Date(s.to * 1000).toISOString().slice(0, 10)}`);
  for (const [k, r] of Object.entries(s.rules)) {
    console.log(`\nRule ${k}: ${r.label}`);
    for (const [c, row] of Object.entries(r.byCost)) console.log(`  cost ${(c * 100).toFixed(1)}%: ` + ['all', 'early', 'late-1', 'late-2'].map((p) => `${p} n ${row[p].n} mean ${pct(row[p].mean)} med ${pct(row[p].median)}`).join(' | '));
  }
  console.log('\nControls (cost 0.6%):'); for (const [k, v] of Object.entries(s.controls)) console.log(`  ${k}: n ${v.n} mean ${pct(v.mean)} med ${pct(v.median)}`);
} else if (cmd === 'live') {
  const { liveGaps, marketState } = await import('./live.js');
  const u = await getUniverse({ category: opt.category || 'xstocks-ecosystem' });
  const ms = await marketState();
  console.log(`${ms.nyTime} | market: ${ms.state} | days since last session: ${ms.gapDays}`);
  const pct = (x) => (x == null ? '    -   ' : `${x >= 0 ? '+' : ''}${(x * 100).toFixed(2)}%`.padStart(8));
  for (const r of await liveGaps(u)) console.log(`${r.symbol.padEnd(7)} stock ${String(r.stock?.toFixed(2)).padStart(8)} | Coingecko ${String(r.cgPrice?.toFixed(2)).padStart(8)} gap ${pct(r.screenGap)} | buy quote ${String(r.execPrice?.toFixed(2)).padStart(8)} gap ${pct(r.execGap)} | typical ${pct(r.typicalGap)} adj ${pct(r.adjGap)} | impact ${r.impactPct?.toFixed(2)}%`);
} else {
  console.log('usage: node src/cli.js universe|backtest|live [--category=xstocks-ecosystem] [--max=30]');
}
