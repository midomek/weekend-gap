// Hourly price history of a Solana pool from Coingecko onchain OHLCV (pages backwards with before_timestamp).
// Public access reaches 180 days back; an Analyst key reaches further. Returns Map(hourEndUnixSec -> close).
import { get } from './cg.js';

const HOUR = 3600;

export async function poolHourly(pool, { days = 400 } = {}) {
  const out = new Map();
  let before = Math.floor(Date.now() / 1000);
  const stop = before - days * 86400;
  for (let page = 0; page < 20 && before > stop; page++) {
    let j;
    // pages older than ~2 days never change: cache them for a week; the newest page for 30 minutes
    try { j = await get(`/onchain/networks/solana/pools/${pool}/ohlcv/hour`, { limit: 1000, before_timestamp: before, token: 'base' }, page === 0 ? 30 * 60_000 : 7 * 86_400_000); }
    catch (e) { if (/401|403/.test(e.message)) break; throw e; } // history limit of the plan reached
    const l = j?.data?.attributes?.ohlcv_list || [];
    if (!l.length) break;
    for (const [t, , , , c] of l) out.set(t + HOUR, c); // key = end of the hour
    const oldest = l[l.length - 1][0];
    if (oldest >= before) break;
    before = oldest;
  }
  return out;
}
