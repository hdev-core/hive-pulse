/**
 * Exchange deposit accounts, and the checks that stop the two sends that lose money to them:
 * HIVE/HBD without the deposit memo, and Hive-Engine tokens at all.
 *
 * An exchange runs ONE Hive account for every customer and credits each deposit by its memo.
 * A transfer with no memo (or a memo the exchange cannot read) arrives, but is credited to
 * nobody, and getting it back is a support ticket at best. Exchanges also credit only HIVE
 * moved on Hive itself: a Hive-Engine token "sent" to their account is either refused by
 * Hive-Engine (its token contract blacklists several of these accounts) or lands where nobody
 * will ever credit it.
 *
 * The list is the union of the lists kept by Ecency (vision-web `exchange-accounts.ts`), the
 * Hive core team's workerbee (`known-exchanges.ts`) and Clive wallet (`known_exchanges.py`),
 * and the Hive-Engine token contract's `ACCOUNT_BLACKLIST` (hivesmartcontracts `tokens.js`).
 * Checked December 2026. Defunct exchanges stay listed: a send to them is no less lost.
 */
export interface ExchangeAccount {
  exchange: string;
  /** `wallet`: a hot/withdrawal wallet that pays out. Nothing sent to it is credited. */
  role: 'deposit' | 'wallet';
}

const D = (exchange: string): ExchangeAccount => ({ exchange, role: 'deposit' });
const W = (exchange: string): ExchangeAccount => ({ exchange, role: 'wallet' });

export const EXCHANGE_ACCOUNTS: Readonly<Record<string, ExchangeAccount>> = Object.freeze({
  'deepcrypto8': D('Binance'),
  'bdhivesteem': D('Binance'),
  // Wallets, checked on chain Dec 2026: binance-hot, huobi-withdrawal and probitred make ~95%
  // outgoing transfers; binance-hot2 is a treasury fed by bdhivesteem.
  'binance-hot': W('Binance'),
  'binance-hot2': W('Binance'),
  'user.dunamu': D('Upbit'),
  'upbit-exchange': D('Upbit'),
  'huobi-pro': D('HTX'),
  'huobi-withdrawal': W('HTX'),
  'mxchive': D('MEXC'),
  'probithive': D('ProBit'),
  'probitred': W('ProBit'),
  'probitsteem': D('ProBit'),
  'gateiodeposit': D('Gate'),
  'coinexdeposit': D('CoinEx'),
  'bitgethive': D('Bitget'),
  'blocktrades': D('BlockTrades'),
  'changelly': D('Changelly'),
  'gopax-deposit': D('GOPAX'),
  'hitbtc-exchange': D('HitBTC'),
  'bittrex': D('Bittrex'),
  'poloniex': D('Poloniex'),
  'bitvavo': D('Bitvavo'),
  'ionomy': D('Ionomy'),
  'onepagex': D('OnePageX'),
  // Left out of the Hive-Engine blacklist's names: `coinbasebase` is an impersonation account
  // on Scam Shield's scam list (Coinbase has no Hive deposit account), and `orinoco` could not
  // be confirmed as an exchange; demanding a memo for it would be wrong.
});

/**
 * Whether an exchange credits HBD, per Hive Keychain's own list (hive-keychain-commons
 * `exchanges.utils.ts`, `acceptedCoins`). Missing means unknown: HBD then gets a caution
 * rather than a block.
 */
const ACCEPTS_HBD: Readonly<Record<string, boolean>> = Object.freeze({
  Binance: false, Gate: false, HTX: false, Upbit: true,
});

/** Swap services that issue a fresh memo per order: an old memo is never the right one. */
const PER_ORDER_MEMO = new Set(['Changelly']);

const clean = (name: string) => (name || '').replace('@', '').trim().toLowerCase();

/** The exchange behind `account`, or null when it is not a known exchange account. */
export const exchangeFor = (account: string): string | null => EXCHANGE_ACCOUNTS[clean(account)]?.exchange ?? null;

/** True for an exchange's deposit account (not one of its withdrawal wallets). */
export const isDepositAccount = (account: string): boolean => EXCHANGE_ACCOUNTS[clean(account)]?.role === 'deposit';

/** True when the last memo used with `account` must not be offered again. */
export const memoIsPerOrder = (account: string): boolean => PER_ORDER_MEMO.has(exchangeFor(account) ?? '');

export interface ExchangeCheck {
  /** `block`: the send is refused. `warn`: shown, but the send may go ahead. */
  level: 'block' | 'warn';
  exchange: string;
  message: string;
}

/**
 * HIVE/HBD send to an exchange. Blocks a send to a withdrawal wallet, a missing memo, an
 * encrypted one (Keychain encrypts any memo starting with `#`, and the exchange cannot
 * decrypt it) and HBD where the exchange is known not to credit it; cautions on HBD where
 * that is unknown. Returns null when the recipient is not an exchange or all is well.
 */
export const checkExchangeTransfer = (to: string, memo: string, currency: 'HIVE' | 'HBD'): ExchangeCheck | null => {
  const entry = EXCHANGE_ACCOUNTS[clean(to)];
  if (!entry) return null;
  const { exchange } = entry;
  if (entry.role === 'wallet') {
    return {
      level: 'block', exchange,
      message: `@${clean(to)} is a ${exchange} withdrawal wallet, not a deposit account, and nothing sent to it is credited. Send to the account shown on ${exchange}'s HIVE deposit page.`,
    };
  }
  const m = (memo || '').trim();
  if (!m) {
    return {
      level: 'block', exchange,
      message: `@${clean(to)} belongs to ${exchange}. Exchanges credit deposits by memo, so a transfer without yours reaches nobody's account. Copy the memo from ${exchange}'s HIVE deposit page.`,
    };
  }
  if (m.startsWith('#')) {
    return {
      level: 'block', exchange,
      message: `A memo starting with # is sent encrypted, and ${exchange} cannot read it. Remove the # and paste the deposit memo exactly as ${exchange} shows it.`,
    };
  }
  if (currency === 'HBD' && ACCEPTS_HBD[exchange] === false) {
    return {
      level: 'block', exchange,
      message: `${exchange} accepts HIVE deposits, not HBD. HBD sent here is not credited. Convert it to HIVE first, or send HIVE.`,
    };
  }
  if (currency === 'HBD' && ACCEPTS_HBD[exchange] === undefined) {
    return {
      level: 'warn', exchange,
      message: `Many exchanges list HIVE but not HBD. Check that ${exchange} accepts HBD deposits before you send.`,
    };
  }
  return null;
};

/** Hive-Engine token send to an exchange: always refused. */
export const checkExchangeTokenTransfer = (to: string): ExchangeCheck | null => {
  const exchange = exchangeFor(to);
  if (!exchange) return null;
  return {
    level: 'block', exchange,
    message: `@${clean(to)} belongs to ${exchange}. Exchanges credit HIVE sent on Hive itself, not Hive-Engine tokens, and Hive-Engine refuses transfers to several exchange accounts. Tokens sent here would be lost or rejected.`,
  };
};

/**
 * The memo `username` last sent to `to`, or null. `records` are newest first (both history
 * readers return them that way). Encrypted memos are skipped: on chain they are ciphertext,
 * and re-sending ciphertext as a memo would be meaningless.
 */
export const lastMemoTo = (
  records: { from: string; to: string; memo?: string }[],
  username: string,
  to: string
): string | null => {
  const me = clean(username);
  const target = clean(to);
  if (!target) return null;
  for (const r of records) {
    if (clean(r.from) !== me || clean(r.to) !== target) continue;
    const m = (r.memo || '').trim();
    if (m && !m.startsWith('#')) return m;
  }
  return null;
};

/**
 * The exchange block, if any, for a whole operation array: the signing layer's copy of the
 * form checks, so a future call site cannot skip them. Only blocks; never overridable.
 */
export const exchangeBlockForOps = (operations: any[]): ExchangeCheck | null => {
  for (const op of operations || []) {
    if (!Array.isArray(op) || op.length < 2 || !op[1] || typeof op[1] !== 'object') continue;
    const [name, p] = op as [string, any];
    let check: ExchangeCheck | null = null;
    if (name === 'transfer' || name === 'recurrent_transfer') {
      // Amount is "1.000 HBD" in legacy ops, or { amount, nai } where HBD's nai is @@000000013.
      const isHbd = /\bHBD\b/.test(typeof p.amount === 'string' ? p.amount : '') || p.amount?.nai === '@@000000013';
      const currency = isHbd ? 'HBD' : 'HIVE';
      check = checkExchangeTransfer(String(p.to ?? ''), String(p.memo ?? ''), currency);
    } else if (name === 'transfer_to_savings' || name === 'transfer_to_vesting') {
      // Savings and Hive Power land on the `to` account's own balance, never a customer's.
      const exchange = exchangeFor(String(p.to ?? ''));
      if (exchange) {
        check = { level: 'block', exchange,
          message: `@${clean(String(p.to))} belongs to ${exchange}. Savings deposits and power-ups to an exchange account are not credited to you.` };
      }
    } else if (name === 'custom_json' && p.id === 'ssc-mainnet-hive') {
      let json: any;
      try { json = JSON.parse(p.json || '{}'); } catch { continue; }
      for (const a of Array.isArray(json) ? json : [json]) {
        if (a?.contractName === 'tokens' && a?.contractAction === 'transfer' && typeof a?.contractPayload?.to === 'string') {
          check = checkExchangeTokenTransfer(a.contractPayload.to);
          if (check) break;
        }
      }
    }
    if (check?.level === 'block') return check;
  }
  return null;
};
