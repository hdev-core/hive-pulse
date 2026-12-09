import { describe, it, expect } from 'vitest';
import { pastTokenRecipients, HeTransferRow } from './hiveEngineHelpers';

const row = (from: string, to: string, symbol: string, timestamp: number): HeTransferRow => ({ from, to, symbol, timestamp });

describe('pastTokenRecipients — Hive-Engine "Sent to before" list', () => {
  const rows = [
    row('alice', 'bob',   'AFIT', 100),
    row('alice', 'carol', 'LEO',  300),
    row('dave',  'alice', 'AFIT', 400),   // incoming: never a suggestion
    row('alice', 'erin',  'AFIT', 200),
    row('alice', 'bob',   'LEO',  500),   // repeat recipient: listed once
    row('alice', 'alice', 'AFIT', 600),   // self-transfer: skipped
  ];

  it('lists only accounts the user sent to, newest first, once each', () => {
    expect(pastTokenRecipients(rows, 'alice')).toEqual(['bob', 'carol', 'erin']);
  });

  it('puts recipients of the selected token first', () => {
    expect(pastTokenRecipients(rows, 'alice', 'AFIT')).toEqual(['erin', 'bob', 'carol']);
  });

  it('falls back to every recipient when the token was never sent', () => {
    expect(pastTokenRecipients(rows, 'alice', 'BEE')).toEqual(['bob', 'carol', 'erin']);
  });

  it('matches the account case-insensitively', () => {
    expect(pastTokenRecipients([row('Alice', 'Bob', 'AFIT', 1)], 'alice')).toEqual(['bob']);
  });

  it('returns nothing for an empty history', () => {
    expect(pastTokenRecipients([], 'alice', 'AFIT')).toEqual([]);
  });
});

import { parseSentTokenTransfers } from './hiveHelpers';

const cj = (auths: string[], json: unknown, ts = '2026-12-01T10:00:00', id = 'ssc-mainnet-hive') =>
  [1, { timestamp: ts, op: ['custom_json', { id, required_auths: auths, required_posting_auths: [], json: JSON.stringify(json) }] }];
const transfer = (to: string, symbol = 'AFIT') =>
  ({ contractName: 'tokens', contractAction: 'transfer', contractPayload: { symbol, to, quantity: '1' } });

describe('parseSentTokenTransfers — token sends read from Hive account history', () => {
  it('reads a transfer the user signed', () => {
    const rows = parseSentTokenTransfers([cj(['alice'], transfer('bob'))], 'alice');
    expect(rows).toEqual([{ from: 'alice', to: 'bob', symbol: 'AFIT', timestamp: Date.parse('2026-12-01T10:00:00Z') }]);
  });

  it('reads every transfer in a batched action array', () => {
    const rows = parseSentTokenTransfers([cj(['alice'], [transfer('bob'), transfer('carol', 'LEO')])], 'alice');
    expect(rows.map(r => r.to)).toEqual(['bob', 'carol']);
  });

  it('ignores ops someone else signed, other contracts, other ids and stakes', () => {
    const rows = parseSentTokenTransfers([
      cj(['dave'], transfer('alice')),
      cj(['alice'], { contractName: 'tokens', contractAction: 'stake', contractPayload: { to: 'bob' } }),
      cj(['alice'], { contractName: 'market', contractAction: 'buy', contractPayload: {} }),
      cj(['alice'], transfer('bob'), '2026-12-01T10:00:00', 'sm_market_purchase'),
    ], 'alice');
    expect(rows).toEqual([]);
  });

  it('accepts the object op shape and survives bad JSON', () => {
    const objectShape = [2, { timestamp: '2026-12-02T00:00:00', op: { type: 'custom_json_operation',
      value: { id: 'ssc-mainnet-hive', required_auths: ['alice'], json: JSON.stringify(transfer('erin')) } } }];
    const broken = [3, { timestamp: '2026-12-02T00:00:00', op: ['custom_json',
      { id: 'ssc-mainnet-hive', required_auths: ['alice'], json: '{not json' }] }];
    expect(parseSentTokenTransfers([objectShape, broken], 'alice').map(r => r.to)).toEqual(['erin']);
  });
});
