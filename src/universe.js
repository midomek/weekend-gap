// Universe: tokenized stocks on Solana from a Coingecko category, each mapped to
//   - its Solana mint (Coingecko coin detail -> platforms.solana)
//   - its deepest Solana pool (Coingecko onchain: token pools, by reserve)
//   - the reference stock ticker (symbol without the issuer suffix, e.g. SPYX -> SPY, TSLAX -> TSLA)
import { get } from './cg.js';

const DAY = 86_400_000;
// issuer suffixes per Coingecko category (symbol = TICKER + suffix)
const SUFFIX = { 'xstocks-ecosystem': /X$/i, 'ondo-tokenized-assets': /ON$/i };

export function tickerFromSymbol(symbol, category) {
  const s = symbol.toUpperCase().replace(SUFFIX[category] || /$/, '');
  return s.replace('.', '-'); // BRK.B -> BRK-B (Yahoo style)
}

/** Returns [{ id, symbol, name, ticker, mint, pool, poolName, dex, liquidityUsd, volume24hUsd }] sorted by pool liquidity. */
export async function getUniverse({ category = 'xstocks-ecosystem', minLiquidityUsd = 100_000, max = 30 } = {}) {
  const coins = [];
  for (let page = 1; page <= 3; page++) {
    const m = await get('/coins/markets', { vs_currency: 'usd', category, per_page: 250, page }, DAY);
    coins.push(...m);
    if (m.length < 250) break;
  }
  // one call for every coin's contract addresses (instead of one /coins/{id} call per coin)
  const list = await get('/coins/list', { include_platform: true }, 7 * DAY);
  const platforms = new Map(list.map((c) => [c.id, c.platforms || {}]));
  const out = [];
  for (const c of coins.sort((a, b) => (b.total_volume || 0) - (a.total_volume || 0)).slice(0, max * 2)) {
    const mint = platforms.get(c.id)?.solana;
    if (!mint) continue;
    const pools = await get(`/onchain/networks/solana/tokens/${mint}/pools`, { page: 1 }, DAY);
    const best = (pools.data || []).map((p) => ({
      pool: p.attributes.address, name: p.attributes.name, dex: p.relationships?.dex?.data?.id,
      liq: Number(p.attributes.reserve_in_usd) || 0, vol: Number(p.attributes.volume_usd?.h24) || 0,
      quoteIsStable: /USDC|USDT|USD1|PYUSD/.test(p.attributes.name.split(' / ')[1] || ''),
    })).filter((p) => p.quoteIsStable).sort((a, b) => b.liq - a.liq)[0];
    if (!best || best.liq < minLiquidityUsd) continue;
    out.push({ id: c.id, symbol: c.symbol.toUpperCase(), name: c.name, ticker: tickerFromSymbol(c.symbol, category), mint, pool: best.pool, poolName: best.name, dex: best.dex, liquidityUsd: best.liq, volume24hUsd: best.vol });
    if (out.length >= max) break;
  }
  // token decimals (needed to turn swap quotes into prices): one onchain multi-token call per 30 tokens
  for (let i = 0; i < out.length; i += 30) {
    const part = out.slice(i, i + 30);
    const j = await get(`/onchain/networks/solana/tokens/multi/${part.map((t) => t.mint).join(',')}`, {}, 7 * DAY);
    const dec = new Map((j?.data || []).map((d) => [d.attributes.address, d.attributes.decimals]));
    for (const t of part) t.decimals = dec.get(t.mint) ?? null;
  }
  return out.sort((a, b) => b.liquidityUsd - a.liquidityUsd);
}
