/**
 * CoinGecko API + Solana Onchain DEX Data Client
 * Automatically routes to Pro/Analyst API when COINGECKO_PRO_API_KEY is provided,
 * Demo API when COINGECKO_DEMO_API_KEY is provided, or public CoinGecko + GeckoTerminal
 * endpoints for zero-config evaluation.
 */

const PRO_BASE = 'https://pro-api.coingecko.com/api/v3';
const PUBLIC_CG_BASE = 'https://api.coingecko.com/api/v3';
const PUBLIC_GT_BASE = 'https://api.geckoterminal.com/api/v2';

export class CoinGeckoClient {
  constructor(options = {}) {
    this.proApiKey = (options.proApiKey ?? process.env.COINGECKO_PRO_API_KEY ?? '').trim();
    this.demoApiKey = (options.demoApiKey ?? process.env.COINGECKO_DEMO_API_KEY ?? '').trim();
    this.cacheTtlMs = (Number(options.cacheTtlSeconds ?? process.env.CACHE_TTL_SECONDS ?? 180) || 180) * 1000;
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch;
    this.cache = new Map();
    this.inflight = new Map();
  }

  getDataMode() {
    if (this.proApiKey) return 'coingecko-pro-analyst';
    if (this.demoApiKey) return 'coingecko-demo';
    return 'coingecko-public-free';
  }

  _cgHeaders() {
    const h = { Accept: 'application/json', 'User-Agent': 'SolPulse-CoinGecko-Hackathon/1.0' };
    if (this.proApiKey) h['x-cg-pro-api-key'] = this.proApiKey;
    else if (this.demoApiKey) h['x-cg-demo-api-key'] = this.demoApiKey;
    return h;
  }

  _onchainUrl(path) {
    if (this.proApiKey) return `${PRO_BASE}/onchain${path}`;
    return `${PUBLIC_GT_BASE}${path}`;
  }

  _cgUrl(path) {
    if (this.proApiKey) return `${PRO_BASE}${path}`;
    return `${PUBLIC_CG_BASE}${path}`;
  }

  async _fetchJsonCached(key, url, headers) {
    const now = Date.now();
    const hit = this.cache.get(key);
    if (hit && now - hit.ts < this.cacheTtlMs) {
      return { data: hit.data, cached: true, fetchedAt: new Date(hit.ts).toISOString() };
    }
    if (this.inflight.has(key)) {
      return this.inflight.get(key);
    }

    const promise = (async () => {
      let res = await this.fetchImpl(url, { headers, signal: AbortSignal.timeout(15000) });
      if (res.status === 429) {
        await new Promise((r) => setTimeout(r, 2500));
        res = await this.fetchImpl(url, { headers, signal: AbortSignal.timeout(15000) });
      }
      if (!res.ok) {
        if (hit) {
          return { data: hit.data, cached: true, stale: true, fetchedAt: new Date(hit.ts).toISOString() };
        }
        const errText = await res.text().catch(() => '');
        throw new Error(`CoinGecko API HTTP ${res.status} on ${key}: ${errText.slice(0, 140)}`);
      }
      const data = await res.json();
      this.cache.set(key, { data, ts: Date.now() });
      return { data, cached: false, fetchedAt: new Date().toISOString() };
    })();

    this.inflight.set(key, promise);
    try {
      return await promise;
    } finally {
      this.inflight.delete(key);
    }
  }

  async fetchSolanaTrendingPools() {
    const url = this._onchainUrl('/networks/solana/trending_pools?include=base_token,dex&page=1');
    return this._fetchJsonCached('sol_trending_pools', url, this._cgHeaders());
  }

  async fetchSolanaNewPools() {
    const url = this._onchainUrl('/networks/solana/new_pools?include=base_token,dex&page=1');
    return this._fetchJsonCached('sol_new_pools', url, this._cgHeaders());
  }

  async fetchSolanaTopPools() {
    const url = this._onchainUrl('/networks/solana/pools?include=base_token,dex&page=1');
    return this._fetchJsonCached('sol_top_pools', url, this._cgHeaders());
  }

  async fetchSolanaTokenPools(mintAddress) {
    const safeMint = encodeURIComponent(mintAddress);
    const url = this._onchainUrl(`/networks/solana/tokens/${safeMint}/pools?include=base_token,dex&page=1`);
    return this._fetchJsonCached(`sol_token_pools_${safeMint}`, url, this._cgHeaders());
  }

  async fetchCategories() {
    const url = this._cgUrl('/coins/categories?order=market_cap_change_24h_desc');
    return this._fetchJsonCached('cg_categories', url, this._cgHeaders());
  }

  async fetchSolanaEcosystemMarkets() {
    const url = this._cgUrl(
      '/coins/markets?vs_currency=usd&category=solana-ecosystem&order=volume_desc&per_page=15&page=1&sparkline=true&price_change_percentage=24h,7d'
    );
    return this._fetchJsonCached('cg_sol_ecosystem', url, this._cgHeaders());
  }

  async fetchMajorPrices() {
    const url = this._cgUrl(
      '/simple/price?ids=solana,bitcoin,ethereum&vs_currencies=usd&include_24hr_change=true&include_market_cap=true&include_24hr_vol=true'
    );
    return this._fetchJsonCached('cg_major_prices', url, this._cgHeaders());
  }
}
