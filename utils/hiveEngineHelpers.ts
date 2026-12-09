/**
 * Hive-Engine Integration
 * Fetches user token balances, market prices (from HE directly), and token metadata (logos/names).
 * Prices come from Hive-Engine market metrics in SWAP.HIVE (~1:1 with HIVE),
 * then converted to USD using the known HIVE price.
 */

export interface HiveEngineToken {
  symbol: string;
  name: string;
  balance: number;          // liquid
  stake: number;            // staked (still owned — counts toward holdings & value)
  stakingEnabled: boolean;  // whether this token supports stake/unstake
  priceUSD: number;
  iconUrl?: string;
}

const DEFAULT_HE_API = 'https://api.hive-engine.com/rpc';

const HE_CONTRACTS_PATH = '/contracts';

const getHeNode = (nodeOverride?: string): string => {
  const base = (nodeOverride || DEFAULT_HE_API).replace(/\/+$/, '');
  return base + HE_CONTRACTS_PATH;
};

/**
 * Fetches user's Hive-Engine token balances
 */
export const fetchHiveEngineBalances = async (username: string, heRpcNode?: string): Promise<any[]> => {
  try {
    const nodeUrl = getHeNode(heRpcNode);
    const response = await fetch(nodeUrl, {
      method: 'POST',
      body: JSON.stringify({
        jsonrpc: '2.0',
        method: 'find',
        params: {
          contract: 'tokens',
          table: 'balances',
          query: { account: username },
          limit: 1000
        },
        id: 1
      }),
      headers: { 'Content-Type': 'application/json' }
    });

    const data = await response.json();

    if (data.error) {
      console.error('Hive-Engine API error:', data.error);
      return [];
    }

    if (!data.result || !Array.isArray(data.result)) {
      console.error('Unexpected Hive-Engine response format:', data);
      return [];
    }

    return data.result;
  } catch (error) {
    console.error('Failed to fetch Hive-Engine balances:', error);
    return [];
  }
};

interface HiveEngineTokenInfo { name: string; logo: string; stakingEnabled: boolean }

/**
 * Fetches token metadata (name, logo, whether staking is enabled) from
 * Hive-Engine for specific symbols. stakingEnabled gates the stake/unstake
 * actions — many tokens (SWAP.HIVE, DEC, SWAP.HBD, …) don't support staking.
 */
const fetchHiveEngineTokenInfo = async (symbols: string[], heRpcNode?: string): Promise<Record<string, HiveEngineTokenInfo>> => {
  if (symbols.length === 0) return {};

  try {
    const nodeUrl = getHeNode(heRpcNode);
    const response = await fetch(nodeUrl, {
      method: 'POST',
      body: JSON.stringify({
        jsonrpc: '2.0',
        method: 'find',
        params: {
          contract: 'tokens',
          table: 'tokens',
          query: { symbol: { $in: symbols } },
          limit: 1000
        },
        id: 2
      }),
      headers: { 'Content-Type': 'application/json' }
    });

    const data = await response.json();
    if (!data.result || !Array.isArray(data.result)) return {};

    const info: Record<string, HiveEngineTokenInfo> = {};
    for (const token of data.result) {
      let logo = '';
      if (token.metadata && typeof token.metadata === 'string') {
        try {
          const meta = JSON.parse(token.metadata);
          logo = meta.icon || '';
        } catch {}
      } else if (token.metadata?.icon) {
        logo = token.metadata.icon;
      }
      info[(token.symbol || '').toUpperCase().trim()] = {
        name: token.name || token.symbol,
        logo,
        stakingEnabled: !!token.stakingEnabled,
      };
    }
    return info;
  } catch (error) {
    console.error('Failed to fetch Hive-Engine token info:', error);
    return {};
  }
};

/**
 * Fetches market prices from Hive-Engine for specific symbols.
 * Returns prices in SWAP.HIVE (pegged ~1:1 to HIVE).
 */
const fetchHiveEngineMarketPrices = async (symbols: string[], heRpcNode?: string): Promise<Record<string, number>> => {
  if (symbols.length === 0) return {};

  try {
    const nodeUrl = getHeNode(heRpcNode);
    const response = await fetch(nodeUrl, {
      method: 'POST',
      body: JSON.stringify({
        jsonrpc: '2.0',
        method: 'find',
        params: {
          contract: 'market',
          table: 'metrics',
          query: { symbol: { $in: symbols } },
          limit: 1000
        },
        id: 3
      }),
      headers: { 'Content-Type': 'application/json' }
    });

    const data = await response.json();
    if (!data.result || !Array.isArray(data.result)) return {};

    const prices: Record<string, number> = {};
    for (const metric of data.result) {
      const price = parseFloat(metric.lastPrice) || 0;
      if (metric.symbol && price > 0) {
        prices[metric.symbol] = price;
      }
    }
    return prices;
  } catch (error) {
    console.error('Failed to fetch Hive-Engine market prices:', error);
    return {};
  }
};

/**
 * Per-symbol token metadata from the tokens table: precision (balance strings
 * don't reliably carry it, so quantities are formatted against this) and
 * stakingEnabled (gates the stake/unstake actions).
 */
interface TokenMeta { precision: number; stakingEnabled: boolean; delegationEnabled: boolean; undelegationCooldown: number }

const fetchHiveEngineTokenMeta = async (
  symbols: string[],
  heRpcNode?: string
): Promise<Record<string, TokenMeta>> => {
  if (symbols.length === 0) return {};
  try {
    const nodeUrl = getHeNode(heRpcNode);
    const response = await fetch(nodeUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0', method: 'find',
        params: { contract: 'tokens', table: 'tokens', query: { symbol: { $in: symbols } }, limit: 1000 },
        id: 7,
      }),
    });
    const data = await response.json();
    const out: Record<string, TokenMeta> = {};
    if (Array.isArray(data.result)) {
      for (const t of data.result) {
        out[(t.symbol || '').toUpperCase().trim()] = {
          precision: typeof t.precision === 'number' ? t.precision : 3,
          stakingEnabled: !!t.stakingEnabled,
          delegationEnabled: !!t.delegationEnabled,
          undelegationCooldown: Number(t.undelegationCooldown) || 0,
        };
      }
    }
    return out;
  } catch {
    return {};
  }
};

export interface HiveEngineHolding {
  symbol: string;
  balance: number;          // liquid — sendable / stakeable
  stake: number;            // staked — unstakeable
  precision: number;
  stakingEnabled: boolean;  // whether stake/unstake is allowed for this token
  delegationsOut: number;   // staked tokens delegated to others (not part of `stake`)
  delegationEnabled: boolean;
  undelegationCooldown: number; // days before undelegated tokens are back in `stake`
}

/**
 * A user's Hive-Engine holdings including both liquid and staked amounts, with
 * token precision and staking support — everything the send/stake/unstake
 * actions need.
 */
export const fetchHiveEngineHoldings = async (username: string, heRpcNode?: string): Promise<HiveEngineHolding[]> => {
  const rows = await fetchHiveEngineBalances(username, heRpcNode);
  const held = rows
    .map(r => ({
      symbol: (r.symbol || '').toUpperCase().trim(),
      balance: parseFloat(r.balance) || 0,
      stake: parseFloat(r.stake) || 0,
      delegationsOut: parseFloat(r.delegationsOut) || 0,
    }))
    // A token whose whole stake is delegated still has to be listed, or it can never be undelegated.
    .filter(h => h.symbol && (h.balance > 0 || h.stake > 0 || h.delegationsOut > 0));

  if (held.length === 0) return [];

  const meta = await fetchHiveEngineTokenMeta(held.map(h => h.symbol), heRpcNode);
  return held
    .map(h => ({
      ...h,
      precision: meta[h.symbol]?.precision ?? 3,
      stakingEnabled: !!meta[h.symbol]?.stakingEnabled,
      delegationEnabled: !!meta[h.symbol]?.delegationEnabled,
      undelegationCooldown: meta[h.symbol]?.undelegationCooldown ?? 0,
    }))
    .sort((a, b) => a.symbol.localeCompare(b.symbol));
};

// ── Hive-Engine custom_json action builders (active auth) ────────────────────
// All Hive-Engine token actions are custom_json ops with id "ssc-mainnet-hive".
// The sidechain processor reads the canonical keys contractName / contractAction
// / contractPayload — any other shape broadcasts to Hive but is silently ignored
// by Hive-Engine, so balances never change.
const heCustomJson = (username: string, action: string, payload: Record<string, any>): any[] => ([
  'custom_json',
  {
    required_auths: [username],
    required_posting_auths: [],
    id: 'ssc-mainnet-hive',
    json: JSON.stringify({ contractName: 'tokens', contractAction: action, contractPayload: payload }),
  },
]);

export const heTransferOp = (username: string, symbol: string, to: string, quantity: string, memo = ''): any[] =>
  heCustomJson(username, 'transfer', { symbol, to, quantity, ...(memo ? { memo } : {}) });

export const heStakeOp = (username: string, symbol: string, quantity: string, to?: string): any[] =>
  heCustomJson(username, 'stake', { symbol, to: to || username, quantity });

export const heUnstakeOp = (username: string, symbol: string, quantity: string): any[] =>
  heCustomJson(username, 'unstake', { symbol, quantity });

// Delegation moves staked tokens to `to` (it comes out of the sender's `stake`); undelegation
// returns them to the sender's stake after the token's undelegationCooldown.
export const heDelegateOp = (username: string, symbol: string, to: string, quantity: string): any[] =>
  heCustomJson(username, 'delegate', { symbol, to, quantity });

export const heUndelegateOp = (username: string, symbol: string, from: string, quantity: string): any[] =>
  heCustomJson(username, 'undelegate', { symbol, from, quantity });

/** `quantityRaw` is the sidechain's exact string: a float can round above it and be refused. */
export interface HeDelegation { symbol: string; to: string; quantity: number; quantityRaw: string }

/** Delegations `username` has made, all tokens (tokens.delegations). */
export const fetchHiveEngineDelegationsOut = async (username: string, heRpcNode?: string): Promise<HeDelegation[]> => {
  try {
    const response = await fetch(getHeNode(heRpcNode), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0', method: 'find',
        params: { contract: 'tokens', table: 'delegations', query: { from: username }, limit: 1000 },
        id: 9,
      }),
    });
    const data = await response.json();
    if (!Array.isArray(data.result)) return [];
    return data.result
      .map((d: any) => ({ symbol: String(d.symbol || '').toUpperCase().trim(), to: String(d.to || ''), quantity: parseFloat(d.quantity) || 0, quantityRaw: String(d.quantity ?? '') }))
      .filter((d: HeDelegation) => d.symbol && d.to && d.quantity > 0)
      .sort((a: HeDelegation, b: HeDelegation) => b.quantity - a.quantity);
  } catch {
    return [];
  }
};

export const heCancelUnstakeOp = (username: string, txID: string): any[] =>
  heCustomJson(username, 'cancelUnstake', { txID });

export interface HivePendingUnstake {
  txID: string;
  symbol: string;
  quantity: number;       // original amount being unstaked
  quantityLeft: number;   // amount still to be released
  nextTimestamp: number;  // ms epoch of the next release
  periodsLeft: number;    // remaining release installments
}

/** A user's in-progress Hive-Engine token unstakes (tokens.pendingUnstakes). */
export const fetchHiveEnginePendingUnstakes = async (username: string, heRpcNode?: string): Promise<HivePendingUnstake[]> => {
  try {
    const nodeUrl = getHeNode(heRpcNode);
    const response = await fetch(nodeUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0', method: 'find',
        params: { contract: 'tokens', table: 'pendingUnstakes', query: { account: username }, limit: 100 },
        id: 8,
      }),
    });
    const data = await response.json();
    if (!Array.isArray(data.result)) return [];
    return data.result.map((u: any) => ({
      txID: u.txID,
      symbol: (u.symbol || '').toUpperCase().trim(),
      quantity: parseFloat(u.quantity) || 0,
      quantityLeft: parseFloat(u.quantityLeft) || 0,
      nextTimestamp: Number(u.nextTransactionTimestamp) || 0,
      periodsLeft: Number(u.numberTransactionsLeft) || 0,
    }));
  } catch (e) {
    console.error('Failed to fetch Hive-Engine pending unstakes:', e);
    return [];
  }
};

/**
 * Resolves a Hive-Engine logo value to a usable image URL.
 * Logo can be: a full URL, an IPFS hash, or empty.
 */
const resolveLogoUrl = (logo: string): string | undefined => {
  if (!logo) return undefined;
  if (logo.startsWith('http')) return logo;
  if (logo.startsWith('Qm') || logo.startsWith('bafy')) return `https://ipfs.io/ipfs/${logo}`;
  return undefined;
};

/**
 * Combines balances, market prices, and token metadata into display tokens.
 * Returns immediately with icon URLs — icons are resolved to data URLs
 * lazily by the UI component to avoid blocking the token list render.
 */
const enrichHiveEngineTokens = (
  balances: any[],
  pricesInHive: Record<string, number>,
  tokenInfo: Record<string, HiveEngineTokenInfo>,
  hivePriceUSD: number
): HiveEngineToken[] => {
  if (!balances || !Array.isArray(balances)) return [];

  const num = (v: any) => (typeof v === 'string' ? parseFloat(v) : v) || 0;
  const holdings = (t: { balance: number; stake: number }) => t.balance + t.stake;

  const enriched = balances.map(b => {
    const symbol = (b.symbol || '').toUpperCase().trim();
    const balance = num(b.balance);
    const stake = num(b.stake);
    // SWAP.HIVE is the market's base currency, so it has no metric against
    // itself — but it's pegged 1:1 to HIVE, so its price in HIVE is exactly 1.
    const priceInHive = symbol === 'SWAP.HIVE' ? 1 : (pricesInHive[symbol] || 0);
    const priceUSD = priceInHive * hivePriceUSD;
    const info = tokenInfo[symbol];
    const name = info?.name || symbol;
    const iconUrl = resolveLogoUrl(info?.logo || '');

    return { symbol, name, balance, stake, stakingEnabled: !!info?.stakingEnabled, priceUSD, iconUrl };
  }).filter(t => t.symbol && holdings(t) > 0);

  return enriched.sort((a, b) => (holdings(b) * b.priceUSD) - (holdings(a) * a.priceUSD));
};

/**
 * Fetch an image and convert to data URL for CSP-compatible rendering.
 * Returns undefined if fetch fails (caller should use fallback).
 */
export const loadIconAsDataUrl = async (url: string): Promise<string | undefined> => {
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    try {
      const resp = await fetch(url, { signal: controller.signal });
      if (!resp.ok) return undefined;
      const blob = await resp.blob();
      if (!blob.type.startsWith('image/')) return undefined;
      return new Promise<string | undefined>(resolve => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as string);
        reader.onerror = () => resolve(undefined);
        reader.readAsDataURL(blob);
      });
    } finally {
      clearTimeout(timeout);
    }
  } catch {
    return undefined;
  }
};

/**
 * Fetch and calculate total Hive-Engine portfolio value.
 * Uses HIVE price to convert Hive-Engine market prices to USD.
 */
export const getHiveEnginePortfolioValue = async (
  username: string,
  hivePriceUSD: number,
  heRpcNode?: string
): Promise<{ tokens: HiveEngineToken[]; totalUSD: number }> => {
  try {
    const balances = await fetchHiveEngineBalances(username, heRpcNode);

    const num = (v: any) => (typeof v === 'string' ? parseFloat(v) : v) || 0;
    const heldSymbols = balances
      .filter(b => num(b.balance) + num(b.stake) > 0)   // include staked-only tokens
      .map(b => b.symbol);

    if (heldSymbols.length === 0) {
      return { tokens: [], totalUSD: 0 };
    }

    const [pricesInHive, tokenInfo] = await Promise.all([
      fetchHiveEngineMarketPrices(heldSymbols, heRpcNode),
      fetchHiveEngineTokenInfo(heldSymbols, heRpcNode)
    ]);

    const tokens = enrichHiveEngineTokens(balances, pricesInHive, tokenInfo, hivePriceUSD);
    const totalUSD = tokens.reduce((sum, token) => sum + ((token.balance + token.stake) * token.priceUSD), 0);

    return { tokens, totalUSD };
  } catch (error) {
    console.error('Failed to get Hive-Engine portfolio:', error);
    return { tokens: [], totalUSD: 0 };
  }
};
// ── Recipient history ──────────────────────────────────────────────────────────

/**
 * `pending`: sent from this card this session and not yet read back from history; `after` is
 * the newest history timestamp known when it was sent (chain time, so no local clock is
 * involved). `unconfirmed`: still not seen after the last read-back attempt.
 */
export interface HeTransferRow {
  from: string; to: string; symbol: string; timestamp?: number; memo?: string; quantity?: string;
  pending?: boolean; unconfirmed?: boolean; after?: number;
}

/**
 * A fresh history read, plus the local sends it does not yet contain. A local row is matched
 * by recipient, token and quantity to a read-back row newer than its `after`, one to one, so
 * two identical sends each need their own row. Pure, so it is tested on its own.
 */
export const mergePendingSends = (prev: HeTransferRow[], fresh: HeTransferRow[]): HeTransferRow[] => {
  const used = new Set<number>();
  const local = prev.filter(p => p.pending || p.unconfirmed).filter(p => {
    const i = fresh.findIndex((r, k) => !used.has(k) && r.to === p.to && r.symbol === p.symbol
      && Number(r.quantity) === Number(p.quantity) && (r.timestamp ?? 0) > (p.after ?? 0));
    if (i < 0) return true;
    used.add(i);
    return false;
  });
  return [...local, ...fresh];
};

/** Newest chain timestamp among rows read from history (not local sends). */
export const newestHistoryTimestamp = (rows: HeTransferRow[]): number =>
  rows.reduce((m, r) => (r.pending || r.unconfirmed ? m : Math.max(m, r.timestamp ?? 0)), 0);

/** Accounts that destroy whatever they receive. Never suggested: one mis-click burns the tokens. */
export const BURN_ACCOUNTS = new Set(['null']);

/**
 * Accounts `username` has sent tokens to, most recent first and without repeats. Anyone
 * who has received `symbol` comes first, because that is who the user is most likely
 * sending this token to again. Rows arrive newest first and the sort is stable, so
 * same-second transfers keep that order. Pure, so it is tested on its own.
 */
export const pastTokenRecipients = (rows: HeTransferRow[], username: string, symbol?: string): string[] => {
  const me = username.toLowerCase();
  const sent = rows
    .filter(r => (r.from || '').toLowerCase() === me && r.to && r.to.toLowerCase() !== me
      && !BURN_ACCOUNTS.has(r.to.toLowerCase()))
    .sort((a, b) => (b.timestamp ?? 0) - (a.timestamp ?? 0));
  const sameToken = symbol ? sent.filter(r => r.symbol.toUpperCase() === symbol.toUpperCase()) : [];
  const out: string[] = [];
  for (const r of [...sameToken, ...sent]) {
    const to = r.to.toLowerCase();
    if (!out.includes(to)) out.push(to);
  }
  return out;
};
