// Weekend Gap front end.
const $ = (s, el = document) => el.querySelector(s);
const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
const pct = (x, d = 2) => (x == null || Number.isNaN(x) ? '–' : `${x >= 0 ? '+' : '−'}${Math.abs(x * 100).toFixed(d)}%`);
const cls = (x) => (x == null ? '' : x > 0 ? 'pos' : x < 0 ? 'neg' : '');            // returns: profit / loss
const gcls = (x) => (x == null || Math.abs(x) < 0.0025 ? '' : x < 0 ? 'disc' : 'prem'); // gaps: discount / premium, ~0 neutral
const etTime = (ms, o) => new Date(ms).toLocaleString('en-US', { timeZone: 'America/New_York', ...o });
const usd = (x) => (x == null ? '–' : x >= 1e6 ? `$${(x / 1e6).toFixed(1)}M` : x >= 1e3 ? `$${Math.round(x / 1e3)}k` : `$${x.toFixed(2)}`);
const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
let wallet = null, live = null, bt = null, rule = 'A', cost = '0.006', sym = null;
const charts = {};

// ---------- theme ----------
const store = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} } };
if (store.get('theme')) document.documentElement.dataset.theme = store.get('theme');
$('#theme').onclick = () => { const t = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light'; document.documentElement.dataset.theme = t; store.set('theme', t); redrawCharts(); };

// ---------- live ----------
async function loadLive() {
  try {
    const j = await (await fetch('/api/live')).json();
    if (j.error) throw new Error(j.error);
    live = j; $('#size').textContent = j.sizeUsdc;
    const m = j.market; const chip = $('#market');
    chip.className = 'chip' + (m.signalWindow ? ' hot' : m.state === 'regular' ? ' open' : m.state.startsWith('pre') ? ' pre' : '');
    $('span', chip).textContent = `${m.nyTime.slice(11)} · ${m.state}`;
    $('#liveinfo').textContent = `${j.rows.length} tokens · updated ${new Date(j.generatedAt).toLocaleTimeString()} · every 60 s`;
    const withExec = j.rows.filter((r) => r.execGap != null);
    const best = withExec.slice().sort((a, b) => (a.adjGap ?? a.execGap) - (b.adjGap ?? b.execGap))[0];
    if (best) {
      const g = best.adjGap ?? best.execGap;
      $('#heroGap').textContent = pct(g); $('#heroGap').className = 'bignum ' + gcls(g);
      $('#heroWho').innerHTML = g < 0
        ? `<b>${best.symbol}</b> vs ${best.ticker}, below its usual premium · executable gap ${pct(best.execGap)}`
        : `No token trades below its usual premium right now. Closest: <b>${best.symbol}</b> (executable gap ${pct(best.execGap)}).`;
    }
    $('#heroN').textContent = j.rows.length; $('#heroLiq').textContent = usd(j.rows.reduce((a, r) => a + (r.liquidityUsd || 0), 0));
    renderCards(j); renderTruth(j);
    if (!sym) { sym = j.rows[0]?.symbol; renderChips(j.rows); loadWeekend(); }
  } catch (e) { $('#liveinfo').textContent = `live data error: ${e.message}`; }
}

function rulerPos(x) { const lim = 0.02; return 50 + (Math.max(-lim, Math.min(lim, x)) / lim) * 50; }
function renderCards(j) {
  const fires = (x) => j.market.state === 'pre-market after break' && ((x.execGap != null && x.execGap <= -0.01) || (x.adjGap != null && x.adjGap <= -0.015));
  $('#cards').innerHTML = j.rows.map((x) => `
    <article class="card tcard ${fires(x) ? 'sig' : ''}">
      <div class="thead"><div><div class="tsym">${x.symbol}</div><div class="ttick">${x.ticker} · ${x.dex || ''}</div></div><div class="tprice">$${x.stock?.toFixed(2) ?? '–'}</div></div>
      <div><div class="tadj ${gcls(x.adjGap)}">${pct(x.adjGap)}</div><div class="tadjl">adjusted gap · ${x.adjGap == null ? 'no data' : Math.abs(x.adjGap) < 0.0025 ? 'in line with its usual premium' : x.adjGap < 0 ? 'cheaper than usual' : 'dearer than usual'}</div></div>
      <div class="ruler" title="screen ${pct(x.screenGap)} · executable ${pct(x.execGap)} · typical ${pct(x.typicalGap)}">
        <div class="axis"></div><div class="zero"></div>
        ${x.screenGap != null ? `<div class="m scr" style="left:${rulerPos(x.screenGap)}%"></div>` : ''}
        ${x.typicalGap != null ? `<div class="m typ" style="left:${rulerPos(x.typicalGap)}%"></div>` : ''}
        ${x.execGap != null ? `<div class="m exe" style="left:${rulerPos(x.execGap)}%"></div>` : ''}
        <div class="ticks"><span>−2%</span><span>0</span><span>+2%</span></div>
      </div>
      <div class="tmeta"><span>screen ${pct(x.screenGap)}</span><span>exec ${pct(x.execGap)}</span><span>typ ${pct(x.typicalGap)}</span></div>
      <div class="tfoot"><span class="tag ${fires(x) ? 'go' : ''}">${fires(x) ? 'rule fires' : `liq ${usd(x.liquidityUsd)} · impact ${x.impactPct != null ? x.impactPct.toFixed(2) + '%' : '–'}`}</span>
        <button class="btn small" data-mint="${x.mint}" ${wallet ? '' : 'disabled title="Connect Phantom first"'}>Buy</button></div>
    </article>`).join('');
  document.querySelectorAll('#cards button[data-mint]').forEach((b) => b.addEventListener('click', () => buy(b.dataset.mint)));
}

function renderTruth(j) {
  const rows = j.rows.filter((r) => r.screenGap != null && r.execGap != null).sort((a, b) => (a.screenGap - a.execGap) - (b.screenGap - b.execGap));
  const data = { labels: rows.map((r) => r.symbol), datasets: [{ data: rows.map((r) => +((r.screenGap - r.execGap) * 100).toFixed(3)), backgroundColor: rows.map((r) => (r.screenGap - r.execGap < 0 ? css('--neg') : css('--tok'))), borderRadius: 4 }] };
  draw('tbar', { type: 'bar', data, options: baseOpts({ y: { ticks: { callback: (v) => `${v}%` } } }) });
}

// ---------- weekend chart ----------
function renderChips(rows) {
  $('#symchips').innerHTML = rows.slice(0, 10).map((r) => `<button data-s="${r.symbol}" class="${r.symbol === sym ? 'on' : ''}">${r.symbol}</button>`).join('');
  $('#symchips').querySelectorAll('button').forEach((b) => b.onclick = () => { sym = b.dataset.s; $('#symchips').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b)); loadWeekend(); });
}
const closedShade = {
  id: 'closedShade',
  beforeDatasetsDraw(chart, _a, opts) {
    const { ctx, chartArea: a, scales: { x } } = chart; ctx.save(); ctx.fillStyle = opts.color;
    for (const [s, e] of opts.ranges || []) { const x0 = Math.max(a.left, x.getPixelForValue(s)), x1 = Math.min(a.right, x.getPixelForValue(e)); if (x1 > x0) ctx.fillRect(x0, a.top, x1 - x0, a.bottom - a.top); }
    ctx.restore();
  },
};
async function loadWeekend() {
  const j = await (await fetch(`/api/history?symbol=${sym}&days=10`)).json();
  if (j.error) return;
  const pts = j.stock.map(([t, c]) => ({ x: t * 1000, y: c })), token = j.token.map(([t, c]) => ({ x: t * 1000, y: c }));
  // closed-market periods = gaps of > 2 h in the stock series; break the stock line there instead of drawing a straight bridge
  const ranges = [], stock = [];
  pts.forEach((p, i) => { if (i && p.x - pts[i - 1].x > 2 * 3600_000) { ranges.push([pts[i - 1].x, p.x]); stock.push({ x: pts[i - 1].x + 1, y: null }); } stock.push(p); });
  const fmt = (v) => etTime(v, { weekday: 'short', hour: 'numeric' }) + ' ET';
  draw('wchart', {
    type: 'line',
    data: { datasets: [
      { label: `${j.symbol} (token)`, data: token, borderColor: css('--tok'), borderWidth: 2, pointRadius: 0, tension: 0.15 },
      { label: `${j.ticker} (stock)`, data: stock, borderColor: css('--stk'), borderWidth: 2, pointRadius: 0, tension: 0.15, spanGaps: false } ] },
    options: { ...baseOpts({ x: { type: 'linear', ticks: { callback: fmt, maxTicksLimit: 8 } }, y: { ticks: { callback: (v) => `$${v}` } } }),
      interaction: { mode: 'nearest', axis: 'x', intersect: false }, plugins: { legend: { display: false },
        tooltip: { callbacks: { title: (it) => etTime(it[0].parsed.x, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) + ' ET' } } } },
    plugins: [{ ...closedShade, beforeDatasetsDraw: (c) => closedShade.beforeDatasetsDraw(c, null, { ranges, color: document.documentElement.dataset.theme === 'light' ? 'rgba(0,0,0,.05)' : 'rgba(255,255,255,.05)' }) }],
  });
}

// ---------- backtest ----------
async function loadBacktest() {
  const j = await (await fetch('/api/backtest')).json();
  if (j.error) { $('#btinfo').textContent = j.error; return; }
  bt = j.summary; const d = (t) => new Date(t * 1000).toISOString().slice(0, 10);
  $('#btinfo').textContent = `${bt.tokens} tokens · ${bt.sessions.toLocaleString()} token-sessions · ${d(bt.from)} → ${d(bt.to)}`;
  renderBacktest();
  const eq = bt.equityB || [];
  draw('equity', { type: 'line', data: { labels: eq.map((e) => d(e.t)), datasets: [{ data: eq.map((e) => e.eq), borderColor: css('--accent'), backgroundColor: 'transparent', pointRadius: 3, pointBackgroundColor: css('--accent'), tension: 0.1 }] }, options: baseOpts({}) });
  const bins = Array.from({ length: 12 }, (_, i) => -3 + i * 0.5); const cnt = bins.map(() => 0);
  for (const e of eq) { let i = Math.floor((e.r * 100 + 3) / 0.5); i = Math.max(0, Math.min(bins.length - 1, i)); cnt[i]++; }
  draw('hist', { type: 'bar', data: { labels: bins.map((b) => `${b > 0 ? '+' : ''}${b}%`), datasets: [{ data: cnt, backgroundColor: bins.map((b) => (b < 0 ? css('--neg') : css('--pos'))), borderRadius: 4 }] }, options: baseOpts({}) });
  const c = bt.controls;
  const negs = [
    ['Same threshold, ordinary nights', c['A-overnight'], 'Overnight gaps are mostly news being priced in, not drift.'],
    ['Same threshold (adjusted), ordinary nights', c['B-overnight'], 'The dividend-adjusted version fails overnight too.'],
    ['Every post-weekend morning, no gap filter', c['all-post-break-sessions'], 'Buying at 9:00 ET for no reason: costs win.'],
    ['Another issuer (Ondo) on Solana', null, 'Not testable: only 2 of 249 Ondo tokens have a Solana stablecoin pool above $20k.'],
  ];
  $('#neg').innerHTML = negs.map(([t, s, why]) => `<div class="card"><p class="label">${t}</p><p class="v ${cls(s?.mean)}">${s?.n ? pct(s.mean) : 'n/a'}</p><p class="muted small" style="margin:0">${s?.n ? `n ${s.n} · median ${pct(s.median)} · cost 0.6%` : ''}</p><p class="muted small" style="margin:6px 0 0">${why}</p></div>`).join('');
}
function renderBacktest() {
  if (!bt) return;
  const r = bt.rules[rule]; const row = r.byCost[cost];
  $('#ruleText').textContent = `${r.label}. First US session after a 2+ day break, at 9:00 ET; sell 3 hours later. Numbers are net of a ${(cost * 100).toFixed(1)}% round trip.`;
  const a = row.all;
  const k = (l, v, c2 = '') => `<div class="kpi"><p class="label">${l}</p><div class="v ${c2}">${v}</div></div>`;
  $('#kpis').innerHTML = k('trades', a.n || 0) + k('mean', pct(a.mean), cls(a.mean)) + k('median', pct(a.median), cls(a.median)) + k('win rate', a.n ? `${Math.round(a.winRate * 100)}%` : '–') + k('w/o best 3', pct(a.meanWithoutTop3), cls(a.meanWithoutTop3));
  const per = [['early 60%', row.early], ['later half 1', row['late-1']], ['later half 2', row['late-2']]];
  $('#periods').innerHTML = per.map(([l, s]) => { const v = s.mean ?? 0; const w = Math.min(50, Math.abs(v) / 0.02 * 50); return `<div class="pbar"><p class="label">${l}</p><div style="display:flex;justify-content:space-between;font:500 14px var(--mono)"><span class="${cls(s.mean)}">${pct(s.mean)}</span><span class="muted">n ${s.n || 0}</span></div><div class="track"><div class="mid"></div><div class="fill" style="${v >= 0 ? `left:50%;width:${w}%` : `right:50%;width:${w}%`};background:${v >= 0 ? css('--pos') : css('--neg')}"></div></div></div>`; }).join('');
  const ok = ['late-1', 'late-2'].every((p) => row[p].n >= 10 && row[p].mean > 0 && row[p].median > 0);
  const few = ['late-1', 'late-2'].some((p) => (row[p].n || 0) < 10);
  $('#verdict').innerHTML = ok ? '<span class="pos">Holds in both later halves at this cost.</span>' : few ? '<span class="warnc">Too few trades in the later halves to call it either way — that is the honest answer.</span>' : '<span class="neg">Does not hold in both later halves.</span>';
}
document.querySelectorAll('#ruleSeg button').forEach((b) => b.onclick = () => { rule = b.dataset.r; document.querySelectorAll('#ruleSeg button').forEach((x) => x.classList.toggle('on', x === b)); renderBacktest(); });
document.querySelectorAll('#costSeg button').forEach((b) => b.onclick = () => { cost = b.dataset.c; document.querySelectorAll('#costSeg button').forEach((x) => x.classList.toggle('on', x === b)); renderBacktest(); });

// ---------- decision log ----------
async function loadDecisions() {
  const all = await (await fetch('/api/decisions')).json();
  const res = new Map(all.filter((x) => x.kind === 'result').map((x) => [`${x.day}|${x.symbol}`, x.result]));
  const rows = all.filter((x) => x.kind !== 'result').map((x) => ({ ...x, result: res.get(`${x.day}|${x.symbol}`) ?? null })).reverse();
  $('#decisions').innerHTML = rows.length ? rows.slice(0, 60).map((x) => `<div class="trow"><span class="d">${x.day}</span><span class="s">${x.symbol}</span><span class="dec ${x.decision === 'BUY' ? 'buy' : ''}">${x.decision}</span><span class="why muted">${x.reason}</span><span class="res ${cls(x.result)}">${x.result != null ? pct(x.result) : x.decision === 'BUY' ? 'open' : ''}</span></div>`).join('')
    : '<div class="empty">No decisions yet. From the next US session the runner writes one line per token at 9:00 ET — BUY with the rule that fired, or SKIP with the reason.</div>';
}

// ---------- charts helper ----------
function baseOpts(scales) {
  const grid = document.documentElement.dataset.theme === 'light' ? 'rgba(0,0,0,.06)' : 'rgba(255,255,255,.06)';
  Chart.defaults.color = css('--muted'); Chart.defaults.font.family = "'JetBrains Mono', monospace"; Chart.defaults.font.size = 11;
  return { responsive: true, maintainAspectRatio: false, animation: { duration: 500 }, plugins: { legend: { display: false } },
    scales: { x: { grid: { color: grid }, ...(scales.x || {}) }, y: { grid: { color: grid }, ...(scales.y || {}) } } };
}
const specs = {};
function draw(id, spec) { specs[id] = spec; if (charts[id]) charts[id].destroy(); const el = document.getElementById(id); charts[id] = new Chart(el, spec); }
function redrawCharts() { if (live) renderTruth(live); if (sym) loadWeekend(); if (bt) loadBacktest(); }

// ---------- wallet + Jupiter ----------
const provider = () => window.phantom?.solana || (window.solana?.isPhantom ? window.solana : null);
$('#connect').onclick = async () => {
  const p = provider(); if (!p) { modal('Phantom not found', '<p>Install the Phantom wallet extension, then reload this page.</p>'); return; }
  const r = await p.connect(); wallet = r.publicKey.toString(); $('#connect').textContent = `${wallet.slice(0, 4)}…${wallet.slice(-4)}`; if (live) renderCards(live);
};
function modal(title, body, onConfirm) {
  $('#mtitle').textContent = title; $('#mbody').innerHTML = body; $('#modal').hidden = false;
  $('#mconfirm').hidden = !onConfirm; $('#mconfirm').disabled = false;
  $('#mconfirm').onclick = async () => { $('#mconfirm').disabled = true; try { await onConfirm(); } catch (e) { $('#mbody').insertAdjacentHTML('beforeend', `<p class="neg">${e.message}</p>`); } finally { $('#mconfirm').disabled = false; } };
}
$('#mcancel').onclick = $('#mx').onclick = () => { $('#modal').hidden = true; };
async function buy(mint) {
  const x = live.rows.find((r) => r.mint === mint); if (!x || !wallet) return;
  const size = live.sizeUsdc;
  const q = await (await fetch(`https://lite-api.jup.ag/swap/v1/quote?inputMint=${USDC}&outputMint=${mint}&amount=${size * 1e6}&slippageBps=100`)).json();
  if (!q.outAmount) { modal('No route', `<p>${q.error || 'Jupiter returned no route.'}</p>`); return; }
  const dec = x.decimals ?? 8; const amt = Number(q.outAmount) / 10 ** dec; const price = size / amt; const gap = x.stock ? price / x.stock - 1 : null;
  modal(`Buy ${x.symbol}`, `<div class="kv">
    <span>You pay</span><b>${size} USDC</b>
    <span>You receive (quote)</span><b>${amt.toFixed(4)} ${x.symbol}</b>
    <span>Effective price</span><b>$${price.toFixed(2)}</b>
    <span>${x.ticker} reference</span><b>$${x.stock?.toFixed(2)}</b>
    <span>Executable gap</span><b class="${gcls(gap)}">${pct(gap)}</b>
    <span>Usual premium</span><b>${pct(x.typicalGap)}</b>
    <span>Adjusted gap</span><b class="${gcls(gap != null && x.typicalGap != null ? gap - x.typicalGap : null)}">${pct(gap != null && x.typicalGap != null ? gap - x.typicalGap : null)}</b>
    <span>Price impact</span><b>${(Number(q.priceImpactPct) * 100).toFixed(3)}%</b>
    <span>Max slippage</span><b>1.00%</b></div>
    <p class="muted small">There is no automatic exit. The tested rule sells about 3 hours later; expect 0.3–1% round-trip cost. Research tool, not advice.</p>`, async () => {
    const sw = await (await fetch('https://lite-api.jup.ag/swap/v1/swap', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ quoteResponse: q, userPublicKey: wallet, dynamicComputeUnitLimit: true }) })).json();
    if (!sw.swapTransaction) throw new Error(sw.error || 'Jupiter returned no transaction');
    const tx = solanaWeb3.VersionedTransaction.deserialize(Uint8Array.from(atob(sw.swapTransaction), (c) => c.charCodeAt(0)));
    const { signature } = await provider().signAndSendTransaction(tx);
    $('#mbody').innerHTML = `<p>Sent. <a href="https://solscan.io/tx/${signature}" target="_blank" rel="noopener">View on Solscan ↗</a></p>`; $('#mconfirm').hidden = true;
  });
}

// ---------- boot ----------
$('#cards').innerHTML = Array.from({ length: 8 }, () => '<div class="skeleton"></div>').join('');
fetch('/api/info').then((r) => r.json()).then((j) => { $('#keymode').textContent = `· Coingecko: ${j.coingecko}`; }).catch(() => {});
loadLive(); setInterval(loadLive, 60_000); loadBacktest(); loadDecisions();
