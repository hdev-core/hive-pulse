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
export const EXCHANGE_ACCOUNTS: Readonly<Record<string, string>> = Object.freeze({
  'deepcrypto8': 'Binance',
  'bdhivesteem': 'Binance',
  'binance-hot': 'Binance',
  'binance-hot2': 'Binance',
  'user.dunamu': 'Upbit',
  'upbit-exchange': 'Upbit',
  'huobi-pro': 'HTX',
  'huobi-withdrawal': 'HTX',
  'mxchive': 'MEXC',
  'probithive': 'ProBit',
  'probitred': 'ProBit',
  'probitsteem': 'ProBit',
  'gateiodeposit': 'Gate',
  'coinexdeposit': 'CoinEx',
  'bitgethive': 'Bitget',
  'blocktrades': 'BlockTrades',
  'changelly': 'Changelly',
  'gopax-deposit': 'GOPAX',
  'hitbtc-exchange': 'HitBTC',
  'bittrex': 'Bittrex',
  'poloniex': 'Poloniex',
  'bitvavo': 'Bitvavo',
  'ionomy': 'Ionomy',
  'onepagex': 'OnePageX',
  // Left out of the Hive-Engine blacklist's names: `coinbasebase` is an impersonation account
  // that Scam Shield already blocks outright (Coinbase has no Hive deposit account), and
  // `orinoco` could not be confirmed as an exchange; demanding a memo for it would be wrong.
});

const clean = (name: string) => (name || '').replace('@', '').trim().toLowerCase();

/** The exchange behind `account`, or null when it is not a known exchange account. */
export const exchangeFor = (account: string): string | null => EXCHANGE_ACCOUNTS[clean(account)] ?? null;

export interface ExchangeCheck {
  /** `block`: the send is refused. `warn`: shown, but the send may go ahead. */
  level: 'block' | 'warn';
  exchange: string;
  message: string;
}

/**
 * HIVE/HBD send to an exchange. Blocks a missing memo and an encrypted one (Keychain encrypts
 * any memo starting with `#`, and the exchange cannot decrypt it). Warns on HBD, which many
 * exchanges do not list. Returns null when the recipient is not an exchange or all is well.
 */
export const checkExchangeTransfer = (to: string, memo: string, currency: 'HIVE' | 'HBD'): ExchangeCheck | null => {
  const exchange = exchangeFor(to);
  if (!exchange) return null;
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
  if (currency === 'HBD') {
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
