/**
 * Deterministic Solana Long-Tail Survival, Liquidity Depth & Narrative Rotation Analytics Engine
 */

export function toNum(val, fallback = 0) {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

export function buildIncludedIndex(included = []) {
  const map = new Map();
  for (const item of included) {
    if (item && item.id) map.set(item.id, item);
  }
  return map;
}

export function analyzePool(pool, includedMap = new Map(), nowMs = Date.now(), sourceTag = 'trending') {
  const a = pool?.attributes ?? {};
  const rel = pool?.relationships ?? {};

  const dexId = rel?.dex?.data?.id ?? 'unknown';
  const dexObj = includedMap.get(dexId);
  const dexName = dexObj?.attributes?.name ?? dexId;

  const baseId = rel?.base_token?.data?.id ?? '';
  const baseObj = includedMap.get(baseId);
  const baseMint = baseObj?.attributes?.address ?? (baseId.startsWith('solana_') ? baseId.slice(7) : '');
  const baseSymbol = baseObj?.attributes?.symbol ?? (a.name ? a.name.split('/')[0].trim() : 'UNKNOWN');
  const baseImage = baseObj?.attributes?.image_url ?? null;

  const reserveUsd = toNum(a.reserve_in_usd, 0);
  const fdvUsd = toNum(a.fdv_usd, toNum(a.market_cap_usd, 0));
  const volume24h = toNum(a.volume_usd?.h24, 0);
  const volume1h = toNum(a.volume_usd?.h1, 0);
  const priceUsd = toNum(a.base_token_price_usd, 0);
  const chg1h = toNum(a.price_change_percentage?.h1, 0);
  const chg24h = toNum(a.price_change_percentage?.h24, 0);

  const tx24 = a.transactions?.h24 ?? {};
  const buys24h = toNum(tx24.buys, 0);
  const sells24h = toNum(tx24.sells, 0);
  const totalTxns24h = buys24h + sells24h;
  const uniqueTraders24h = toNum(tx24.unique_traders, toNum(tx24.buyers, 0) + toNum(tx24.sellers, 0));

  const createdMs = a.pool_created_at ? Date.parse(a.pool_created_at) : NaN;
  const ageHours = Number.isFinite(createdMs) ? Math.max(0, (nowMs - createdMs) / 3_600_000) : null;

  const liquidityToFdvPct = fdvUsd > 0 ? (reserveUsd / fdvUsd) * 100 : 0;
  const turnoverRatio24h = reserveUsd > 0 ? volume24h / reserveUsd : 0;
  const buyPressurePct = totalTxns24h > 0 ? (buys24h / totalTxns24h) * 100 : 50;
  const traderDiversityRatio = totalTxns24h > 0 ? Math.min(1, uniqueTraders24h / totalTxns24h) : 0;

  // Composite Survival & Health Score (0..100)
  let score = 50;
  const flags = [];

  if (reserveUsd >= 100_000) {
    score += 20;
    flags.push('DEEP_LIQUIDITY');
  } else if (reserveUsd >= 25_000) {
    score += 10;
  } else if (reserveUsd < 10_000) {
    score -= 22;
    flags.push('THIN_LIQUIDITY');
  }

  if (liquidityToFdvPct >= 10) {
    score += 10;
  } else if (fdvUsd > 0 && liquidityToFdvPct < 2) {
    score -= 12;
    flags.push('LOW_FLOAT_FDV_SKEW');
  }

  if (ageHours !== null) {
    if (ageHours >= 168) score += 12; // >= 7 days survived
    else if (ageHours < 24) {
      score -= 8;
      flags.push('FRESH_LAUNCH_<24H');
    }
  }

  if (turnoverRatio24h > 25 && traderDiversityRatio < 0.25) {
    score -= 18;
    flags.push('WASH_VOLUME_ANOMALY');
  } else if (turnoverRatio24h >= 0.5 && turnoverRatio24h <= 15 && totalTxns24h >= 40) {
    score += 8;
  }

  if (buyPressurePct < 35 && totalTxns24h >= 20) {
    score -= 10;
    flags.push('HEAVY_SELL_PRESSURE');
  } else if (buyPressurePct >= 45 && buyPressurePct <= 68 && totalTxns24h >= 30) {
    score += 6;
  }

  if (totalTxns24h < 15) {
    score -= 10;
    flags.push('STAGNANT_FLOW');
  }

  const healthScore = Math.max(0, Math.min(100, Math.round(score)));
  let survivalGrade = 'SPECULATIVE';
  if (healthScore >= 72) survivalGrade = 'HEALTHY';
  else if (healthScore < 40) survivalGrade = 'CRITICAL';
  else if (healthScore < 55) survivalGrade = 'FRAGILE';

  const survived = reserveUsd >= 10_000 && totalTxns24h >= 20;

  return {
    poolAddress: a.address ?? pool.id ?? '',
    pairName: a.name ?? `${baseSymbol} / SOL`,
    sourceTag,
    dexId,
    dexName,
    baseMint,
    baseSymbol,
    baseImage,
    priceUsd,
    reserveUsd,
    fdvUsd,
    volume1h,
    volume24h,
    chg1h,
    chg24h,
    buys24h,
    sells24h,
    totalTxns24h,
    uniqueTraders24h,
    ageHours: ageHours !== null ? Number(ageHours.toFixed(1)) : null,
    liquidityToFdvPct: Number(liquidityToFdvPct.toFixed(2)),
    turnoverRatio24h: Number(turnoverRatio24h.toFixed(2)),
    buyPressurePct: Number(buyPressurePct.toFixed(1)),
    traderDiversityRatio: Number(traderDiversityRatio.toFixed(2)),
    healthScore,
    survivalGrade,
    survived,
    flags,
  };
}

export function median(values) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

export function computeLaunchpadSurvival(analyzedPools) {
  const byDex = new Map();
  for (const p of analyzedPools) {
    const key = p.dexName || p.dexId || 'Unknown';
    if (!byDex.has(key)) byDex.set(key, []);
    byDex.get(key).push(p);
  }

  const venues = [];
  for (const [dexName, items] of byDex.entries()) {
    const survivedCount = items.filter((i) => i.survived).length;
    const totalVolume24h = items.reduce((s, i) => s + i.volume24h, 0);
    const totalReserveUsd = items.reduce((s, i) => s + i.reserveUsd, 0);
    const avgHealthScore = items.reduce((s, i) => s + i.healthScore, 0) / items.length;
    const washFlagCount = items.filter((i) => i.flags.includes('WASH_VOLUME_ANOMALY')).length;
    venues.push({
      dexName,
      poolCount: items.length,
      survivedCount,
      survivalRatePct: Number(((survivedCount / items.length) * 100).toFixed(1)),
      medianReserveUsd: Number(median(items.map((i) => i.reserveUsd)).toFixed(2)),
      totalReserveUsd: Number(totalReserveUsd.toFixed(2)),
      totalVolume24h: Number(totalVolume24h.toFixed(2)),
      avgHealthScore: Number(avgHealthScore.toFixed(1)),
      washFlagCount,
    });
  }

  venues.sort((a, b) => b.totalVolume24h - a.totalVolume24h || b.poolCount - a.poolCount);

  const totalPools = analyzedPools.length;
  const totalSurvived = analyzedPools.filter((p) => p.survived).length;
  return {
    totalPools,
    totalSurvived,
    overallSurvivalRatePct: totalPools > 0 ? Number(((totalSurvived / totalPools) * 100).toFixed(1)) : 0,
    medianReserveUsd: Number(median(analyzedPools.map((p) => p.reserveUsd)).toFixed(2)),
    venues,
  };
}

const TARGET_NARRATIVE_IDS = new Set([
  'solana-ecosystem',
  'token-2022',
  'solana-meme-coins',
  'ai-agents',
  'artificial-intelligence',
  'depin',
  'real-world-assets-rwa',
  'dex-aggregator',
  'decentralized-exchange',
  'liquid-staking-tokens',
  'desci-meme',
  'payments',
]);

export function computeNarrativeRotation(categories = [], ecosystemCoins = []) {
  const selected = categories
    .filter((c) => c && (TARGET_NARRATIVE_IDS.has(c.id) || String(c.id).includes('solana')))
    .filter((c) => toNum(c.market_cap, 0) > 1_000_000)
    .map((c) => {
      const mcap = toNum(c.market_cap, 0);
      const vol24h = toNum(c.volume_24h, 0);
      const chg24h = toNum(c.market_cap_change_24h, 0);
      const velocityPct = mcap > 0 ? (vol24h / mcap) * 100 : 0;
      // Rotation Momentum Score blends 24h market cap delta + turnover velocity
      const rotationScore = Number((chg24h * 2.5 + Math.min(velocityPct, 40) * 0.35).toFixed(2));
      let regime = 'HOLDING';
      if (chg24h > 0 && rotationScore >= 3) regime = 'INFLOW_LEADER';
      else if (chg24h <= -1.5) regime = 'OUTFLOW_LAGGARD';
      return {
        id: c.id,
        name: c.name,
        marketCapUsd: mcap,
        volume24hUsd: vol24h,
        change24hPct: Number(chg24h.toFixed(2)),
        velocityPct: Number(velocityPct.toFixed(2)),
        rotationScore,
        regime,
      };
    });

  // Deduplicate by id and rank by rotationScore desc
  const dedup = Array.from(new Map(selected.map((s) => [s.id, s])).values());
  dedup.sort((a, b) => b.rotationScore - a.rotationScore);

  const topMovers = ecosystemCoins.slice(0, 12).map((c) => ({
    id: c.id,
    symbol: String(c.symbol ?? '').toUpperCase(),
    name: c.name,
    image: c.image,
    priceUsd: toNum(c.current_price, 0),
    marketCapUsd: toNum(c.market_cap, 0),
    volume24hUsd: toNum(c.total_volume, 0),
    change24hPct: Number(toNum(c.price_change_percentage_24h, 0).toFixed(2)),
    change7dPct: Number(toNum(c.price_change_percentage_7d_in_currency, 0).toFixed(2)),
    sparkline: Array.isArray(c.sparkline_in_7d?.price) ? c.sparkline_in_7d.price.slice(-24) : [],
  }));

  return {
    narratives: dedup.slice(0, 10),
    leader: dedup[0] ?? null,
    laggard: dedup[dedup.length - 1] ?? null,
    topEcosystemCoins: topMovers,
  };
}

export function fmtUsd(n) {
  const num = toNum(n, 0);
  if (num >= 1e9) return `$${(num / 1e9).toFixed(2)}B`;
  if (num >= 1e6) return `$${(num / 1e6).toFixed(2)}M`;
  if (num >= 1e3) return `$${(num / 1e3).toFixed(1)}K`;
  return `$${num.toFixed(2)}`;
}

export function generateDailyBrief(snapshot) {
  const sol = snapshot.majors?.solana ?? {};
  const solPrice = toNum(sol.usd, 0);
  const solChg = toNum(sol.usd_24h_change, 0);
  const surv = snapshot.survival;
  const rot = snapshot.rotation;
  const topVenue = surv.venues[0];
  const healthiestPool = [...snapshot.pools].sort((a, b) => b.healthScore - a.healthScore)[0];
  const riskiestPool = [...snapshot.pools].sort((a, b) => a.healthScore - b.healthScore)[0];

  const headline = `SolPulse Daily: SOL at $${solPrice.toFixed(2)} (${solChg >= 0 ? '+' : ''}${solChg.toFixed(2)}%), ${surv.overallSurvivalRatePct}% Long-Tail Pool Survival & ${rot.leader?.name ?? 'Solana'} Leading Rotation`;

  const thread = [
    `1/ ${headline}\n\nLive on-chain liquidity & sector rotation snapshot across ${surv.totalPools} active Solana pools.\nData powered by @coingecko_api.`,
    `2/ Launchpad & DEX Survival:\n- Overall pool survival (>= $10K reserve & >= 20 txns/24h): ${surv.overallSurvivalRatePct}% (${surv.totalSurvived}/${surv.totalPools})\n- Median pool reserve: ${fmtUsd(surv.medianReserveUsd)}\n${topVenue ? `- Volume leader: ${topVenue.dexName} (${fmtUsd(topVenue.totalVolume24h)} 24h vol across ${topVenue.poolCount} pools, ${topVenue.survivalRatePct}% survival)` : ''}`,
    `3/ Narrative Rotation:\n${rot.leader ? `- Leading sector: ${rot.leader.name} (${rot.leader.change24hPct >= 0 ? '+' : ''}${rot.leader.change24hPct}% 24h, ${rot.leader.velocityPct}% Vol/MCap velocity)` : ''}\n${rot.laggard ? `- Lagging sector: ${rot.laggard.name} (${rot.laggard.change24hPct >= 0 ? '+' : ''}${rot.laggard.change24hPct}% 24h)` : ''}`,
    `4/ Tail Extremes (Live Risk Radar):\n${healthiestPool ? `- Strongest structure: ${healthiestPool.pairName} on ${healthiestPool.dexName} (Score ${healthiestPool.healthScore}/100, Reserve ${fmtUsd(healthiestPool.reserveUsd)})` : ''}\n${riskiestPool ? `- Fragile / Alert: ${riskiestPool.pairName} on ${riskiestPool.dexName} (Score ${riskiestPool.healthScore}/100, Flags: ${riskiestPool.flags.join(', ') || 'NONE'})` : ''}`,
    `5/ Verify SPL Mint/Freeze authority directly against Solana Mainnet RPC + embed live charts via SolPulse.\nPowered by CoinGecko API (https://www.coingecko.com/en/api).`,
  ];

  const markdown = [
    `# ${headline}`,
    '',
    `> Generated at \`${snapshot.generatedAt}\` | Data mode: \`${snapshot.dataMode}\` | Powered by [CoinGecko API](https://www.coingecko.com/en/api)`,
    '',
    `## Key Findings`,
    `- **Long-Tail Survival Rate:** **${surv.overallSurvivalRatePct}%** (${surv.totalSurvived}/${surv.totalPools} tracked pools maintain >= $10K reserve and >= 20 daily swaps; median liquidity **${fmtUsd(surv.medianReserveUsd)}**).`,
    topVenue
      ? `- **Top Solana Venue by Flow:** **${topVenue.dexName}** captured **${fmtUsd(topVenue.totalVolume24h)}** 24h volume across ${topVenue.poolCount} pools with **${topVenue.survivalRatePct}%** cohort survival.`
      : '',
    rot.leader
      ? `- **Sector Rotation Leader:** **${rot.leader.name}** (${rot.leader.change24hPct >= 0 ? '+' : ''}${rot.leader.change24hPct}% 24h MCap, ${rot.leader.velocityPct}% turnover velocity).`
      : '',
    rot.laggard
      ? `- **Sector Rotation Laggard:** **${rot.laggard.name}** (${rot.laggard.change24hPct >= 0 ? '+' : ''}${rot.laggard.change24hPct}% 24h MCap).`
      : '',
  ]
    .filter(Boolean)
    .join('\n');

  return { headline, thread, markdown };
}

function escapeXml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function renderEmbedSvg(snapshot) {
  const rows = (snapshot.rotation?.narratives ?? []).slice(0, 6);
  const maxAbs = Math.max(2, ...rows.map((r) => Math.abs(r.change24hPct)));
  const width = 720;
  const height = 310;
  const solUsd = toNum(snapshot.majors?.solana?.usd, 0).toFixed(2);
  const survPct = snapshot.survival?.overallSurvivalRatePct ?? 0;

  const bars = rows
    .map((r, idx) => {
      const y = 92 + idx * 31;
      const barW = Math.max(4, Math.round((Math.abs(r.change24hPct) / maxAbs) * 165));
      const isPos = r.change24hPct >= 0;
      const x = isPos ? 410 : 410 - barW;
      const fill = isPos ? '#10b981' : '#f43f5e';
      const label = escapeXml(r.name.slice(0, 26));
      const valText = `${isPos ? '+' : ''}${r.change24hPct.toFixed(2)}%`;
      return `
      <text x="24" y="${y + 15}" fill="#e2e8f0" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="12">${label}</text>
      <rect x="${x}" y="${y + 3}" width="${barW}" height="15" rx="3" fill="${fill}" />
      <text x="595" y="${y + 15}" fill="${fill}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="12" font-weight="600">${valText}</text>
      <text x="665" y="${y + 15}" fill="#94a3b8" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="11">${r.velocityPct.toFixed(1)}%v</text>`;
    })
    .join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <rect width="100%" height="100%" rx="12" fill="#0b1120" stroke="#1e293b" stroke-width="1.5"/>
  <text x="24" y="34" fill="#f8fafc" font-family="system-ui, -apple-system, sans-serif" font-size="17" font-weight="700">SolPulse // Solana Narrative Rotation &amp; Survival</text>
  <text x="24" y="56" fill="#94a3b8" font-family="ui-monospace, monospace" font-size="12">SOL: $${solUsd}  |  Pool Survival: ${survPct}%  |  Updated: ${escapeXml(snapshot.generatedAt.slice(0, 16))}Z</text>
  <line x1="24" y1="72" x2="696" y2="72" stroke="#1e293b" stroke-width="1"/>
  <line x1="410" y1="84" x2="410" y2="274" stroke="#334155" stroke-dasharray="3,3" stroke-width="1"/>
  ${bars}
  <text x="24" y="294" fill="#64748b" font-family="system-ui, sans-serif" font-size="11">Powered by CoinGecko API (coingecko.com/en/api) • Embeddable Live Chart</text>
</svg>`;
}
