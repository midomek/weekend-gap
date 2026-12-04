// Weekend Gap web app. No dependencies: `node server.js` (Node >= 20) then open http://localhost:8787
//   /api/live       live gaps for every xStock + market state (cached 60 s)
//   /api/backtest   backtest summary + events (from data/backtest-<category>.json; run `npm run backtest` first)
//   /api/decisions  decision log written by the Monday runner (data/decisions.jsonl)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { getUniverse } from './src/universe.js';
import { liveGaps, marketState, SIZE_USDC } from './src/live.js';
import { keyMode } from './src/cg.js';
import { poolHourly } from './src/history.js';
import { stockHourly } from './src/reference.js';

const PORT = Number(process.env.PORT || 8787);
const PUB = path.resolve('public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json' };
let liveCache = { at: 0, data: null, busy: null };

async function live() {
  if (liveCache.data && Date.now() - liveCache.at < 60_000) return liveCache.data;
  if (!liveCache.busy) liveCache.busy = (async () => {
    const u = await getUniverse({});
    const data = { generatedAt: new Date().toISOString(), market: await marketState(), sizeUsdc: SIZE_USDC, rows: await liveGaps(u) };
    liveCache = { at: Date.now(), data, busy: null };
    return data;
  })().catch((e) => { liveCache.busy = null; throw e; });
  return liveCache.busy;
}

const json = (res, code, obj) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    if (url.pathname === '/api/live') return json(res, 200, await live());
    if (url.pathname === '/api/backtest') {
      const cat = (url.searchParams.get('category') || 'xstocks-ecosystem').replace(/[^\w-]/g, '');
      const f = path.resolve('data', `backtest-${cat}.json`);
      if (!fs.existsSync(f)) return json(res, 404, { error: `no backtest yet: run "npm run backtest -- --category=${cat}"` });
      res.writeHead(200, { 'content-type': 'application/json' }); return fs.createReadStream(f).pipe(res);
    }
    if (url.pathname === '/api/decisions') {
      const f = path.resolve('data', 'decisions.jsonl');
      const rows = fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
      return json(res, 200, rows.slice(-500));
    }
    if (url.pathname === '/api/info') return json(res, 200, { coingecko: keyMode() });
    if (url.pathname === '/api/history') {
      // last N days of hourly token (Coingecko pool OHLCV) and stock (incl. pre-market) closes for one symbol
      const sym = (url.searchParams.get('symbol') || '').toUpperCase();
      const days = Math.min(30, Number(url.searchParams.get('days') || 10));
      const t = (await getUniverse({})).find((x) => x.symbol === sym);
      if (!t) return json(res, 404, { error: 'unknown symbol' });
      const since = Math.floor(Date.now() / 1000) - days * 86400;
      const [px, st] = await Promise.all([poolHourly(t.pool, { days: days + 1 }), stockHourly(t.ticker)]);
      const toArr = (m) => [...m.entries()].filter(([k]) => k >= since).sort((a, b) => a[0] - b[0]);
      return json(res, 200, { symbol: t.symbol, ticker: t.ticker, token: toArr(px), stock: toArr(st?.closes || new Map()), sessions: (st?.sessions || []).filter((s) => s.open >= since - 86400).map((s) => ({ day: s.day, open: s.open, preEnd: s.preEnd, gapDays: s.gapDays })) });
    }
    const file = path.join(PUB, url.pathname === '/' ? 'index.html' : path.normalize(url.pathname).replace(/^(\.\.[/\\])+/, ''));
    if (!file.startsWith(PUB) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  } catch (e) { json(res, 500, { error: e.message }); }
}).listen(PORT, () => {
  console.log(`Weekend Gap on http://localhost:${PORT} (Coingecko: ${keyMode()})`);
  // warm the live cache so the first visitor doesn't wait for 20 quotes, then keep it fresh
  const warm = () => live().then(() => console.log(`live data ready (${new Date().toLocaleTimeString()})`)).catch((e) => console.log('live warm-up failed:', e.message));
  warm(); setInterval(warm, 55_000);
});
