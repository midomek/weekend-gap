# Weekend Gap

**Tokenized stocks on Solana trade 24/7. Their stocks don't. Weekend Gap tracks the gap, tests one frozen trading rule honestly, and shows what a trade really costs before you sign it.**

**Demo video:** https://youtu.be/eykoyQ7DbpY

Track: *Long Tail — Trading & Financial Markets with Coingecko Data*.

## Screenshots

| | |
|---|---|
| ![Live gaps](docs/1-live-gaps.jpg) | ![Token vs stock](docs/2-token-vs-stock.jpg) |
| **1.** Live gap per token: screen vs executable vs usual premium, with a one-click Jupiter buy | **2.** A week of token vs stock; shaded hours = stock market closed (data: Coingecko onchain pools) |
| ![Screen price can lie](docs/3-screen-price-can-lie.jpg) | ![Backtest](docs/4-backtest.jpg) |
| **3.** The finding that shaped the tool: aggregated chart prices vs the pool you can actually trade | **4.** Honest backtest: fixed rule, costs, time split, controls, and what doesn't work |

## What it does

| | |
|---|---|
| **Live gaps** | For every xStock with a real Solana pool (Coingecko category `xstocks-ecosystem`), the token price vs. the reference stock price, including pre-market. Two gaps side by side: the **screen gap** (Coingecko onchain token price) and the **executable gap** (a real Jupiter quote for 200 USDC). They often disagree, and the screen gap is what fooled our own first study (see *Findings*). |
| **Dividend adjustment** | xStocks reinvest dividends through a multiplier, so many trade at a steady premium (SPYx ≈ +0.9%). Each token's typical gap (median of its last 20 sessions) is shown and subtracted. |
| **Frozen rule + backtest** | One rule, frozen before this code existed: *after a market break of 2+ days, at 9:00 ET, buy the token if it trades ≥ 1% below the stock's pre-market price; sell 3 hours later.* The backtest uses Coingecko pool OHLCV, reports three cost levels, an early/late time split, and controls. |
| **What doesn't work** | The same rule on ordinary overnight sessions and on random post-weekend entries. Negative results are shown, not hidden. (Another issuer, Ondo, was planned as a control, but on Solana only 2 of its 249 tokens have a stablecoin pool above $20k, so it can't be tested there.) |
| **Decision log** | `npm run runner` evaluates every token at 9:00 ET each session and appends one line per token (BUY with the rule that fired, or SKIP with the reason) to `data/decisions.jsonl`; 3 hours later it records the result from a real sell quote. Paper only. Optional Telegram alert. |
| **Wallet execution** | Connect Phantom and buy any token through Jupiter. Before you sign, a dialog shows the effective price, the executable gap, the typical premium and the price impact. |

## Run it

Requires Node.js 20+ and no npm packages.

```bash
git clone <this repo> && cd weekend-gap
cp .env.example .env            # optional: add your Coingecko API key
npm run backtest                # builds data/backtest-xstocks-ecosystem.json (first run is slow on public limits)
npm start                       # http://localhost:8787
npm run runner                  # optional: the 9:00 ET decision logger (keep it running)
```

Without a key everything works on public limits, but onchain history is limited to 180 days. With an Analyst key (`COINGECKO_API_KEY`, `COINGECKO_PLAN=analyst`) the backtest reaches back to the xStocks launch. Keys are read from `.env` or the environment and are git-ignored. Never commit them.

Useful commands:
```bash
node src/cli.js universe                                  # tokens, pools, liquidity
node src/cli.js live                                      # live gaps in the terminal
node src/cli.js backtest --category=ondo-tokenized-assets --minliq=20000   # negative control
```

## How Coingecko API is used

Coingecko data drives every number in the app:

| Endpoint | Used for |
|---|---|
| `/coins/markets?category=xstocks-ecosystem` (and `ondo-tokenized-assets`) | the universe of tokenized stocks |
| `/coins/list?include_platform=true` | Solana mint of every token, in one call |
| `/onchain/networks/solana/tokens/{mint}/pools` | deepest stablecoin pool per token, liquidity, volume |
| `/onchain/networks/solana/tokens/multi/{mints}` | token decimals |
| `/onchain/networks/solana/pools/{pool}/ohlcv/hour` | hourly price history for the backtest (paged with `before_timestamp`) |
| `/onchain/simple/networks/solana/token_price/{mints}` | live screen price |

Responses are cached on disk (`.cache/`) so a backtest can be re-run exactly and stays inside rate limits.

## How Solana is used

- Prices come from Solana pools (Raydium CLMM, Orca, ...) through Coingecko onchain data.
- Executable prices come from Jupiter quotes against those pools.
- The app connects a Phantom wallet and signs a Jupiter swap transaction (USDC → xStock).

## Method (why the numbers can be trusted)

1. **Frozen rule.** The thresholds (1% raw, 1.5% dividend-adjusted, 2+ day break, 3-hour hold) were fixed on 4 Dec 2026 from an earlier study on a different data source, before this backtest existed. They were not tuned on the data shown here.
2. **Time split.** Signals are split by time: the early 60% and two later halves. A rule only counts if it stays positive in both later halves.
3. **Costs.** Every result is net of a round-trip cost, shown at 0.3%, 0.6% and 1.0%.
4. **Controls.** The same rule on ordinary overnight sessions, all post-weekend sessions without a gap condition, and another issuer's tokens.
5. **Robustness stats.** Mean, median, win rate, mean without the best 3 trades, worst trade.
6. **Out of sample.** The decision log records every 9:00 ET decision live, with real quotes.

## Findings so far

- **The screen price can lie.** Our first study used aggregated token candles from another source and found a strong post-weekend reversion. On Coingecko's per-pool prices, many of those "discounts" vanish: that source printed prices about 0.28% below the main pool on average, and 11 signals seen only there earned +0.98% there but −0.09% on the main pool the same days. This is why the app shows the screen gap and the executable gap side by side.
- **On executable-pool prices the effect is small and rare.** 20 xStocks, 3,622 token-sessions, 30 Jun 2025 (xStocks launch) – 4 Dec 2026, full history with a Coingecko Analyst key:

  | Rule (cost 0.6%) | Trades | Mean | Median | Early 60% | Later half 1 | Later half 2 |
  |---|---|---|---|---|---|---|
  | A: weekend, raw discount ≥ 1% | 17 | +0.91% | +0.55% | n 10, +1.41% | n 3, +0.41% | n 4, +0.03% |
  | B: weekend, dividend-adjusted discount ≥ 1.5% | 12 | +0.36% | −0.33% | n 5, +1.87% | n 4, −1.36% | n 3, +0.12% |

  Rule A is positive overall and in every period, but the gain shrinks over time (+1.41% → +0.41% → +0.03%) as the pools got deeper. At a 1.0% cost the later halves turn negative. Seventeen trades in seventeen months cannot confirm an edge. The live decision log is the real test.
  With only public-API history (15 Apr – 4 Dec 2026) the same rule had 12 trades at +0.47% mean and −0.04% median. The longer history mainly adds the early, wider-gap months.
- **Live decision log (out of sample).** `data/decisions.jsonl` holds every 9:00 ET decision with real quotes.
  - **Mon 7 Dec 2026, after a 3-day break:** 20 tokens checked, **0 BUY**. Every xStock traded at or above its stock's pre-market price (executable gaps from −0.02% to +2.7%, plus STRCx), so the rule correctly stayed out.
  - The scheduled run used public CoinGecko limits and could not finish before the 9:30 open. The same frozen rule was therefore run once at 9:15 ET with the API key (`scripts/late-run.mjs`); those lines are labelled `late: true`. From now on the runner uses the key.
- **Controls are negative, as expected without an edge.**

  | Control (cost 0.6%) | Trades | Mean |
  |---|---|---|
  | Rule A threshold on ordinary overnight sessions | 112 | −0.27% |
  | Rule B threshold on ordinary overnight sessions | 57 | −0.05% |
  | Every post-weekend session, no gap condition | 763 | −0.32% |

## Risks

- **Small, uncertain edge.** Few signals, wide confidence interval.
- **Correlated signals.** Several tokens on the same morning are one bet.
- **Thin weekend liquidity.** Use the executable gap and price impact.
- **Data assumptions.** Hourly closes ≠ fills. Reference stock prices come from Yahoo Finance (not Coingecko).
- **Not financial advice.** Research tool only.

## Structure

```
server.js            web server + JSON API (no dependencies)
src/cg.js            Coingecko client (key handling, rate limit, disk cache)
src/universe.js      xStocks universe, Solana mints, deepest pools, decimals
src/history.js       hourly pool OHLCV with paging
src/reference.js     reference stock prices (Yahoo) and the US session calendar
src/backtest.js      frozen rules, events, stats, controls
src/live.js          live screen/executable/adjusted gaps (Coingecko + Jupiter)
src/runner.js        9:00 ET paper decision log + Telegram alert
public/              single-page UI (vanilla JS, Chart.js, @solana/web3.js)
```

Built from 1 Dec 2026 for the Long Tail hackathon. MIT license.
