let currentSnapshot = null;

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function fmtUsd(n) {
  const num = Number(n || 0);
  if (num >= 1e9) return `$${(num / 1e9).toFixed(2)}B`;
  if (num >= 1e6) return `$${(num / 1e6).toFixed(2)}M`;
  if (num >= 1e3) return `$${(num / 1e3).toFixed(1)}K`;
  if (num >= 1) return `$${num.toFixed(2)}`;
  if (num > 0) return `$${num.toPrecision(4)}`;
  return '$0.00';
}

function fmtPct(n) {
  const num = Number(n || 0);
  const cls = num >= 0 ? 'pos' : 'neg';
  return `<span class="${cls} mono">${num >= 0 ? '+' : ''}${num.toFixed(2)}%</span>`;
}

function sparklineSvg(points) {
  if (!Array.isArray(points) || points.length < 2) return '';
  const min = Math.min(...points);
  const max = Math.max(...points);
  const span = max - min || 1;
  const w = 96;
  const h = 24;
  const coords = points
    .map((v, i) => `${((i / (points.length - 1)) * w).toFixed(1)},${(h - ((v - min) / span) * (h - 4) - 2).toFixed(1)}`)
    .join(' ');
  const color = points[points.length - 1] >= points[0] ? '#10b981' : '#f43f5e';
  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><polyline fill="none" stroke="${color}" stroke-width="1.6" points="${coords}" /></svg>`;
}

function switchTab(tabId) {
  document.querySelectorAll('.tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === tabId));
  document.querySelectorAll('.panel').forEach((p) => p.classList.toggle('active', p.id === `tab-${tabId}`));
}

function renderVenues(venues) {
  const grid = document.getElementById('venueGrid');
  grid.innerHTML = venues
    .slice(0, 6)
    .map(
      (v) => `
      <div class="venue-card">
        <h4>${esc(v.dexName)}</h4>
        <div class="venue-stat">Survival: <strong class="pos">${v.survivalRatePct}%</strong> (${v.survivedCount}/${v.poolCount})</div>
        <div class="venue-stat">24h Vol: <strong>${fmtUsd(v.totalVolume24h)}</strong></div>
        <div class="venue-stat">Median Reserve: ${fmtUsd(v.medianReserveUsd)} | Avg Score: ${v.avgHealthScore}</div>
      </div>`
    )
    .join('');

  const dexSelect = document.getElementById('dexFilter');
  const prev = dexSelect.value;
  dexSelect.innerHTML = '<option value="ALL">All Venues</option>' + venues.map((v) => `<option value="${esc(v.dexName)}">${esc(v.dexName)} (${v.poolCount})</option>`).join('');
  if ([...dexSelect.options].some((o) => o.value === prev)) dexSelect.value = prev;
}

function renderPools() {
  if (!currentSnapshot) return;
  const dex = document.getElementById('dexFilter').value;
  const grade = document.getElementById('gradeFilter').value;
  const filtered = currentSnapshot.pools.filter(
    (p) => (dex === 'ALL' || p.dexName === dex) && (grade === 'ALL' || p.survivalGrade === grade)
  );

  const tbody = document.getElementById('poolTableBody');
  tbody.innerHTML = filtered
    .map(
      (p) => `
      <tr>
        <td>
          <strong>${esc(p.pairName)}</strong><br/>
          <span class="muted mono">${esc(p.baseMint ? p.baseMint.slice(0, 8) + '...' + p.baseMint.slice(-4) : 'n/a')}</span>
        </td>
        <td>${esc(p.dexName)}</td>
        <td><span class="flag-tag">${esc(p.sourceTag)}</span></td>
        <td class="mono">${fmtUsd(p.priceUsd)}<br/>${fmtPct(p.chg24h)}</td>
        <td class="mono">${fmtUsd(p.reserveUsd)}<br/><span class="muted">${p.liquidityToFdvPct}% FDV</span></td>
        <td class="mono">${fmtUsd(p.volume24h)}<br/><span class="muted">${p.turnoverRatio24h}x turn</span></td>
        <td class="mono">${p.buyPressurePct}% buys<br/><span class="muted">${p.totalTxns24h} txns</span></td>
        <td><span class="grade grade-${esc(p.survivalGrade)}">${p.healthScore} · ${esc(p.survivalGrade)}</span></td>
        <td>${p.flags.map((f) => `<span class="flag-tag">${esc(f)}</span>`).join('') || '<span class="muted">CLEAN</span>'}</td>
        <td>${p.baseMint ? `<button class="btn btn-xs inspect-trigger" data-mint="${esc(p.baseMint)}">Audit RPC</button>` : '-'}</td>
      </tr>`
    )
    .join('');

  tbody.querySelectorAll('.inspect-trigger').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mint = btn.dataset.mint;
      document.getElementById('mintInput').value = mint;
      switchTab('auditor');
      inspectMint(mint);
    });
  });
}

function renderRotation(rotation) {
  const maxAbs = Math.max(2, ...rotation.narratives.map((n) => Math.abs(n.change24hPct)));
  document.getElementById('narrativeBars').innerHTML = rotation.narratives
    .map((n) => {
      const w = Math.max(4, Math.min(100, (Math.abs(n.change24hPct) / maxAbs) * 100));
      const color = n.change24hPct >= 0 ? 'var(--accent)' : 'var(--danger)';
      return `
      <div class="bar-row">
        <div><strong>${esc(n.name)}</strong><br/><span class="muted mono">${fmtUsd(n.marketCapUsd)} MCap</span></div>
        <div class="bar-track"><div class="bar-fill" style="width:${w.toFixed(1)}%;background:${color}"></div></div>
        <div class="mono">${fmtPct(n.change24hPct)}<br/><span class="muted">${n.velocityPct}% vel</span></div>
        <div><span class="grade ${n.regime === 'INFLOW_LEADER' ? 'grade-HEALTHY' : n.regime === 'OUTFLOW_LAGGARD' ? 'grade-CRITICAL' : 'grade-SPECULATIVE'}">${esc(n.regime)}</span></div>
      </div>`;
    })
    .join('');

  document.getElementById('ecosystemBody').innerHTML = rotation.topEcosystemCoins
    .map(
      (c) => `
      <tr>
        <td><strong>${esc(c.name)}</strong> <span class="muted mono">${esc(c.symbol)}</span></td>
        <td class="mono">${fmtUsd(c.priceUsd)}</td>
        <td>${fmtPct(c.change24hPct)}</td>
        <td>${fmtPct(c.change7dPct)}</td>
        <td class="mono">${fmtUsd(c.marketCapUsd)}</td>
        <td class="mono">${fmtUsd(c.volume24hUsd)}</td>
        <td>${sparklineSvg(c.sparkline)}</td>
      </tr>`
    )
    .join('');
}

function renderBrief(snapshot) {
  document.getElementById('briefOutput').textContent = snapshot.brief.thread.join('\n\n---\n\n');
  const origin = window.location.origin;
  document.getElementById('embedCode').textContent = `<iframe src="${origin}/embed/card" width="740" height="330" style="border:0;border-radius:12px;" loading="lazy"></iframe>`;
  document.getElementById('embedImg').src = `/embed/chart.svg?t=${Date.now()}`;
}

async function loadSnapshot() {
  const badge = document.getElementById('dataModeBadge');
  badge.textContent = 'Syncing CoinGecko API...';
  try {
    const res = await fetch('/api/snapshot');
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to fetch snapshot');
    currentSnapshot = data;

    badge.textContent = `LIVE · ${data.dataMode}`;
    const sol = data.majors?.solana ?? {};
    document.getElementById('kpiSol').innerHTML = `$${Number(sol.usd || 0).toFixed(2)} ${fmtPct(sol.usd_24h_change)}`;
    document.getElementById('kpiSurvival').innerHTML = `${data.survival.overallSurvivalRatePct}% <span class="muted">(${data.survival.totalSurvived}/${data.survival.totalPools})</span>`;
    document.getElementById('kpiMedianReserve').textContent = fmtUsd(data.survival.medianReserveUsd);
    const leader = data.rotation.leader;
    document.getElementById('kpiLeader').innerHTML = leader ? `${esc(leader.name)} ${fmtPct(leader.change24hPct)}` : '--';

    renderVenues(data.survival.venues);
    renderPools();
    renderRotation(data.rotation);
    renderBrief(data);
  } catch (err) {
    badge.textContent = `Error: ${err.message}`;
  }
}

async function inspectMint(mint) {
  const box = document.getElementById('mintResult');
  box.textContent = 'Querying Solana Mainnet RPC + CoinGecko Onchain Pools...';
  try {
    const res = await fetch(`/api/solana/mint/${encodeURIComponent(mint.trim())}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Inspection failed');
    const o = data.onchain;
    const poolsHtml = (data.coingeckoPools || [])
      .map(
        (p) =>
          `<div class="venue-stat">• ${esc(p.pairName)} (${esc(p.dexName)}): Reserve ${fmtUsd(p.reserveUsd)}, 24h Vol ${fmtUsd(p.volume24h)}, Score ${p.healthScore}/100</div>`
      )
      .join('');
    box.innerHTML = `
      <div><strong>Standard:</strong> ${esc(o.standard || 'Unknown')} &nbsp; <span class="grade grade-${esc(o.riskLevel)}">RISK: ${esc(o.riskLevel)} (${o.riskScore ?? 0}/100)</span></div>
      <div class="mono" style="margin-top:6px">Mint Authority: ${o.mintAuthorityRevoked ? '<span class="pos">REVOKED (Safe)</span>' : '<span class="neg">' + esc(o.mintAuthority) + '</span>'}</div>
      <div class="mono">Freeze Authority: ${o.freezeAuthorityRevoked ? '<span class="pos">REVOKED (Safe)</span>' : '<span class="neg">' + esc(o.freezeAuthority) + '</span>'}</div>
      <div class="mono">Decimals: ${esc(o.decimals)} | Raw Supply: ${esc(o.rawSupply)}</div>
      <div style="margin-top:6px"><strong>Warnings:</strong> ${(o.warnings || []).map((w) => `<span class="flag-tag">${esc(w)}</span>`).join('') || '<span class="pos">NONE</span>'}</div>
      <div style="margin-top:8px"><strong>CoinGecko Onchain Solana Pools:</strong>${poolsHtml || '<div class="muted">No active DEX pools indexed</div>'}</div>
    `;
  } catch (err) {
    box.innerHTML = `<span class="neg">${esc(err.message)}</span>`;
  }
}

async function inspectWallet(wallet) {
  const box = document.getElementById('walletResult');
  box.textContent = 'Fetching Solana Mainnet wallet balances...';
  try {
    const res = await fetch(`/api/solana/wallet/${encodeURIComponent(wallet.trim())}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Wallet lookup failed');
    const rows = (data.holdings || [])
      .map(
        (h) =>
          `<div class="mono" style="margin-top:4px">• ${esc(h.mint.slice(0, 10))}... (${esc(h.standard)}): <strong>${h.uiAmount}</strong> <button class="btn btn-xs wallet-mint-btn" data-mint="${esc(h.mint)}">Audit Mint</button></div>`
      )
      .join('');
    box.innerHTML = `
      <div><strong>SOL Balance:</strong> <span class="mono pos">${data.solBalance} SOL</span> (${fmtUsd(data.solValueUsd)} via CoinGecko)</div>
      <div style="margin-top:6px"><strong>Active SPL / Token-2022 Accounts (${data.tokenCount}):</strong></div>
      ${rows || '<div class="muted">No non-zero SPL token balances found.</div>'}
    `;
    box.querySelectorAll('.wallet-mint-btn').forEach((b) => {
      b.addEventListener('click', () => {
        document.getElementById('mintInput').value = b.dataset.mint;
        inspectMint(b.dataset.mint);
      });
    });
  } catch (err) {
    box.innerHTML = `<span class="neg">${esc(err.message)}</span>`;
  }
}

async function connectPhantom() {
  const provider = window?.solana;
  if (!provider || !provider.isPhantom) {
    switchTab('auditor');
    document.getElementById('walletResult').innerHTML =
      '<span class="muted">Phantom extension not detected in this browser. Paste any Solana Base58 wallet address above to inspect directly on Mainnet RPC.</span>';
    return;
  }
  try {
    const resp = await provider.connect();
    const pubkey = resp.publicKey.toString();
    document.getElementById('connectWalletBtn').textContent = `${pubkey.slice(0, 4)}...${pubkey.slice(-4)}`;
    document.getElementById('walletInput').value = pubkey;
    switchTab('auditor');
    inspectWallet(pubkey);
  } catch (err) {
    console.warn(err);
  }
}

document.querySelectorAll('.tab').forEach((btn) => btn.addEventListener('click', () => switchTab(btn.dataset.tab)));
document.getElementById('dexFilter').addEventListener('change', renderPools);
document.getElementById('gradeFilter').addEventListener('change', renderPools);
document.getElementById('refreshBtn').addEventListener('click', loadSnapshot);
document.getElementById('connectWalletBtn').addEventListener('click', connectPhantom);

document.getElementById('inspectMintBtn').addEventListener('click', () => {
  const v = document.getElementById('mintInput').value.trim();
  if (v) inspectMint(v);
});
document.getElementById('inspectWalletBtn').addEventListener('click', () => {
  const v = document.getElementById('walletInput').value.trim();
  if (v) inspectWallet(v);
});
document.querySelectorAll('.pill').forEach((p) =>
  p.addEventListener('click', () => {
    document.getElementById('mintInput').value = p.dataset.mint;
    inspectMint(p.dataset.mint);
  })
);
document.getElementById('copyThreadBtn').addEventListener('click', async () => {
  if (!currentSnapshot) return;
  await navigator.clipboard.writeText(currentSnapshot.brief.thread.join('\n\n'));
  document.getElementById('copyThreadBtn').textContent = 'Copied X Thread!';
  setTimeout(() => (document.getElementById('copyThreadBtn').textContent = 'Copy X Thread'), 1800);
});
document.getElementById('copyMdBtn').addEventListener('click', async () => {
  if (!currentSnapshot) return;
  await navigator.clipboard.writeText(currentSnapshot.brief.markdown);
  document.getElementById('copyMdBtn').textContent = 'Copied Markdown!';
  setTimeout(() => (document.getElementById('copyMdBtn').textContent = 'Copy Markdown Report'), 1800);
});

const params = new URLSearchParams(window.location.search);
const urlTab = params.get('tab');
const urlMint = params.get('mint');
const urlWallet = params.get('wallet');
if (urlTab && ['survival', 'rotation', 'auditor', 'brief'].includes(urlTab)) {
  switchTab(urlTab);
}
loadSnapshot().then(() => {
  if (urlMint) {
    document.getElementById('mintInput').value = urlMint;
    if (!urlTab) switchTab('auditor');
    inspectMint(urlMint);
  }
  if (urlWallet) {
    document.getElementById('walletInput').value = urlWallet;
    if (!urlTab) switchTab('auditor');
    inspectWallet(urlWallet);
  }
});
