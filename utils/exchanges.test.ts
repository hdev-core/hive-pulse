import { describe, it, expect } from 'vitest';
import { exchangeFor, checkExchangeTransfer, checkExchangeTokenTransfer, lastMemoTo, EXCHANGE_ACCOUNTS, exchangeBlockForOps, memoIsPerOrder } from './exchanges';
import { requestKeychainTransfer, broadcastKeychainOp } from './keychainHelpers';
import { heTransferOp } from './hiveEngineHelpers';
import { parseSentTokenTransfers, parseTransferOps } from './hiveHelpers';
import { isKnownBadActor } from './scamShield';

describe('exchangeFor', () => {
  it('names the exchange behind a deposit account, tolerating @, case and spaces', () => {
    expect(exchangeFor('deepcrypto8')).toBe('Binance');
    expect(exchangeFor(' @User.Dunamu ')).toBe('Upbit');
    expect(exchangeFor('mxchive')).toBe('MEXC');
  });
  it('returns null for ordinary accounts and empty input', () => {
    expect(exchangeFor('mcfarhat')).toBeNull();
    expect(exchangeFor('')).toBeNull();
    // a lookalike is not the exchange; that is Scam Shield's job, not this list's
    expect(exchangeFor('deepcrypt08')).toBeNull();
  });
  it('lists no account that Scam Shield blocks as a scam', () => {
    // If a real exchange account were on the scam list, the two warnings would contradict.
    for (const name of Object.keys(EXCHANGE_ACCOUNTS)) expect(isKnownBadActor(name)).toBe(false);
  });
});

describe('checkExchangeTransfer (HIVE/HBD)', () => {
  it('is silent for a non-exchange recipient, memo or not', () => {
    expect(checkExchangeTransfer('mcfarhat', '', 'HIVE')).toBeNull();
    expect(checkExchangeTransfer('mcfarhat', '', 'HBD')).toBeNull();
  });
  it('blocks an exchange deposit with no memo', () => {
    const c = checkExchangeTransfer('deepcrypto8', '', 'HIVE');
    expect(c?.level).toBe('block');
    expect(c?.message).toContain('Binance');
  });
  it('treats a whitespace-only memo as no memo', () => {
    expect(checkExchangeTransfer('deepcrypto8', '   ', 'HIVE')?.level).toBe('block');
  });
  it('blocks a memo Keychain would encrypt', () => {
    const c = checkExchangeTransfer('huobi-pro', '#104523', 'HIVE');
    expect(c?.level).toBe('block');
    expect(c?.message).toMatch(/encrypted/);
  });
  it('passes HIVE with a memo', () => {
    expect(checkExchangeTransfer('deepcrypto8', '104523887', 'HIVE')).toBeNull();
  });
  it('blocks HBD where the exchange is known not to credit it (Binance, Gate, HTX)', () => {
    expect(checkExchangeTransfer('deepcrypto8', '104523887', 'HBD')?.level).toBe('block');
    expect(checkExchangeTransfer('gateiodeposit', '1', 'HBD')?.level).toBe('block');
    expect(checkExchangeTransfer('huobi-pro', '1', 'HBD')?.level).toBe('block');
  });
  it('lets HBD through to Upbit, which credits it', () => {
    expect(checkExchangeTransfer('user.dunamu', '1', 'HBD')).toBeNull();
  });
  it('only cautions on HBD where support is unknown', () => {
    expect(checkExchangeTransfer('mxchive', '1', 'HBD')?.level).toBe('warn');
  });
  it('blocks any send to a withdrawal wallet, memo or not', () => {
    for (const w of ['binance-hot', 'binance-hot2', 'huobi-withdrawal', 'probitred']) {
      const c = checkExchangeTransfer(w, '104523887', 'HIVE');
      expect(c?.level).toBe('block');
      expect(c?.message).toMatch(/withdrawal wallet/);
    }
  });
  it('still blocks a memo-less HBD deposit: the block outranks the HBD caution', () => {
    expect(checkExchangeTransfer('deepcrypto8', '', 'HBD')?.level).toBe('block');
  });
});

describe('checkExchangeTokenTransfer', () => {
  it('blocks any token send to an exchange, memo or not', () => {
    expect(checkExchangeTokenTransfer('deepcrypto8')?.level).toBe('block');
    expect(checkExchangeTokenTransfer('@BdHiveSteem')?.level).toBe('block');
  });
  it('is silent for ordinary recipients', () => {
    expect(checkExchangeTokenTransfer('mcfarhat')).toBeNull();
  });
});

describe('lastMemoTo', () => {
  const rows = [
    { from: 'me', to: 'deepcrypto8', memo: '222' },        // newest
    { from: 'me', to: 'deepcrypto8', memo: '111' },
    { from: 'deepcrypto8', to: 'me', memo: 'withdrawal' }, // incoming: never offered
    { from: 'me', to: 'friend', memo: '#secret-ciphertext' },
    { from: 'me', to: 'friend', memo: 'lunch' },
    { from: 'me', to: 'quiet', memo: '' },
  ];
  it('returns the most recent memo the user sent to that recipient', () => {
    expect(lastMemoTo(rows, 'me', 'deepcrypto8')).toBe('222');
    expect(lastMemoTo(rows, 'ME', '@DeepCrypto8')).toBe('222');
  });
  it('skips encrypted memos and falls back to the next plain one', () => {
    expect(lastMemoTo(rows, 'me', 'friend')).toBe('lunch');
  });
  it('ignores incoming transfers', () => {
    expect(lastMemoTo([{ from: 'deepcrypto8', to: 'me', memo: 'x' }], 'me', 'deepcrypto8')).toBeNull();
  });
  it('returns null when there is no memo or no recipient', () => {
    expect(lastMemoTo(rows, 'me', 'quiet')).toBeNull();
    expect(lastMemoTo(rows, 'me', 'stranger')).toBeNull();
    expect(lastMemoTo(rows, 'me', '')).toBeNull();
  });
});

describe('parseSentTokenTransfers keeps the memo', () => {
  it('reads the memo from the token transfer payload', () => {
    const op = (payload: any) => [1, {
      timestamp: '2026-12-01T10:00:00',
      op: ['custom_json', {
        id: 'ssc-mainnet-hive', required_auths: ['me'],
        json: JSON.stringify({ contractName: 'tokens', contractAction: 'transfer', contractPayload: payload }),
      }],
    }];
    const rows = parseSentTokenTransfers([
      op({ symbol: 'SPS', to: 'game', quantity: '1', memo: 'deposit-42' }),
      op({ symbol: 'SPS', to: 'pal', quantity: '1' }),
    ], 'me');
    expect(rows.map(r => r.memo)).toEqual(['', 'deposit-42']);
  });
});

describe('parseTransferOps (shared by the History page and the sent-transfer read)', () => {
  it('returns transfers newest first with their memos, skipping other ops', () => {
    const t = (seq: number, to: string, memo: string) =>
      [seq, { trx_id: `t${seq}`, timestamp: '2026-12-01T10:00:00', op: ['transfer', { from: 'me', to, amount: '1.000 HIVE', memo }] }];
    const rows = parseTransferOps([t(1, 'deepcrypto8', '111'), [2, { op: ['vote', {}] }], t(3, 'deepcrypto8', '222')]);
    expect(rows.map(r => r.memo)).toEqual(['222', '111']);
    expect(lastMemoTo(rows, 'me', 'deepcrypto8')).toBe('222');
  });
});

describe('memoIsPerOrder', () => {
  it('is true only for swap services that issue a memo per order', () => {
    expect(memoIsPerOrder('changelly')).toBe(true);
    expect(memoIsPerOrder('deepcrypto8')).toBe(false);
    expect(memoIsPerOrder('mcfarhat')).toBe(false);
  });
});

describe('exchangeBlockForOps (the signing layer)', () => {
  const transfer = (to: string, amount: any, memo = '') => ['transfer', { from: 'me', to, amount, memo }];
  it('blocks a memo-less transfer to an exchange, legacy or nai amount', () => {
    expect(exchangeBlockForOps([transfer('deepcrypto8', '1.000 HIVE')])?.level).toBe('block');
    expect(exchangeBlockForOps([transfer('deepcrypto8', { amount: '1000', precision: 3, nai: '@@000000021' })])?.level).toBe('block');
  });
  it('blocks HBD to Binance even with a memo, in both amount formats', () => {
    expect(exchangeBlockForOps([transfer('deepcrypto8', '1.000 HBD', '123')])).not.toBeNull();
    expect(exchangeBlockForOps([transfer('deepcrypto8', { amount: '1000', precision: 3, nai: '@@000000013' }, '123')])).not.toBeNull();
  });
  it('ignores a caution (HBD to an exchange of unknown support): only blocks stop signing', () => {
    expect(exchangeBlockForOps([transfer('mxchive', '1.000 HBD', '123')])).toBeNull();
  });
  it('blocks a token transfer to an exchange, single or batched', () => {
    expect(exchangeBlockForOps([heTransferOp('me', 'BEE', 'deepcrypto8', '1')])).not.toBeNull();
    const batched = ['custom_json', { id: 'ssc-mainnet-hive', required_auths: ['me'], required_posting_auths: [],
      json: JSON.stringify([
        { contractName: 'tokens', contractAction: 'transfer', contractPayload: { symbol: 'BEE', to: 'friend', quantity: '1' } },
        { contractName: 'tokens', contractAction: 'transfer', contractPayload: { symbol: 'BEE', to: 'huobi-pro', quantity: '1' } },
      ]) }];
    expect(exchangeBlockForOps([batched])).not.toBeNull();
  });
  it('blocks savings deposits and power-ups to an exchange, not to yourself', () => {
    expect(exchangeBlockForOps([['transfer_to_savings', { from: 'me', to: 'deepcrypto8', amount: '1.000 HIVE', memo: '1' }]])).not.toBeNull();
    expect(exchangeBlockForOps([['transfer_to_vesting', { from: 'me', to: 'huobi-pro', amount: '1.000 HIVE' }]])).not.toBeNull();
    expect(exchangeBlockForOps([['transfer_to_vesting', { from: 'me', to: 'me', amount: '1.000 HIVE' }]])).toBeNull();
  });
  it('passes ordinary operations', () => {
    expect(exchangeBlockForOps([transfer('friend', '1.000 HIVE'), heTransferOp('me', 'BEE', 'friend', '1')])).toBeNull();
    expect(exchangeBlockForOps([['custom_json', { id: 'other', json: 'not json' }]])).toBeNull();
  });
  it('is enforced by both signing entry points, even with the scam acknowledgement set', async () => {
    const r1 = await requestKeychainTransfer('me', 'deepcrypto8', '1.000', '', 'HIVE', { acknowledgedRisk: true });
    expect(r1.success).toBe(false);
    expect(r1.error).toMatch(/Binance/);
    const r2 = await broadcastKeychainOp('me', [heTransferOp('me', 'BEE', 'deepcrypto8', '1')], 'Active', { acknowledgedRisk: true });
    expect(r2.success).toBe(false);
    expect(r2.error).toMatch(/Hive-Engine tokens/);
  });
});
