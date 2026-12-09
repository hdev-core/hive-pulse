import { describe, it, expect, vi, afterEach } from 'vitest';
import { heDelegateOp, heUndelegateOp, fetchHiveEngineDelegationsOut, fetchHiveEngineHoldings } from './hiveEngineHelpers';

const payloadOf = (op: any[]) => JSON.parse(op[1].json);

describe('delegation ops', () => {
  it('builds the canonical tokens.delegate custom_json, active auth', () => {
    const op = heDelegateOp('alice', 'BEE', 'bob', '1.50000000');
    expect(op[0]).toBe('custom_json');
    expect(op[1].id).toBe('ssc-mainnet-hive');
    expect(op[1].required_auths).toEqual(['alice']);
    expect(op[1].required_posting_auths).toEqual([]);
    expect(payloadOf(op)).toEqual({ contractName: 'tokens', contractAction: 'delegate', contractPayload: { symbol: 'BEE', to: 'bob', quantity: '1.50000000' } });
  });
  it('builds tokens.undelegate with `from`, the account the delegation is taken back from', () => {
    expect(payloadOf(heUndelegateOp('alice', 'LEO', 'bob', '2.000'))).toEqual(
      { contractName: 'tokens', contractAction: 'undelegate', contractPayload: { symbol: 'LEO', from: 'bob', quantity: '2.000' } });
  });
});

const stubRpc = (byTable: Record<string, any[]>) => {
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init: any) => {
    const { params } = JSON.parse(init.body);
    return { json: async () => ({ result: byTable[params.table] ?? [] }) };
  }));
};
afterEach(() => vi.unstubAllGlobals());

describe('fetchHiveEngineDelegationsOut', () => {
  it('parses, drops empty rows and sorts largest first', async () => {
    stubRpc({ delegations: [
      { symbol: 'bee', to: 'small', quantity: '1' },
      { symbol: 'BEE', to: 'big', quantity: '10' },
      { symbol: 'BEE', to: 'gone', quantity: '0' },
    ] });
    expect(await fetchHiveEngineDelegationsOut('alice')).toEqual([
      { symbol: 'BEE', to: 'big', quantity: 10, quantityRaw: '10' },
      { symbol: 'BEE', to: 'small', quantity: 1, quantityRaw: '1' },
    ]);
  });
  it('returns [] when the node fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('down'); }));
    expect(await fetchHiveEngineDelegationsOut('alice')).toEqual([]);
  });
});

describe('fetchHiveEngineHoldings and delegation', () => {
  it('keeps a token whose whole stake is delegated, so it can be undelegated', async () => {
    stubRpc({
      balances: [{ symbol: 'BEE', balance: '0', stake: '0', delegationsOut: '5' }],
      tokens: [{ symbol: 'BEE', precision: 8, stakingEnabled: true, delegationEnabled: true, undelegationCooldown: 7 }],
    });
    expect(await fetchHiveEngineHoldings('alice')).toEqual([{
      symbol: 'BEE', balance: 0, stake: 0, delegationsOut: 5, precision: 8,
      stakingEnabled: true, delegationEnabled: true, undelegationCooldown: 7,
    }]);
  });
  it('still drops a token with nothing liquid, staked or delegated', async () => {
    stubRpc({ balances: [{ symbol: 'BEE', balance: '0', stake: '0', delegationsOut: '0' }], tokens: [] });
    expect(await fetchHiveEngineHoldings('alice')).toEqual([]);
  });
});
