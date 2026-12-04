/**
 * Real Solana Mainnet RPC Inspector & Solana Actions (Blinks) helper
 * Verifies SPL / Token-2022 mintAuthority, freezeAuthority, supply, extensions,
 * and wallet SPL holdings directly against Solana Mainnet RPC.
 */

const BASE58_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
export const TOKEN_PROGRAM_ID = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
export const TOKEN_2022_PROGRAM_ID = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';

export function isValidSolanaAddress(addr) {
  return typeof addr === 'string' && BASE58_RE.test(addr.trim());
}

export class SolanaInspector {
  constructor(options = {}) {
    this.rpcUrl = (options.rpcUrl ?? process.env.SOLANA_RPC_URL ?? 'https://api.mainnet-beta.solana.com').trim();
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch;
  }

  async _rpc(method, params) {
    const res = await this.fetchImpl(this.rpcUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      signal: AbortSignal.timeout(12000),
    });
    if (!res.ok) throw new Error(`Solana RPC HTTP ${res.status}`);
    const body = await res.json();
    if (body.error) throw new Error(`Solana RPC error: ${body.error.message}`);
    return body.result;
  }

  static evaluateMintAccount(mintAddress, accountValue) {
    if (!accountValue) {
      return {
        mintAddress,
        exists: false,
        riskLevel: 'UNKNOWN',
        warnings: ['ACCOUNT_NOT_FOUND_ON_MAINNET'],
      };
    }

    const owner = accountValue.owner ?? '';
    const parsed = accountValue.data?.parsed;
    const info = parsed?.info ?? {};
    const isToken2022 = owner === TOKEN_2022_PROGRAM_ID;
    const isSplToken = owner === TOKEN_PROGRAM_ID || isToken2022;

    if (!isSplToken || parsed?.type !== 'mint') {
      return {
        mintAddress,
        exists: true,
        isMint: false,
        ownerProgram: owner,
        riskLevel: 'INVALID',
        warnings: ['NOT_AN_SPL_MINT_ACCOUNT'],
      };
    }

    const mintAuthority = info.mintAuthority ?? null;
    const freezeAuthority = info.freezeAuthority ?? null;
    const decimals = Number(info.decimals ?? 0);
    const rawSupply = String(info.supply ?? '0');
    const extensions = Array.isArray(info.extensions) ? info.extensions : [];

    const warnings = [];
    let riskScore = 0;

    if (mintAuthority) {
      warnings.push('MINT_AUTHORITY_ACTIVE');
      riskScore += 45;
    }
    if (freezeAuthority) {
      warnings.push('FREEZE_AUTHORITY_ACTIVE');
      riskScore += 40;
    }

    const extensionNames = extensions.map((e) => e.extension).filter(Boolean);
    if (extensionNames.includes('permanentDelegate')) {
      warnings.push('TOKEN2022_PERMANENT_DELEGATE');
      riskScore += 50;
    }
    if (extensionNames.includes('transferHook')) {
      warnings.push('TOKEN2022_TRANSFER_HOOK');
      riskScore += 20;
    }
    if (extensionNames.includes('transferFeeConfig')) {
      warnings.push('TOKEN2022_TRANSFER_FEE');
      riskScore += 15;
    }

    let riskLevel = 'LOW';
    if (riskScore >= 50) riskLevel = 'HIGH';
    else if (riskScore >= 20) riskLevel = 'MEDIUM';

    return {
      mintAddress,
      exists: true,
      isMint: true,
      standard: isToken2022 ? 'SPL Token-2022' : 'SPL Token',
      ownerProgram: owner,
      decimals,
      rawSupply,
      mintAuthority,
      freezeAuthority,
      mintAuthorityRevoked: mintAuthority === null,
      freezeAuthorityRevoked: freezeAuthority === null,
      extensions: extensionNames,
      riskScore: Math.min(100, riskScore),
      riskLevel,
      warnings,
    };
  }

  async inspectMint(mintAddress) {
    if (!isValidSolanaAddress(mintAddress)) {
      throw new Error('Invalid Solana Base58 mint address');
    }
    const result = await this._rpc('getAccountInfo', [mintAddress.trim(), { encoding: 'jsonParsed' }]);
    return SolanaInspector.evaluateMintAccount(mintAddress.trim(), result?.value ?? null);
  }

  async inspectWallet(walletAddress) {
    if (!isValidSolanaAddress(walletAddress)) {
      throw new Error('Invalid Solana Base58 wallet address');
    }
    const addr = walletAddress.trim();
    const [balRes, splRes, t22Res] = await Promise.all([
      this._rpc('getBalance', [addr]),
      this._rpc('getTokenAccountsByOwner', [addr, { programId: TOKEN_PROGRAM_ID }, { encoding: 'jsonParsed' }]),
      this._rpc('getTokenAccountsByOwner', [addr, { programId: TOKEN_2022_PROGRAM_ID }, { encoding: 'jsonParsed' }]).catch(() => ({ value: [] })),
    ]);

    const lamports = Number(balRes?.value ?? 0);
    const solBalance = lamports / 1e9;
    const allTokenAccounts = [...(splRes?.value ?? []), ...(t22Res?.value ?? [])];

    const holdings = allTokenAccounts
      .map((acc) => {
        const info = acc?.account?.data?.parsed?.info ?? {};
        const amt = info.tokenAmount ?? {};
        return {
          mint: info.mint ?? '',
          uiAmount: Number(amt.uiAmount ?? 0),
          decimals: Number(amt.decimals ?? 0),
          standard: acc?.account?.owner === TOKEN_2022_PROGRAM_ID ? 'Token-2022' : 'SPL',
        };
      })
      .filter((h) => h.mint && h.uiAmount > 0)
      .sort((a, b) => b.uiAmount - a.uiAmount)
      .slice(0, 25);

    return {
      walletAddress: addr,
      solBalance: Number(solBalance.toFixed(6)),
      tokenCount: holdings.length,
      holdings,
    };
  }
}

export function buildSolanaActionMetadata(baseUrl, mintAddress = '') {
  const safeBase = String(baseUrl || '').replace(/\/+$/, '');
  const label = mintAddress ? `Audit ${mintAddress.slice(0, 6)}...` : 'Inspect SPL Mint Risk';
  return {
    type: 'action',
    icon: `${safeBase}/embed/chart.svg`,
    title: 'SolPulse — Solana Long-Tail Risk & CoinGecko Analytics',
    description:
      'Inspect live Solana SPL / Token-2022 mint & freeze authorities alongside CoinGecko on-chain liquidity survival scores.',
    label,
    links: {
      actions: [
        {
          type: 'external-link',
          label: 'Open Live SolPulse Terminal',
          href: `${safeBase}/?mint=${encodeURIComponent(mintAddress || 'So11111111111111111111111111111111111111112')}`,
        },
      ],
    },
  };
}
