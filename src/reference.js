// Reference stock prices (not a Coingecko product): Yahoo Finance chart API, hourly bars incl. pre-market,
// and the latest 1-minute price incl. pre/post market. Plus the US session calendar derived from the bars.
import fs from 'node:fs';
import path from 'node:path';

const UA = { 'user-agent': 'Mozilla/5.0 (weekend-gap research)' };
const CACHE = path.resolve('.cache');
fs.mkdirSync(CACHE, { recursive: true });

async function yahoo(ticker, params, ttlMs) {
  const file = path.join(CACHE, `yahoo-${ticker}-${params.replace(/[^\w]/g, '_')}.json`);
  if (fs.existsSync(file) && Date.now() - fs.statSync(file).mtimeMs < ttlMs) return JSON.parse(fs.readFileSync(file, 'utf8'));
  for (let a = 0; a < 3; a++) {
    const r = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ticker)}?${params}`, { headers: UA });
    if (r.ok) { const j = await r.json(); fs.writeFileSync(file, JSON.stringify(j)); return j; }
    await new Promise((res) => setTimeout(res, 2000 * (a + 1)));
  }
  throw new Error(`Yahoo ${ticker} failed`);
}

const fmt = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short' });
/** New York wall clock for a unix timestamp (seconds). */
export function nyTime(sec) {
  const o = {}; for (const p of fmt.formatToParts(new Date(sec * 1000))) o[p.type] = p.value;
  return { day: `${o.year}-${o.month}-${o.day}`, h: +o.hour % 24, m: +o.minute, wd: o.weekday };
}

/**
 * Hourly bars with pre-market for up to 730 days. Returns
 *   closes: Map(hourEndUnixSec -> close)
 *   sessions: [{ day, open (unix sec of 9:30 bar), preEnd (unix sec end of the 8:00-9:00 pre-market bar), preClose, gapDays }]
 */
export async function stockHourly(ticker) {
  const j = await yahoo(ticker, 'interval=1h&range=730d&includePrePost=true', 6 * 3600_000);
  const r = j?.chart?.result?.[0];
  if (!r?.timestamp) return null;
  const closes = new Map(); const byDay = new Map();
  r.timestamp.forEach((ts, i) => {
    const c = r.indicators.quote[0].close[i]; if (!c) return;
    closes.set(ts + 3600, c);
    const t = nyTime(ts); const d = byDay.get(t.day) || { day: t.day };
    if (t.h === 8 && t.m === 0) { d.preEnd = ts + 3600; d.preClose = c; }
    if (t.h === 9 && t.m === 30) d.open = ts;
    byDay.set(t.day, d);
  });
  const sessions = [...byDay.values()].filter((d) => d.open).sort((a, b) => a.open - b.open);
  sessions.forEach((d, i) => { d.gapDays = i ? Math.round((d.open - sessions[i - 1].open) / 86400) : null; });
  return { closes, sessions };
}

/** Latest price incl. pre/post market (1-minute bars). */
export async function stockNow(ticker) {
  const j = await yahoo(ticker, 'interval=1m&range=1d&includePrePost=true', 60_000);
  const r = j?.chart?.result?.[0]; const c = r?.indicators?.quote?.[0]?.close || [];
  for (let i = c.length - 1; i >= 0; i--) if (c[i]) return { price: c[i], at: r.timestamp[i], session: r.meta?.currentTradingPeriod };
  return null;
}
