import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { CoinGeckoClient } from './coingecko.mjs';
import {
  analyzePool,
  buildIncludedIndex,
  computeLaunchpadSurvival,
  computeNarrativeRotation,
  generateDailyBrief,
  renderEmbedSvg,
} from './analytics.mjs';
import { SolanaInspector, buildSolanaActionMetadata, isValidSolanaAddress } from './solana.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.resolve(ROOT_DIR, 'public');

function loadDotEnv(envPath) {
  if (!fs.existsSync(envPath)) return;
  const raw = fs.readFileSync(envPath, 'utf8');
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim();
    if (!(key in process.env)) process.env[key] = val;
  }
}

loadDotEnv(path.join(ROOT_DIR, '.env'));

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
};

const ACTION_CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, Accept-Encoding',
  'X-Action-Version': '2.1.3',
  'X-Blockchain-Ids': 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp',
};

function sendJson(res, status, obj, extraHeaders = {}) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'public, max-age=30',
    ...extraHeaders,
  });
  res.end(body);
}

export async function buildLiveSnapshot(cgClient) {
  const isFree = cgClient.getDataMode() === 'coingecko-public-free';
  const delay = (ms) => new Promise((r) => setTimeout(r, ms));

  const onchainPromise = Promise.allSettled([
    cgClient.fetchSolanaTrendingPools(),
    cgClient.fetchSolanaNewPools(),
    cgClient.fetchSolanaTopPools(),
  ]);

  let cgResults;
  if (isFree) {
    const r3 = await cgClient.fetchCategories().then((value) => ({ status: 'fulfilled', value }), (reason) => ({ status: 'rejected', reason }));
    await delay(500);
    const r4 = await cgClient.fetchSolanaEcosystemMarkets().then((value) => ({ status: 'fulfilled', value }), (reason) => ({ status: 'rejected', reason }));
    await delay(500);
    const r5 = await cgClient.fetchMajorPrices().then((value) => ({ status: 'fulfilled', value }), (reason) => ({ status: 'rejected', reason }));
    cgResults = [r3, r4, r5];
  } else {
    cgResults = await Promise.allSettled([
      cgClient.fetchCategories(),
      cgClient.fetchSolanaEcosystemMarkets(),
      cgClient.fetchMajorPrices(),
    ]);
  }

  const results = [...(await onchainPromise), ...cgResults];

  const warnings = [];
  const val = (idx, label, fallback) => {
    if (results[idx].status === 'fulfilled') return results[idx].value;
    warnings.push(`${label}: ${results[idx].reason?.message || 'unavailable'}`);
    return { data: fallback };
  };

  const trendingRes = val(0, 'trending_pools', { data: [], included: [] });
  const newRes = val(1, 'new_pools', { data: [], included: [] });
  const topRes = val(2, 'top_pools', { data: [], included: [] });
  const catsRes = val(3, 'categories', []);
  const ecoRes = val(4, 'ecosystem_markets', []);
  const majorsRes = val(5, 'major_prices', {});

  const nowMs = Date.now();
  const seenPools = new Map();
  const ingest = (resObj, tag) => {
    const idx = buildIncludedIndex(resObj?.data?.included ?? []);
    for (const rawPool of resObj?.data?.data ?? []) {
      const analyzed = analyzePool(rawPool, idx, nowMs, tag);
      if (!analyzed.poolAddress) continue;
      if (!seenPools.has(analyzed.poolAddress)) {
        seenPools.set(analyzed.poolAddress, analyzed);
      }
    }
  };

  ingest(trendingRes, 'trending');
  ingest(newRes, 'new_launch');
  ingest(topRes, 'top_liquidity');

  const pools = Array.from(seenPools.values());
  const survival = computeLaunchpadSurvival(pools);
  const rotation = computeNarrativeRotation(catsRes?.data ?? [], ecoRes?.data ?? []);

  const snapshot = {
    generatedAt: new Date(nowMs).toISOString(),
    dataMode: cgClient.getDataMode(),
    warnings,
    attribution: {
      provider: 'CoinGecko API',
      url: 'https://www.coingecko.com/en/api',
    },
    majors: majorsRes?.data ?? {},
    survival,
    rotation,
    pools,
  };
  snapshot.brief = generateDailyBrief(snapshot);
  return snapshot;
}

export function createAppServer({ cgClient = new CoinGeckoClient(), solanaInspector = new SolanaInspector() } = {}) {
  return http.createServer(async (req, res) => {
    try {
      const urlObj = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      const pathname = urlObj.pathname;

      if (req.method === 'OPTIONS') {
        res.writeHead(204, ACTION_CORS_HEADERS);
        res.end();
        return;
      }

      if (pathname === '/api/health') {
        return sendJson(res, 200, {
          ok: true,
          service: 'solpulse-coingecko',
          dataMode: cgClient.getDataMode(),
          solanaRpc: solanaInspector.rpcUrl,
          time: new Date().toISOString(),
        });
      }

      if (pathname === '/actions.json') {
        return sendJson(
          res,
          200,
          {
            rules: [
              { pathPattern: '/api/actions/*', apiPath: '/api/actions/*' },
              { pathPattern: '/inspect/*', apiPath: '/api/actions/inspect' },
            ],
          },
          ACTION_CORS_HEADERS
        );
      }

      if (pathname === '/api/actions/inspect') {
        const mint = urlObj.searchParams.get('mint') || '';
        const proto = req.headers['x-forwarded-proto'] || 'http';
        const baseUrl = `${proto}://${req.headers.host || 'localhost:4180'}`;
        return sendJson(res, 200, buildSolanaActionMetadata(baseUrl, mint), ACTION_CORS_HEADERS);
      }

      if (pathname === '/api/snapshot') {
        const snapshot = await buildLiveSnapshot(cgClient);
        return sendJson(res, 200, snapshot);
      }

      if (pathname === '/embed/chart.svg') {
        const snapshot = await buildLiveSnapshot(cgClient);
        const svg = renderEmbedSvg(snapshot);
        res.writeHead(200, {
          'Content-Type': 'image/svg+xml; charset=utf-8',
          'Cache-Control': 'public, max-age=60',
          'Access-Control-Allow-Origin': '*',
        });
        res.end(svg);
        return;
      }

      if (pathname === '/embed/card') {
        const snapshot = await buildLiveSnapshot(cgClient);
        const svg = renderEmbedSvg(snapshot);
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'public, max-age=60',
        });
        res.end(
          `<!doctype html><html><head><meta charset="utf-8"><title>SolPulse Live Embed</title><style>body{margin:0;background:transparent;display:flex;justify-content:center;align-items:center}</style></head><body>${svg}</body></html>`
        );
        return;
      }

      if (pathname.startsWith('/api/solana/mint/')) {
        const mint = decodeURIComponent(pathname.slice('/api/solana/mint/'.length)).trim();
        if (!isValidSolanaAddress(mint)) {
          return sendJson(res, 400, { error: 'Invalid Solana Base58 mint address' });
        }
        const [onchain, tokenPoolsRes] = await Promise.all([
          solanaInspector.inspectMint(mint),
          cgClient.fetchSolanaTokenPools(mint).catch(() => ({ data: { data: [], included: [] } })),
        ]);
        const idx = buildIncludedIndex(tokenPoolsRes?.data?.included ?? []);
        const pools = (tokenPoolsRes?.data?.data ?? []).slice(0, 5).map((p) => analyzePool(p, idx, Date.now(), 'mint_lookup'));
        return sendJson(res, 200, {
          onchain,
          coingeckoPools: pools,
          attribution: 'Powered by CoinGecko API + Solana Mainnet RPC',
        });
      }

      if (pathname.startsWith('/api/solana/wallet/')) {
        const wallet = decodeURIComponent(pathname.slice('/api/solana/wallet/'.length)).trim();
        if (!isValidSolanaAddress(wallet)) {
          return sendJson(res, 400, { error: 'Invalid Solana Base58 wallet address' });
        }
        const [walletData, majorsRes] = await Promise.all([
          solanaInspector.inspectWallet(wallet),
          cgClient.fetchMajorPrices().catch(() => ({ data: {} })),
        ]);
        const solUsd = Number(majorsRes?.data?.solana?.usd ?? 0);
        return sendJson(res, 200, {
          ...walletData,
          solPriceUsd: solUsd,
          solValueUsd: Number((walletData.solBalance * solUsd).toFixed(2)),
          attribution: 'Powered by CoinGecko API + Solana Mainnet RPC',
        });
      }

      // Static file server (strictly confined to PUBLIC_DIR)
      const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
      const resolved = path.resolve(PUBLIC_DIR, rel);
      if (resolved !== PUBLIC_DIR && !resolved.startsWith(PUBLIC_DIR + path.sep)) {
        return sendJson(res, 403, { error: 'Forbidden' });
      }
      if (!fs.existsSync(resolved) || fs.statSync(resolved).isDirectory()) {
        return sendJson(res, 404, { error: 'Not found' });
      }
      const ext = path.extname(resolved).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
      fs.createReadStream(resolved).pipe(res);
    } catch (err) {
      sendJson(res, 500, { error: err?.message || 'Internal Server Error' });
    }
  });
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const port = Number(process.env.PORT || 4180);
  const server = createAppServer();
  server.listen(port, '127.0.0.1', () => {
    console.log(`SolPulse server listening on http://127.0.0.1:${port}`);
  });
}
