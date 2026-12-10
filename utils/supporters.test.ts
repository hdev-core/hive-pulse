import { describe, it, expect } from 'vitest';
import {
  parseVoteOps, rshareRate, latestVotes, aggregateSupporters, collectWindow, loadSupporterReport,
  checkVoteBack, voteBackCandidates, firstUnvoted, buildVoteOp, buildShareText, TtlCache, supporterCacheKey, coveredDays, hiveTimeToMs,
  runPool, VOTE_BACK_BLOCK_TEXT, precheckTodo, precheckKey, precheckTtl, blockedLabel, PRECHECK_BLOCKED_TTL_MS, type Precheck,
  SUPPORTER_FILTER_LOW, SUPPORTER_FILTER_HIGH, DAY_MS, type VoteEvent,
} from './supporters';

// Shapes copied from condenser_api.get_account_history on api.hive.blog (Dec 2026).
const NOW = hiveTimeToMs('2026-12-10T12:00:00');
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 19);
let seqCounter = 1000;
const ecv = (voter: string, author: string, rshares: number | string, daysAgo: number, permlink = `p-${seqCounter}`, seq = seqCounter++) =>
  [seq, {
    op: ['effective_comment_vote', {
      voter, author, permlink, weight: 52353206744, rshares,
      pending_payout: '0.443 HBD', total_vote_weight: 8617836205680,
    }],
    block: 112124693, trx_id: '1fce085271f7088aaffc1e14b2ef24ba7ace9846', op_in_trx: 1,
    timestamp: iso(NOW - daysAgo * DAY_MS), virtual_op: true, trx_in_block: 11,
  }] as [number, any];

const FUND = { reward_balance: '1175548.379 HIVE', recent_claims: '788743273162676185' };
const MEDIAN = { base: '597308619.460 HBD', quote: '18148023486.780 HIVE' };
const RATE = rshareRate(FUND, MEDIAN);

describe('operation filter', () => {
  it('selects only effective_comment_vote (op 72 = bit 8 of the high word)', () => {
    expect(SUPPORTER_FILTER_LOW).toBe(0);
    expect(SUPPORTER_FILTER_HIGH).toBe(256);
  });
});

describe('parseVoteOps', () => {
  it('reads voter, author, rshares and a UTC timestamp', () => {
    const [e] = parseVoteOps([ecv('Ausbitbank', 'mcfarhat', '3308906591645', 1, 'x', 7)]);
    expect(e).toMatchObject({ seq: 7, voter: 'ausbitbank', author: 'mcfarhat', permlink: 'x', rshares: 3308906591645 });
    expect(e.ts).toBe(NOW - DAY_MS);
  });
  it('skips other op types and malformed rows without throwing', () => {
    const vote = [5, { op: ['vote', { voter: 'a', author: 'b', permlink: 'c', weight: 10000 }], timestamp: iso(NOW) }];
    expect(parseVoteOps([vote, null, [6, {}], [7, { op: ['effective_comment_vote', null] }], ecv('a', 'b', 1, 0)])).toHaveLength(1);
    expect(parseVoteOps(undefined)).toEqual([]);
  });
});

describe('rshareRate', () => {
  it('matches the on-chain pending_payout of a lone vote', () => {
    // @ausbitbank's single 3.3e12-rshare vote showed pending_payout 0.164 HBD on chain.
    expect(3308906591645 * RATE).toBeCloseTo(0.162, 2);
  });
  it('is 0 when any input is missing, so values hide rather than lie', () => {
    expect(rshareRate(null, MEDIAN)).toBe(0);
    expect(rshareRate(FUND, { base: '0.000 HBD', quote: '1.000 HIVE' })).toBe(0);
  });
});

describe('latestVotes', () => {
  it('keeps only the newest vote per voter and post', () => {
    const evs: VoteEvent[] = [
      { seq: 1, ts: 1, voter: 'a', author: 'me', permlink: 'p', rshares: 100 },
      { seq: 2, ts: 2, voter: 'a', author: 'me', permlink: 'p', rshares: 300 },
      { seq: 3, ts: 3, voter: 'a', author: 'me', permlink: 'q', rshares: 50 },
    ];
    expect(latestVotes(evs).map(e => e.seq).sort()).toEqual([2, 3]);
  });
});

describe('aggregateSupporters', () => {
  const base = { user: 'me', nowMs: NOW, windowDays: 30 as const, hbdPerRshare: RATE };

  it('ranks by vote count, sums value, and excludes self-votes', () => {
    const events = parseVoteOps([
      ecv('alice', 'me', 1e12, 1), ecv('alice', 'me', 1e12, 2), ecv('alice', 'me', 1e12, 3),
      ecv('whale', 'me', 5e13, 4),
      ecv('me', 'me', 9e13, 1),             // self-vote
    ]);
    const s = aggregateSupporters(events, base);
    expect(s.supporters.map(x => x.account)).toEqual(['alice', 'whale']);
    expect(s.supporters[0].votes).toBe(3);
    expect(s.supporters[0].value).toBeCloseTo(3e12 * RATE, 6);
    expect(s.totalVotes).toBe(4);
  });

  it('breaks a vote-count tie on value', () => {
    const s = aggregateSupporters(parseVoteOps([ecv('small', 'me', 1e9, 1), ecv('big', 'me', 1e13, 1)]), base);
    expect(s.supporters.map(x => x.account)).toEqual(['big', 'small']);
  });

  it('drops votes older than the window', () => {
    const s = aggregateSupporters(parseVoteOps([ecv('old', 'me', 1e12, 31), ecv('new', 'me', 1e12, 29)]), base);
    expect(s.supporters.map(x => x.account)).toEqual(['new']);
  });

  it('does not count downvotes as support, and reports them separately', () => {
    const s = aggregateSupporters(parseVoteOps([ecv('grumpy', 'me', -2e12, 1), ecv('grumpy', 'me', -1e12, 2), ecv('pal', 'me', 1e12, 1)]), base);
    expect(s.supporters.map(x => x.account)).toEqual(['pal']);
    expect(s.downvoters).toEqual([{ account: 'grumpy', count: 2 }]);
  });

  it('treats a vote edited to 0 as removed, and an edit as one vote', () => {
    const s = aggregateSupporters(parseVoteOps([
      ecv('flip', 'me', 1e12, 3, 'post-a'), ecv('flip', 'me', 0, 2, 'post-a'),
      ecv('edit', 'me', 1e12, 3, 'post-b'), ecv('edit', 'me', 2e12, 2, 'post-b'),
    ]), base);
    expect(s.supporters.map(x => [x.account, x.votes])).toEqual([['edit', 1]]);
    expect(s.supporters[0].value).toBeCloseTo(2e12 * RATE, 6);
  });

  it('counts a dust first vote (rshares 0) as a vote worth $0', () => {
    // block 92643272: lolz.byte, weight 10000, effective rshares 0
    const s = aggregateSupporters(parseVoteOps([ecv('lolz.byte', 'me', 0, 2, 'dev-update')]), base);
    expect(s.supporters.map(x => [x.account, x.votes, x.value])).toEqual([['lolz.byte', 1, 0]]);
  });

  it('removes a real unvote: non-zero then 0 on the same post', () => {
    const s = aggregateSupporters(parseVoteOps([
      ecv('fickle', 'me', 3e12, 3, 'post-x'), ecv('fickle', 'me', 0, 2, 'post-x'),
      ecv('dusty', 'me', 0, 3, 'post-x'), ecv('dusty', 'me', 0, 2, 'post-x'),   // dust re-vote stays
    ]), base);
    expect(s.supporters.map(x => [x.account, x.votes])).toEqual([['dusty', 1]]);
  });

  it('counts the user\'s dust votes toward reciprocity', () => {
    const s = aggregateSupporters(parseVoteOps([
      ecv('alice', 'me', 1e12, 1),
      ecv('me', 'alice', 0, 2, 'a1'), ecv('me', 'alice', 0, 3, 'a2'),
    ]), base);
    expect(s.supporters[0].votedBack).toBe(2);
  });

  it('counts reciprocity from the user\'s own outgoing votes in the window', () => {
    const s = aggregateSupporters(parseVoteOps([
      ecv('alice', 'me', 1e12, 1), ecv('bob', 'me', 1e12, 1),
      ecv('me', 'alice', 5e10, 2), ecv('me', 'alice', 5e10, 3), ecv('me', 'alice', -5e10, 4),
      ecv('me', 'bob', 5e10, 45),            // outside the window
      ecv('me', 'carol', 5e10, 1),           // not a supporter
    ]), base);
    const by = Object.fromEntries(s.supporters.map(x => [x.account, x.votedBack]));
    expect(by).toEqual({ alice: 2, bob: 0 });
  });

  it('ignores votes between two other accounts', () => {
    expect(aggregateSupporters(parseVoteOps([ecv('x', 'y', 1e12, 1)]), base).supporters).toEqual([]);
  });

  describe('gone quiet', () => {
    const regular = (who: string) => [20, 25, 28].map(d => ecv(who, 'me', 1e12, d));

    it('lists regulars from earlier in the window who stopped voting', () => {
      const s = aggregateSupporters(parseVoteOps([...regular('faded'), ...regular('steady'), ecv('steady', 'me', 1e12, 2), ecv('newbie', 'me', 1e12, 1)]), base);
      expect(s.quietDays).toBe(10);
      expect(s.goneQuiet.map(x => x.account)).toEqual(['faded']);
      expect(s.goneQuiet[0].earlierVotes).toBe(3);
    });

    it('needs at least 3 earlier votes to call someone a regular', () => {
      const s = aggregateSupporters(parseVoteOps([ecv('once', 'me', 1e12, 20), ecv('once', 'me', 1e12, 22), ecv('other', 'me', 1e12, 1)]), base);
      expect(s.goneQuiet).toEqual([]);
    });

    it('stays empty when nobody voted recently (the user likely has not posted)', () => {
      const s = aggregateSupporters(parseVoteOps(regular('faded')), base);
      expect(s.quietSuppressed).toBe(true);
      expect(s.goneQuiet).toEqual([]);
    });

    it('uses a 14-day quiet period on the 90-day window', () => {
      const s = aggregateSupporters(parseVoteOps([...[40, 50, 60].map(d => ecv('faded', 'me', 1e12, d)), ecv('faded', 'me', 1e12, 12), ecv('pal', 'me', 1e12, 1)]), { ...base, windowDays: 90 });
      expect(s.quietDays).toBe(14);
      expect(s.goneQuiet).toEqual([]);   // voted 12 days ago, inside the 14-day period
    });

    it('is skipped when the cap left too little history to compare', () => {
      const s = aggregateSupporters(parseVoteOps([...regular('faded'), ecv('pal', 'me', 1e12, 1)]), { ...base, coveredFromMs: NOW - 5 * DAY_MS });
      expect(s.goneQuiet).toEqual([]);
      expect(s.supporters.map(x => x.account)).toEqual(['pal']);
    });
  });
});

/** A fake node: `ops` are [seq, entry] tuples; returns up to `limit` with seq <= start, oldest first. */
const fakeNode = (ops: [number, any][]) => {
  const calls: [number, number][] = [];
  const fetchPage = async (start: number, limit: number) => {
    calls.push([start, limit]);
    const upto = start < 0 ? Infinity : start;
    const eligible = ops.filter(o => o[0] <= upto).sort((a, b) => a[0] - b[0]);
    return eligible.slice(-limit);
  };
  return { fetchPage, calls };
};

describe('collectWindow', () => {
  it('stops as soon as a page reaches past the window start', async () => {
    const ops = Array.from({ length: 50 }, (_, i) => ecv('a', 'me', 1, 49 - i, `p${i}`, i)); // 1 per day
    const { fetchPage, calls } = fakeNode(ops);
    const r = await collectWindow(fetchPage, NOW - 30 * DAY_MS, 10, 10);
    expect(r.capped).toBe(false);
    expect(r.pagesUsed).toBe(calls.length);
    expect(calls[0]).toEqual([-1, 10]);
    expect(calls[1]).toEqual([39, 10]);       // pages backwards from the oldest seq read
    expect(r.events.length).toBeGreaterThanOrEqual(31);
  });

  it('reports the cap and how far back it actually got', async () => {
    const ops = Array.from({ length: 100 }, (_, i) => ecv('a', 'me', 1, (99 - i) / 2, `p${i}`, i)); // 2 per day
    const { fetchPage } = fakeNode(ops);
    const r = await collectWindow(fetchPage, NOW - 90 * DAY_MS, 2, 10);
    expect(r.capped).toBe(true);
    expect(r.pagesUsed).toBe(2);
    expect(coveredDays({ windowDays: 90, windowStartMs: NOW - 90 * DAY_MS, coveredFromMs: r.coveredFromMs, pagesUsed: 2, capped: true }, NOW)).toBe(9);
  });

  it('ends cleanly at the start of a short history and clamps the last page', async () => {
    const ops = Array.from({ length: 15 }, (_, i) => ecv('a', 'me', 1, 1, `p${i}`, i + 3));
    const { fetchPage, calls } = fakeNode(ops);
    const r = await collectWindow(fetchPage, NOW - 30 * DAY_MS, 10, 10);
    expect(r.capped).toBe(false);
    expect(r.events).toHaveLength(15);
    expect(calls[1]).toEqual([7, 8]);         // start 7 -> limit 8 satisfies start >= limit - 1
  });

  it('propagates a node failure instead of reading it as an empty window', async () => {
    await expect(collectWindow(async () => { throw new Error('boom'); }, 0)).rejects.toThrow('boom');
  });
});

describe('loadSupporterReport', () => {
  it('assembles coverage and keeps the list when the price read fails', async () => {
    const { fetchPage } = fakeNode([ecv('alice', 'me', 1e12, 1, 'a', 1), ecv('alice', 'me', 1e12, 40, 'b', 0)]);
    const r = await loadSupporterReport('me', 30, { fetchPage, fetchRate: async () => { throw new Error('x'); }, now: () => NOW });
    expect(r.hbdPerRshare).toBe(0);
    expect(r.supporters.map(s => [s.account, s.votes, s.value])).toEqual([['alice', 1, 0]]);
    expect(r.coverage).toMatchObject({ windowDays: 30, capped: false, pagesUsed: 1 });
  });
});

describe('TtlCache', () => {
  it('expires entries after the TTL, per user and window', () => {
    const c = new TtlCache<number>(600_000);
    c.set(supporterCacheKey('Me', 30), 1, 0);
    expect(c.get(supporterCacheKey('me', 30), 599_999)).toBe(1);
    expect(c.get(supporterCacheKey('me', 90), 1)).toBeUndefined();
    expect(c.get(supporterCacheKey('me', 30), 600_000)).toBeUndefined();
  });
});

describe('vote back', () => {
  const post = (over: Record<string, unknown> = {}) => ({
    author: 'alice', permlink: 'my-post', title: 'Hello', created: iso(NOW - 2 * DAY_MS), is_paidout: false,
    active_votes: [{ voter: 'bob', rshares: 100 }], ...over,
  });

  describe('voteBackCandidates (look back through the last 7 days)', () => {
    const at = (days: number, permlink: string, over: Record<string, unknown> = {}) =>
      post({ permlink, created: iso(NOW - days * DAY_MS), ...over });
    const voted = { active_votes: [{ voter: 'me', rshares: 5 }] };
    it('takes the newest open post the user has not voted, skipping voted newer ones', () => {
      const r = voteBackCandidates([at(0.5, 'newest', voted), at(2, 'mid'), at(4, 'old')], 'me', NOW);
      expect(r.candidates.map(c => c.permlink)).toEqual(['mid', 'old']);
    });
    it('sorts by created itself (a pinned old post can come first from bridge)', () => {
      const r = voteBackCandidates([at(5, 'pinned'), at(1, 'new')], 'me', NOW);
      expect(r.candidates.map(c => c.permlink)).toEqual(['new', 'pinned']);
    });
    it('ignores posts past their 7-day payout window and payout-declined posts', () => {
      const r = voteBackCandidates([at(1, 'declined', { max_accepted_payout: '0.000 HBD' }), at(8, 'paid')], 'me', NOW);
      expect(r).toEqual({ candidates: [], reason: 'declined' });
    });
    it('names the closest miss: already-voted, then declined, then nothing recent, then no posts', () => {
      expect(voteBackCandidates([at(1, 'a', voted), at(2, 'b', { max_accepted_payout: '0.000 HBD' })], 'me', NOW).reason).toBe('already-voted');
      expect(voteBackCandidates([at(9, 'a'), at(20, 'b')], 'me', NOW).reason).toBe('paid-out');
      expect(voteBackCandidates([], 'me', NOW).reason).toBe('no-post');
      expect(voteBackCandidates(null, 'me', NOW).reason).toBe('no-post');
    });
  });
  it('treats a post within 30 minutes of payout as paid out (Keychain can sit open)', () => {
    expect(checkVoteBack(post({ payout_at: iso(NOW + 10 * 60_000) }), 'me', NOW)).toEqual({ ok: false, reason: 'paid-out' });
    expect(checkVoteBack(post({ payout_at: iso(NOW + 31 * 60_000) }), 'me', NOW).ok).toBe(true);
  });
  it('firstUnvoted takes the first candidate the chain says is unvoted, else null', async () => {
    const cs = [{ author: 'a', permlink: 'p1' }, { author: 'a', permlink: 'p2' }, { author: 'a', permlink: 'p3' }];
    const seen: string[] = [];
    const voted = (set: string[]) => async (_a: string, p: string) => { seen.push(p); return set.includes(p); };
    expect(await firstUnvoted(cs, voted(['p1']))).toEqual(cs[1]);
    expect(seen).toEqual(['p1', 'p2']); // stops at the first unvoted
    expect(await firstUnvoted(cs, voted(['p1', 'p2', 'p3']))).toBeNull();
    await expect(firstUnvoted(cs, async () => { throw new Error('rpc'); })).rejects.toThrow('rpc');
  });
  it('accepts a fresh post the user has not voted', () => {
    expect(checkVoteBack(post(), 'me', NOW)).toEqual({ ok: true, author: 'alice', permlink: 'my-post', title: 'Hello' });
  });
  it('skips posts past payout', () => {
    expect(checkVoteBack(post({ created: iso(NOW - 8 * DAY_MS) }), 'me', NOW)).toEqual({ ok: false, reason: 'paid-out' });
    expect(checkVoteBack(post({ is_paidout: true }), 'me', NOW)).toEqual({ ok: false, reason: 'paid-out' });
  });
  it('uses payout_at when present, with no 12-hour lockout before it', () => {
    const p = post({ created: iso(NOW - 6.9 * DAY_MS), payout_at: iso(NOW + 3600_000) });
    expect(checkVoteBack(p, 'me', NOW).ok).toBe(true);
    expect(checkVoteBack(post({ payout_at: iso(NOW - 1000) }), 'me', NOW)).toEqual({ ok: false, reason: 'paid-out' });
  });
  it('skips posts the user already voted', () => {
    expect(checkVoteBack(post({ active_votes: [{ voter: 'Me', rshares: 5 }] }), 'me', NOW)).toEqual({ ok: false, reason: 'already-voted' });
  });
  it('treats a dust entry (rshares 0) in active_votes as already voted', () => {
    expect(checkVoteBack(post({ active_votes: [{ voter: 'me', rshares: 0 }] }), 'me', NOW)).toEqual({ ok: false, reason: 'already-voted' });
  });
  describe('lost votes are refused', () => {
    // Shape from bridge.get_account_posts: max_accepted_payout is on every post.
    it('open: an unvoted post before payout with payout accepted', () => {
      expect(checkVoteBack(post({ max_accepted_payout: '1000000.000 HBD', payout_at: iso(NOW + DAY_MS) }), 'me', NOW).ok).toBe(true);
    });
    it('declined: max_accepted_payout "0.000 HBD" (live: @doscuervos, Dec 2026)', () => {
      expect(checkVoteBack(post({ max_accepted_payout: '0.000 HBD', payout_at: iso(NOW + DAY_MS) }), 'me', NOW))
        .toEqual({ ok: false, reason: 'declined' });
    });
    it('declined: a zero or unparsable max_accepted_payout in any spelling', () => {
      for (const m of ['0 HBD', '0.000 SBD', '', 'garbage']) {
        expect(checkVoteBack(post({ max_accepted_payout: m }), 'me', NOW)).toEqual({ ok: false, reason: 'declined' });
      }
    });
    it('paid out wins over declined, and declined over already-voted', () => {
      expect(checkVoteBack(post({ max_accepted_payout: '0.000 HBD', payout_at: iso(NOW - 1) }), 'me', NOW))
        .toEqual({ ok: false, reason: 'paid-out' });
      expect(checkVoteBack(post({ max_accepted_payout: '0.000 HBD', active_votes: [{ voter: 'me' }] }), 'me', NOW))
        .toEqual({ ok: false, reason: 'declined' });
    });
    it('has user-facing text for every reason', () => {
      expect(Object.keys(VOTE_BACK_BLOCK_TEXT).sort()).toEqual(['already-voted', 'declined', 'no-post', 'paid-out']);
      expect(VOTE_BACK_BLOCK_TEXT['paid-out']).toBe('No post of theirs is still open for votes');
    });
  });

  it('handles a supporter with no posts', () => {
    expect(checkVoteBack(null, 'me', NOW)).toEqual({ ok: false, reason: 'no-post' });
  });
  it('builds a posting vote op in basis points, clamped to 1..100%', () => {
    expect(buildVoteOp('Me', 'alice', 'my-post', 50)).toEqual(['vote', { voter: 'me', author: 'alice', permlink: 'my-post', weight: 5000 }]);
    expect(buildVoteOp('me', 'alice', 'p', 250)[1].weight).toBe(10000);
    expect(buildVoteOp('me', 'alice', 'p', -5)[1].weight).toBe(100);
  });
});

describe('buildShareText', () => {
  it('lists up to five accounts with the period and credit', () => {
    const s = ['a', 'b', 'c', 'd', 'e', 'f'].map(account => ({ account }));
    expect(buildShareText(s, 30)).toBe('My top supporters on Hive this month: @a, @b, @c, @d, @e, via HivePulse');
    expect(buildShareText(s.slice(0, 2), 90)).toBe('My top supporters on Hive these last 3 months: @a, @b, via HivePulse');
    expect(buildShareText([], 30)).toBe('');
  });
});

describe('runPool', () => {
  it('runs every item with at most `limit` in flight, despite failures', async () => {
    let active = 0, peak = 0;
    const done: number[] = [];
    await runPool([1, 2, 3, 4, 5, 6, 7, 8, 9], 4, async n => {
      active++; peak = Math.max(peak, active);
      await new Promise(r => setTimeout(r, 5));
      active--;
      if (n === 3) throw new Error('rpc down');
      done.push(n);
    });
    expect(peak).toBe(4);
    expect(done.sort()).toEqual([1, 2, 4, 5, 6, 7, 8, 9]);
  });
  it('is a no-op on an empty list', async () => {
    await expect(runPool([], 4, async () => {})).resolves.toBeUndefined();
  });
});

describe('TtlCache per-entry TTL', () => {
  it('lets one entry expire sooner than the default, and clear() empties it', () => {
    const c = new TtlCache<string>(600_000);
    c.set('open', 'o', 0);
    c.set('blocked', 'b', 0, 120_000);
    expect(c.get('blocked', 119_999)).toBe('b');
    expect(c.get('blocked', 120_000)).toBeUndefined();
    expect(c.get('open', 120_000)).toBe('o');
    c.clear();
    expect(c.get('open', 1)).toBeUndefined();
  });
});

describe('vote-back pre-check', () => {
  const open: Precheck = { state: 'open' };
  const paid: Precheck = { state: 'blocked', reason: 'paid-out' };

  it('keeps blocked results for 2 minutes and open ones for 10', () => {
    expect(precheckTtl(paid)).toBe(PRECHECK_BLOCKED_TTL_MS);
    expect(PRECHECK_BLOCKED_TTL_MS).toBe(120_000);
    expect(precheckTtl(open)).toBe(600_000);
    expect(precheckTtl({ state: 'blocked', reason: 'already-voted' })).toBe(600_000);
  });

  it('labels already-voted rows "Voted" and other blocked rows "No open post"', () => {
    expect(blockedLabel({ state: 'blocked', reason: 'already-voted' })).toBe('Voted');
    for (const reason of ['paid-out', 'declined', 'no-post'] as const) {
      expect(blockedLabel({ state: 'blocked', reason })).toBe('No open post');
    }
    expect(blockedLabel(open)).toBeNull();
    expect(blockedLabel(undefined)).toBeNull();
  });

  it('re-requests a row another (unmounted) panel left pending, never waits on it', () => {
    const cache = new TtlCache<Precheck>(600_000);
    cache.set(precheckKey('me', 'cached'), open);
    // The old mount's pending set is gone with it; this mount starts with an empty one.
    const oldMountPending = new Set([precheckKey('me', 'inflight')]);
    const thisMountPending = new Set<string>();
    const visible = ['cached', 'inflight', 'fresh', 'broken'];
    const failed = new Set([precheckKey('me', 'broken')]);
    expect(oldMountPending.size).toBe(1);
    expect(precheckTodo(visible, 'me', cache, thisMountPending, failed)).toEqual(['inflight', 'fresh']);
    // ...and does not start a duplicate within the same mount.
    thisMountPending.add(precheckKey('me', 'inflight'));
    expect(precheckTodo(visible, 'me', cache, thisMountPending, failed)).toEqual(['fresh']);
  });

  it('keys results by voter, so an account switch never reuses them', () => {
    const cache = new TtlCache<Precheck>(600_000);
    cache.set(precheckKey('alice', 'bob'), paid);
    expect(precheckTodo(['bob'], 'carol', cache, new Set(), new Set())).toEqual(['bob']);
    expect(precheckTodo(['bob'], 'Alice', cache, new Set(), new Set())).toEqual([]);
  });
});
