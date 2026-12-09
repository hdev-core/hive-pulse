import { describe, it, expect } from 'vitest';
import { recentSendsOf } from '../components/RecentTokenSends';
import { parseSentTokenTransfers } from './hiveHelpers';

describe('recentSendsOf', () => {
  const rows = Array.from({ length: 12 }, (_, i) => ({ from: 'me', to: `p${i}`, symbol: i % 2 ? 'BEE' : 'LEO', timestamp: 100 - i, quantity: '1' }));
  it('keeps only the selected token, newest first, capped', () => {
    const out = recentSendsOf(rows, 'bee', 'ME', 3);
    expect(out.map(r => r.to)).toEqual(['p1', 'p3', 'p5']);
  });
  it('ignores rows signed by another account', () => {
    expect(recentSendsOf([{ from: 'other', to: 'x', symbol: 'BEE' }], 'BEE', 'me')).toEqual([]);
  });
});

describe('parseSentTokenTransfers keeps the quantity', () => {
  it('reads the quantity string as signed', () => {
    const op = [1, { timestamp: '2026-12-01T10:00:00', op: ['custom_json', { id: 'ssc-mainnet-hive', required_auths: ['me'],
      json: JSON.stringify({ contractName: 'tokens', contractAction: 'transfer', contractPayload: { symbol: 'BEE', to: 'pal', quantity: '1.50000000' } }) }] }];
    expect(parseSentTokenTransfers([op], 'me')[0].quantity).toBe('1.50000000');
  });
});

import { formatQuantity } from '../components/RecentTokenSends';
import { mergePendingSends } from './hiveEngineHelpers';

describe('formatQuantity', () => {
  it('trims trailing zeros and caps decimals', () => {
    expect(formatQuantity('1.50000000')).toBe('1.5');
    expect(formatQuantity('2000')).toBe('2000');
    expect(formatQuantity('0.123456789')).toBe('0.12345679');
  });
  it('shows "?" for values Hive-Engine would refuse', () => {
    for (const q of ['-5', '0', 'abc', '', undefined]) expect(formatQuantity(q as any)).toBe('?');
  });
});

describe('mergePendingSends', () => {
  const pending = { from: 'me', to: 'pal', symbol: 'BEE', quantity: '1.00000000', timestamp: 1_000_000, pending: true };
  it('keeps a pending send the history read does not yet contain', () => {
    expect(mergePendingSends([pending], [])).toEqual([pending]);
  });
  it('drops the pending copy once history shows the same send', () => {
    const back = { from: 'me', to: 'pal', symbol: 'BEE', quantity: '1', timestamp: 1_030_000 };
    expect(mergePendingSends([pending], [back])).toEqual([back]);
  });
  it('replaces non-pending rows wholesale with the fresh read', () => {
    const old = { from: 'me', to: 'x', symbol: 'BEE', quantity: '1', timestamp: 1 };
    expect(mergePendingSends([old], [])).toEqual([]);
  });
});

describe('batched sends read newest first', () => {
  it('lists the last action of a batch first', () => {
    const op = [1, { timestamp: '2026-12-01T10:00:00', op: ['custom_json', { id: 'ssc-mainnet-hive', required_auths: ['me'],
      json: JSON.stringify([
        { contractName: 'tokens', contractAction: 'transfer', contractPayload: { symbol: 'BEE', to: 'first', quantity: '1' } },
        { contractName: 'tokens', contractAction: 'transfer', contractPayload: { symbol: 'BEE', to: 'second', quantity: '1' } },
      ]) }] }];
    expect(parseSentTokenTransfers([op], 'me').map(r => r.to)).toEqual(['second', 'first']);
  });
});
