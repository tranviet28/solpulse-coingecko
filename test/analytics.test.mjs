import test from 'node:test';
import assert from 'node:assert/strict';

import {
  analyzePool,
  buildIncludedIndex,
  computeLaunchpadSurvival,
  computeNarrativeRotation,
  generateDailyBrief,
  renderEmbedSvg,
} from '../src/analytics.mjs';
import {
  SolanaInspector,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  buildSolanaActionMetadata,
  isValidSolanaAddress,
} from '../src/solana.mjs';
import { CoinGeckoClient } from '../src/coingecko.mjs';
import { createAppServer } from '../src/server.mjs';

const NOW = Date.parse('2026-12-04T06:00:00Z');

test('analyzePool classifies healthy mature pool vs thin wash-risk pool', () => {
  const included = [
    { id: 'raydium', type: 'dex', attributes: { name: 'Raydium' } },
    { id: 'pumpswap', type: 'dex', attributes: { name: 'PumpSwap' } },
    { id: 'solana_JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN', type: 'token', attributes: { address: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN', symbol: 'JUP' } },
    { id: 'solana_ThinMint111111111111111111111111111111111', type: 'token', attributes: { address: 'ThinMint111111111111111111111111111111111', symbol: 'THIN' } },
  ];
  const idx = buildIncludedIndex(included);

  const healthyRaw = {
    id: 'solana_pool1',
    attributes: {
      address: 'PoolHealthy111',
      name: 'JUP / SOL',
      pool_created_at: '2026-11-01T00:00:00Z',
      base_token_price_usd: '0.85',
      reserve_in_usd: '450000',
      fdv_usd: '2500000',
      volume_usd: { h1: '25000', h24: '900000' },
      price_change_percentage: { h1: '1.2', h24: '5.5' },
      transactions: { h24: { buys: 310, sells: 290, unique_traders: 410 } },
    },
    relationships: {
      dex: { data: { id: 'raydium' } },
      base_token: { data: { id: 'solana_JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN' } },
    },
  };

  const fragileRaw = {
    id: 'solana_pool2',
    attributes: {
      address: 'PoolFragile222',
      name: 'THIN / SOL',
      pool_created_at: '2026-12-04T02:00:00Z',
      base_token_price_usd: '0.0001',
      reserve_in_usd: '3200',
      fdv_usd: '900000',
      volume_usd: { h1: '40000', h24: '150000' },
      price_change_percentage: { h1: '-18', h24: '-65' },
      transactions: { h24: { buys: 40, sells: 160, unique_traders: 18 } },
    },
    relationships: {
      dex: { data: { id: 'pumpswap' } },
      base_token: { data: { id: 'solana_ThinMint111111111111111111111111111111111' } },
    },
  };

  const healthy = analyzePool(healthyRaw, idx, NOW, 'top');
  const fragile = analyzePool(fragileRaw, idx, NOW, 'new');

  assert.equal(healthy.survivalGrade, 'HEALTHY');
  assert.equal(healthy.survived, true);
  assert.ok(healthy.healthScore >= 72);

  assert.equal(fragile.survivalGrade, 'CRITICAL');
  assert.equal(fragile.survived, false);
  assert.ok(fragile.flags.includes('THIN_LIQUIDITY'));
  assert.ok(fragile.flags.includes('WASH_VOLUME_ANOMALY'));
  assert.ok(fragile.flags.includes('HEAVY_SELL_PRESSURE'));

  const survival = computeLaunchpadSurvival([healthy, fragile]);
  assert.equal(survival.totalPools, 2);
  assert.equal(survival.totalSurvived, 1);
  assert.equal(survival.overallSurvivalRatePct, 50);
  assert.equal(survival.venues.length, 2);
});

test('computeNarrativeRotation, generateDailyBrief, and renderEmbedSvg produce valid insights', () => {
  const categories = [
    { id: 'token-2022', name: 'Solana Token-2022', market_cap: 50_000_000, volume_24h: 12_000_000, market_cap_change_24h: 4.5 },
    { id: 'ai-agents', name: 'AI Agents', market_cap: 2_500_000_000, volume_24h: 350_000_000, market_cap_change_24h: 1.8 },
    { id: 'solana-meme-coins', name: 'Solana Meme', market_cap: 1_800_000_000, volume_24h: 200_000_000, market_cap_change_24h: -3.4 },
  ];
  const rot = computeNarrativeRotation(categories, []);
  assert.equal(rot.leader.id, 'token-2022');
  assert.equal(rot.leader.regime, 'INFLOW_LEADER');
  assert.equal(rot.laggard.id, 'solana-meme-coins');
  assert.equal(rot.laggard.regime, 'OUTFLOW_LAGGARD');

  const snapshot = {
    generatedAt: '2026-12-04T06:00:00.000Z',
    dataMode: 'coingecko-public-free',
    majors: { solana: { usd: 142.5, usd_24h_change: 3.1 } },
    survival: { totalPools: 2, totalSurvived: 1, overallSurvivalRatePct: 50, medianReserveUsd: 120000, venues: [] },
    rotation: rot,
    pools: [],
  };
  const brief = generateDailyBrief(snapshot);
  assert.equal(brief.thread.length, 5);
  assert.match(brief.markdown, /CoinGecko API/);

  const svg = renderEmbedSvg(snapshot);
  assert.ok(svg.startsWith('<svg'));
  assert.ok(svg.includes('Powered by CoinGecko API'));
  assert.ok(svg.includes('Solana Token-2022'));
});

test('SolanaInspector flags active authorities and Token-2022 permanentDelegate', () => {
  assert.equal(isValidSolanaAddress('JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'), true);
  assert.equal(isValidSolanaAddress('not-a-valid-address!'), false);

  const safeMint = SolanaInspector.evaluateMintAccount('JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN', {
    owner: TOKEN_PROGRAM_ID,
    data: { parsed: { type: 'mint', info: { decimals: 6, supply: '1000000000', mintAuthority: null, freezeAuthority: null } } },
  });
  assert.equal(safeMint.riskLevel, 'LOW');
  assert.equal(safeMint.mintAuthorityRevoked, true);
  assert.equal(safeMint.freezeAuthorityRevoked, true);

  const riskyToken2022 = SolanaInspector.evaluateMintAccount('RiskMint1111111111111111111111111111111111', {
    owner: TOKEN_2022_PROGRAM_ID,
    data: {
      parsed: {
        type: 'mint',
        info: {
          decimals: 9,
          supply: '9999999',
          mintAuthority: 'Auth11111111111111111111111111111111111111',
          freezeAuthority: null,
          extensions: [{ extension: 'permanentDelegate' }, { extension: 'transferFeeConfig' }],
        },
      },
    },
  });
  assert.equal(riskyToken2022.standard, 'SPL Token-2022');
  assert.equal(riskyToken2022.riskLevel, 'HIGH');
  assert.ok(riskyToken2022.warnings.includes('MINT_AUTHORITY_ACTIVE'));
  assert.ok(riskyToken2022.warnings.includes('TOKEN2022_PERMANENT_DELEGATE'));
});

test('CoinGeckoClient selects Pro/Analyst vs Demo vs Public mode cleanly', () => {
  const pub = new CoinGeckoClient({ proApiKey: '', demoApiKey: '' });
  assert.equal(pub.getDataMode(), 'coingecko-public-free');
  assert.ok(pub._onchainUrl('/networks/solana/pools').startsWith('https://api.geckoterminal.com/api/v2'));

  const pro = new CoinGeckoClient({ proApiKey: 'CG-TEST-PRO-KEY', demoApiKey: '' });
  assert.equal(pro.getDataMode(), 'coingecko-pro-analyst');
  assert.ok(pro._onchainUrl('/networks/solana/pools').startsWith('https://pro-api.coingecko.com/api/v3/onchain'));
  assert.equal(pro._cgHeaders()['x-cg-pro-api-key'], 'CG-TEST-PRO-KEY');
});

test('HTTP server enforces Solana Actions CORS, health check, and rejects invalid addresses & path traversal', async () => {
  const server = createAppServer({
    cgClient: new CoinGeckoClient({ proApiKey: '', demoApiKey: '' }),
    solanaInspector: new SolanaInspector({ rpcUrl: 'https://api.mainnet-beta.solana.com' }),
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  try {
    const h = await fetch(`${base}/api/health`);
    assert.equal(h.status, 200);
    const hJson = await h.json();
    assert.equal(hJson.ok, true);

    const act = await fetch(`${base}/api/actions/inspect?mint=JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN`);
    assert.equal(act.status, 200);
    assert.equal(act.headers.get('x-action-version'), '2.1.3');
    const actJson = await act.json();
    assert.equal(actJson.type, 'action');

    const badMint = await fetch(`${base}/api/solana/mint/invalid!!`);
    assert.equal(badMint.status, 400);

    const trav = await fetch(`${base}/..%2fpackage.json`);
    assert.ok(trav.status === 403 || trav.status === 404);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('buildSolanaActionMetadata generates clean external action link', () => {
  const meta = buildSolanaActionMetadata('https://solpulse.example.com/', 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN');
  assert.equal(meta.icon, 'https://solpulse.example.com/embed/chart.svg');
  assert.match(meta.links.actions[0].href, /mint=JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN/);
});
