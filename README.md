# SolPulse — Solana Long-Tail Survival, Narrative Rotation & On-Chain Mint Risk Intelligence

> **Track:** CoinGecko × Superteam *Long Tail Hackathon* — **Analytics, Data & Media**  
> **Built:** December 2026 (from scratch during the hackathon)  
> **Data Attribution:** Powered by [CoinGecko API](https://www.coingecko.com/en/api) + Solana Mainnet RPC

SolPulse turns raw Solana long-tail DEX pools, sector market-cap flows, and SPL/Token-2022 mint state into actionable, shareable market intelligence:

1. **Solana DEX & Launchpad Cohort Survival** — Evaluates live trending, newly launched, and top liquidity Solana pools across Orca, Raydium (CLMM), Meteora, PumpSwap, PancakeSwap V3, and Byreal using a deterministic **0–100 Health Score**, liquidity-to-FDV ratio, turnover wash-volume anomaly detection, buy/sell pressure, and cohort survival rate (`>= $10K` reserve and `>= 20` daily swaps).
2. **Narrative Rotation Tracker** — Ranks Solana-relevant CoinGecko categories (`Solana Token-2022`, `DEX Aggregator`, `DeSci Meme`, `AI Agents`, `DePIN`, `RWA`, `Solana Meme`) by 24h market-cap momentum and `Volume / Market Cap` velocity alongside live 7-day sparklines for top Solana ecosystem assets.
3. **Real-Time Solana SPL / Token-2022 Mint & Wallet Auditor** — Queries Solana Mainnet RPC (`getAccountInfo(jsonParsed)` and `getTokenAccountsByOwner`) in parallel with CoinGecko Onchain Pools to verify `mintAuthority`, `freezeAuthority`, and Token-2022 risk extensions (`permanentDelegate`, `transferHook`, `transferFeeConfig`), plus Phantom wallet connect and SOL holdings valuation.
4. **Auto-Written Daily Market Brief & Drop-In Live Embeds** — Generates a zero-hallucination 5-part X/Twitter thread and Markdown newsletter directly from the live snapshot, and serves live embeddable SVG/HTML charts (`/embed/chart.svg`, `/embed/card`) and Solana Actions / Blinks metadata (`/actions.json`, `/api/actions/inspect`).

---

## Screenshots & Demo Video

- **720p Demo Video:** [`demo/solpulse-demo.mp4`](./demo/solpulse-demo.mp4)

### 1. Solana Launchpad & DEX Cohort Survival Dashboard
![Launchpad Survival](./screenshots/01-launchpad-survival.png)

### 2. Solana Sector & Narrative Rotation Tracker
![Narrative Rotation](./screenshots/02-narrative-rotation.png)

### 3. Live Solana Mainnet SPL / Token-2022 Mint & Wallet Auditor
![Solana Mint Auditor](./screenshots/03-solana-mint-auditor.png)

### 4. Auto-Generated Daily Data Story & Drop-In Live Embed Widget
![Daily Brief and Live Embed](./screenshots/04-daily-brief-embed.png)

---

## Quick Start (Zero External Dependencies)

Requires **Node.js 18+** (tested on Node v26.3.0). No `npm install` bloat is needed.

```bash
git clone https://github.com/tranviet28/solpulse-coingecko.git
cd solpulse-coingecko
cp .env.example .env   # Optional: add COINGECKO_PRO_API_KEY for Analyst/Pro tier
npm test               # Run deterministic unit & HTTP security tests (6/6 pass)
npm start              # Opens live app at http://127.0.0.1:4180
```

### Environment Variables (`.env.example`)
- `PORT` — HTTP port (default `4180`).
- `COINGECKO_PRO_API_KEY` — Optional CoinGecko Analyst/Pro API key (`x-cg-pro-api-key`). Automatically upgrades onchain endpoints to `https://pro-api.coingecko.com/api/v3/onchain/...` at higher RPM.
- `COINGECKO_DEMO_API_KEY` — Optional CoinGecko Demo API key (`x-cg-demo-api-key`).
- `SOLANA_RPC_URL` — Optional Solana Mainnet RPC endpoint (defaults to `https://api.mainnet-beta.solana.com`).
- `CACHE_TTL_SECONDS` — In-memory TTL cache duration (default `180` seconds) with in-flight request deduplication and 429 retry resilience.

> **Security:** Never commit `.env` or real API keys. `.env` is strictly ignored by `.gitignore`.

---

## How CoinGecko API Is Used

SolPulse uses **7 live CoinGecko REST & Onchain endpoints** inside [`src/coingecko.mjs`](./src/coingecko.mjs) with automatic tier routing (`Pro/Analyst` → `Demo` → `Public Free`), in-flight deduplication, TTL caching, and graceful partial degradation:

| Endpoint | Role in SolPulse |
|---|---|
| `GET /onchain/networks/solana/trending_pools?include=base_token,dex` | Live trending Solana DEX pools, reserves, 24h swap counts, unique traders |
| `GET /onchain/networks/solana/new_pools?include=base_token,dex` | Newly created Solana launchpad pools for cohort survival & age tracking |
| `GET /onchain/networks/solana/pools?include=base_token,dex` | High-liquidity benchmark pools across Orca, Raydium, Meteora, PumpSwap |
| `GET /onchain/networks/solana/tokens/{mint}/pools` | Cross-references live DEX liquidity when auditing any SPL mint address |
| `GET /coins/categories?order=market_cap_change_24h_desc` | Sector market caps, 24h deltas, and volume velocity for Narrative Rotation |
| `GET /coins/markets?category=solana-ecosystem&sparkline=true` | Top Solana ecosystem assets with 24h/7d performance and 7d sparklines |
| `GET /simple/price?ids=solana,bitcoin,ethereum` | Live SOL spot valuation for KPI strip and Solana wallet balance USD conversion |

---

## How Solana Is Used

1. **Solana Onchain DEX Data (`network = solana`):** Every pool cohort, survival rate, wash-volume anomaly flag, and liquidity depth score is computed directly on Solana DEX pools and SPL mint addresses.
2. **Direct Solana Mainnet RPC Auditing ([`src/solana.mjs`](./src/solana.mjs)):** Clicking **Audit RPC** on any pool (or pasting any Base58 mint) executes a live `getAccountInfo(mint, { encoding: "jsonParsed" })` RPC call to inspect:
   - Program standard (`SPL Token` vs `SPL Token-2022`)
   - `mintAuthority` status (`REVOKED` vs `ACTIVE`)
   - `freezeAuthority` status (`REVOKED` vs `ACTIVE`)
   - Token-2022 risk extensions (`permanentDelegate`, `transferHook`, `transferFeeConfig`)
3. **Phantom Wallet Connect & Portfolio Valuation:** Connects to browser Phantom wallets (or accepts any Base58 public key) to query `getBalance` + `getTokenAccountsByOwner` across both SPL Token and Token-2022 programs and value SOL holdings live via CoinGecko.
4. **Solana Actions / Blinks Compliance:** Serves `GET /actions.json` and `GET /api/actions/inspect?mint=<ADDRESS>` with standard CORS and `X-Action-Version: 2.1.3` / `X-Blockchain-Ids: solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp` headers.

---

## Live Embed & API Endpoints

- `GET /` — Interactive 4-tab intelligence terminal (supports deep links `?tab=survival|rotation|auditor|brief&mint=<MINT>`)
- `GET /api/snapshot` — Full analyzed JSON snapshot (`survival`, `rotation`, `pools`, `brief`)
- `GET /api/solana/mint/:address` — Combined Solana Mainnet RPC + CoinGecko Onchain pool inspection
- `GET /api/solana/wallet/:address` — Solana Mainnet SOL + SPL/Token-2022 balances valued in USD
- `GET /embed/chart.svg` — Always-live embeddable SVG chart for blogs, Substack, Ghost, or GitHub READMEs
- `GET /embed/card` — Drop-in responsive iframe widget
- `GET /actions.json` & `GET /api/actions/inspect` — Solana Actions / Blinks endpoints

---

## Attribution

All cryptocurrency prices, sector categories, ecosystem market metrics, and Solana DEX pool data are **Powered by [CoinGecko API](https://www.coingecko.com/en/api)**.
