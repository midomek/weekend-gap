// Weekend Gap front end: live gaps, backtest, negative results, decision log, Phantom + Jupiter buy with cost shown first.
const $ = (s) => document.querySelector(s);
const pct = (x, d = 2) => (x == null || Number.isNaN(x) ? '–' : `${x >= 0 ? '+' : ''}${(x * 100).toFixed(d)}%`);
const cls = (x) => (x == null ? '' : x > 0 ? 'pos' : x < 0 ? 'neg' : '');
const usd = (x) => (x == null ? '–' : x >= 1e6 ? `$${(x / 1e6).toFixed(2)}M` : x >= 1e3 ? `$${Math.round(x / 1e3)}k` : `$${x.toFixed(2)}`);
const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
let wallet = null, liveRows = [], sizeUsdc = 200;

// ---------- live ----------
async function loadLive() {
  try {
    const r = await fetch('/api/live'); const j = await r.json();
    if (j.error) throw new Error(j.error);
    liveRows = j.rows; sizeUsdc = j.sizeUsdc; $('#size').textContent = sizeUsdc;
    const m = j.market;
    $('#market').textContent = `${m.nyTime} · ${m.state}`; $('#market').className = 'badge' + (m.signalWindow ? ' hot' : '');
    $('#liveinfo').textContent = `updated ${new Date(j.generatedAt).toLocaleTimeString()} · refreshes every 60 s`;
    const tb = $('#live tbody'); tb.innerHTML = '';
    for (const x of j.rows) {
      const fires = (m.state === 'pre-market after break') && ((x.execGap != null && x.execGap <= -0.01) || (x.adjGap != null && x.adjGap <= -0.015));
      const tr = document.createElement('tr'); if (fires) tr.className = 'sig';
      tr.innerHTML = `<td><b>${x.symbol}</b></td><td>${x.ticker}</td><td class="r">${x.stock?.toFixed(2) ?? '–'}</td>
        <td class="r ${cls(x.screenGap)}">${pct(x.screenGap)}</td><td class="r ${cls(x.execGap)}">${pct(x.execGap)}</td>
        <td class="r muted">${pct(x.typicalGap)}</td><td class="r ${cls(x.adjGap)}">${pct(x.adjGap)}</td>
        <td class="r muted">${x.impactPct != null ? x.impactPct.toFixed(2) + '%' : '–'}</td><td class="r muted">${usd(x.liquidityUsd)}</td>
        <td><button class="btn small" data-mint="${x.mint}" ${wallet ? '' : 'disabled title="connect Phantom first"'}>Buy ${sizeUsdc} USDC</button></td>`;
      tb.appendChild(tr);
    }
    tb.querySelectorAll('button[data-mint]').forEach((b) => b.addEventListener('click', () => buy(b.dataset.mint)));
  } catch (e) { $('#liveinfo').textContent = `live data error: ${e.message}`; }
}

// ---------- backtest ----------
function statRow(name, s) {
  if (!s || !s.n) return `<tr><td>${name}</td><td class="r">0</td><td colspan="5" class="muted">no trades</td></tr>`;
  return `<tr><td>${name}</td><td class="r">${s.n}</td><td class="r ${cls(s.mean)}">${pct(s.mean)}</td><td class="r ${cls(s.median)}">${pct(s.median)}</td><td class="r">${(s.winRate * 100).toFixed(0)}%</td><td class="r ${cls(s.meanWithoutTop3)}">${pct(s.meanWithoutTop3)}</td><td class="r neg">${pct(s.worst)}</td></tr>`;
}
const verdict = (row) => { const ok = ['late-1', 'late-2'].every((p) => row[p].n >= 10 && row[p].mean > 0 && row[p].median > 0); return `<span class="verdict ${ok ? 'pass' : 'fail'}">${ok ? 'holds in both later halves' : 'does not hold in both later halves'}</span>`; };

async function loadBacktest() {
  const r = await fetch('/api/backtest'); const j = await r.json();
  if (j.error) { $('#btinfo').textContent = j.error; return; }
  const s = j.summary; const d = (t) => new Date(t * 1000).toISOString().slice(0, 10);
  $('#btinfo').textContent = `${s.tokens} tokens · ${s.sessions} token-sessions · ${d(s.from)} → ${d(s.to)} · split ${d(s.splitAt[0])} / ${d(s.splitAt[1])}`;
  let html = '';
  for (const [k, rule] of Object.entries(s.rules)) {
    html += `<div class="card" style="margin-top:12px"><h3>Rule ${k}: ${rule.label} — ${verdict(rule.byCost['0.006'])} <span class="muted small">(at 0.6% cost)</span></h3>`;
    for (const [c, row] of Object.entries(rule.byCost)) {
      html += `<div class="tablewrap" style="margin-top:8px"><table><thead><tr><th>Cost ${(c * 100).toFixed(1)}% round trip</th><th class="r">Trades</th><th class="r">Mean</th><th class="r">Median</th><th class="r">Win rate</th><th class="r">Mean w/o best 3</th><th class="r">Worst</th></tr></thead><tbody>
        ${statRow('All', row.all)}${statRow('Early 60%', row.early)}${statRow('Later half 1', row['late-1'])}${statRow('Later half 2', row['late-2'])}</tbody></table></div>`;
    }
    html += '</div>';
  }
  $('#bt').innerHTML = html;
  // equity + histogram for rule B
  const eq = s.equityB || [];
  if (window.Chart && eq.length) {
    new Chart($('#equity'), { type: 'line', data: { labels: eq.map((e) => d(e.t)), datasets: [{ data: eq.map((e) => e.eq), borderColor: '#3b5bdb', pointRadius: 0, tension: 0.1 }] }, options: { plugins: { legend: { display: false } }, scales: { x: { ticks: { maxTicksLimit: 6 } } } } });
    const bins = Array.from({ length: 13 }, (_, i) => -3 + i * 0.5); const cnt = bins.map(() => 0);
    for (const e of eq) { const v = e.r * 100; let i = Math.floor((v + 3) / 0.5); i = Math.max(0, Math.min(bins.length - 1, i)); cnt[i]++; }
    new Chart($('#hist'), { type: 'bar', data: { labels: bins.map((b) => `${b.toFixed(1)}%`), datasets: [{ data: cnt, backgroundColor: bins.map((b) => (b < 0 ? '#e5484d' : '#30a46c')) }] }, options: { plugins: { legend: { display: false } } } });
  }
  // negative results
  const neg = [];
  const c = s.controls;
  neg.push(['Same rule A on ordinary overnight sessions', c['A-overnight'], 'The gap only reverts after weekends/holidays, when the token drifts alone for 2+ days.']);
  neg.push(['Same rule B on ordinary overnight sessions', c['B-overnight'], 'Overnight gaps are mostly real news priced in, not drift.']);
  neg.push(['Every post-break session, no gap condition', c['all-post-break-sessions'], 'Random entry at the same time: the cost alone makes it negative.']);
  try { const o = await (await fetch('/api/backtest?category=ondo-tokenized-assets')).json(); if (!o.error) neg.push(['Rule A on Ondo tokenized stocks (other issuer)', o.summary.rules.A.byCost['0.006'].all, 'The frozen rule on another issuer’s tokens.']); } catch {}
  if (neg.length === 3) neg.push(['Another issuer (Ondo) on Solana', null, 'Not testable here: Coingecko lists 249 Ondo tokens with a Solana address, but only 2 have a Solana stablecoin pool above $20k, with a few hours of history. The weekend gap needs liquidity on both sides.']);
  $('#neg').innerHTML = neg.map(([t, st, why]) => `<div class="card"><h3>${t}</h3><p class="${cls(st?.mean)}" style="font-size:20px;margin:4px 0">${st?.n ? pct(st.mean) : 'n/a'} <span class="muted small">mean · n ${st?.n ?? 0} · median ${pct(st?.median)}</span></p><p class="muted small" style="margin:0">${why}</p></div>`).join('');
}

// ---------- decisions ----------
async function loadDecisions() {
  const all = await (await fetch('/api/decisions')).json();
  const res = new Map(all.filter((x) => x.kind === 'result').map((x) => [`${x.day}|${x.symbol}`, x.result]));
  const rows = all.filter((x) => x.kind !== 'result').map((x) => ({ ...x, result: res.get(`${x.day}|${x.symbol}`) ?? null }));
  const tb = $('#decisions tbody');
  tb.innerHTML = rows.length ? '' : '<tr><td colspan="7" class="muted">No decisions yet. The runner writes one line per token every session at 9:00 ET.</td></tr>';
  for (const x of rows.slice().reverse()) tb.insertAdjacentHTML('beforeend', `<tr><td>${x.day}</td><td>${x.symbol}</td><td><b>${x.decision}</b></td><td class="r ${cls(x.execGap)}">${pct(x.execGap)}</td><td class="r ${cls(x.adjGap)}">${pct(x.adjGap)}</td><td class="muted">${x.reason}</td><td class="r ${cls(x.result)}">${x.result != null ? pct(x.result) : x.decision === 'BUY' ? 'open' : ''}</td></tr>`);
}

// ---------- wallet + Jupiter ----------
const provider = () => window.phantom?.solana || (window.solana?.isPhantom ? window.solana : null);
$('#connect').addEventListener('click', async () => {
  const p = provider(); if (!p) { alertBox('Phantom not found', '<p>Install the Phantom wallet extension, then reload.</p>'); return; }
  const r = await p.connect(); wallet = r.publicKey.toString();
  $('#connect').textContent = `${wallet.slice(0, 4)}…${wallet.slice(-4)}`; loadLive();
});
function alertBox(title, body, onConfirm) {
  $('#mtitle').textContent = title; $('#mbody').innerHTML = body; $('#modal').hidden = false;
  $('#mconfirm').hidden = !onConfirm; $('#mconfirm').onclick = async () => { $('#mconfirm').disabled = true; try { await onConfirm(); } finally { $('#mconfirm').disabled = false; } };
}
$('#mcancel').addEventListener('click', () => { $('#modal').hidden = true; });

async function buy(mint) {
  const x = liveRows.find((r) => r.mint === mint); if (!x || !wallet) return;
  const q = await (await fetch(`https://lite-api.jup.ag/swap/v1/quote?inputMint=${USDC}&outputMint=${mint}&amount=${sizeUsdc * 1e6}&slippageBps=100`)).json();
  if (!q.outAmount) { alertBox('No route', `<p>${q.error || 'Jupiter returned no route.'}</p>`); return; }
  const dec = x.decimals ?? 8; const price = sizeUsdc / (Number(q.outAmount) / 10 ** dec); const gap = x.stock ? price / x.stock - 1 : null;
  alertBox(`Buy ${x.symbol} for ${sizeUsdc} USDC`, `<div class="kv">
    <span>You receive (quote)</span><b>${(Number(q.outAmount) / 10 ** dec).toFixed(4)} ${x.symbol}</b>
    <span>Effective price</span><b>$${price.toFixed(2)}</b>
    <span>${x.ticker} reference price</span><b>$${x.stock?.toFixed(2)}</b>
    <span>Executable gap</span><b class="${cls(gap)}">${pct(gap)}</b>
    <span>Typical gap (dividend premium)</span><b>${pct(x.typicalGap)}</b>
    <span>Price impact</span><b>${(Number(q.priceImpactPct) * 100).toFixed(3)}%</b>
    <span>Max slippage</span><b>1.00%</b></div>
    <p class="muted small">Exit is not automatic. The historical rule sells ~3 hours later; expect ~0.3–1% cost on the round trip. Research tool, not advice.</p>`, async () => {
    const sw = await (await fetch('https://lite-api.jup.ag/swap/v1/swap', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ quoteResponse: q, userPublicKey: wallet, dynamicComputeUnitLimit: true }) })).json();
    if (!sw.swapTransaction) throw new Error(sw.error || 'no transaction');
    const tx = solanaWeb3.VersionedTransaction.deserialize(Uint8Array.from(atob(sw.swapTransaction), (c) => c.charCodeAt(0)));
    const { signature } = await provider().signAndSendTransaction(tx);
    $('#mbody').innerHTML = `<p>Sent. <a href="https://solscan.io/tx/${signature}" target="_blank" rel="noopener">View on Solscan</a></p>`; $('#mconfirm').hidden = true;
  });
}

fetch('/api/info').then((r) => r.json()).then((j) => { $('#keymode').textContent = `· Coingecko access: ${j.coingecko}`; }).catch(() => {});
loadLive(); setInterval(loadLive, 60_000); loadBacktest(); loadDecisions();
