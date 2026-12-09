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
