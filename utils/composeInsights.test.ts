import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  parseAsset, postPayout, parseHiveTime, percentile, median, ownRootPosts, payoutRange,
  hourBuckets, bestWindow, formatWindow, utcOffsetLabel, tagStats, pickCommunity,
  authorFromPath, mapLimit, summarizeVotes, timingHeadline, windowsOverlap, createLoadCache, fetchPaged, pickTimingSample, publishSpanHours, publishHours, isMissingTagError, MIN_SAMPLE, type InsightPost,
} from './composeInsights';

const composeSrc = readFileSync(resolve(__dirname, '../compose.ts'), 'utf8').split('\r\n').join('\n');

const post = (o: Partial<InsightPost> & { pay?: number }): InsightPost => ({
  author: 'alice', depth: 0, created: '2026-12-08T12:00:00',
  author_payout_value: '0.000 HBD', curator_payout_value: '0.000 HBD',
  pending_payout_value: `${(o.pay ?? 0).toFixed(3)} HBD`, ...o,
});

describe('parseAsset', () => {
  it('reads Hive asset strings', () => {
    expect(parseAsset('1.234 HBD')).toBe(1.234);
    expect(parseAsset('0.000 HIVE')).toBe(0);
    expect(parseAsset(' 12.5 HBD ')).toBe(12.5);
    expect(parseAsset('1,000.500 HBD')).toBe(1000.5);
  });
  it('never returns NaN', () => {
    expect(parseAsset('')).toBe(0);
    expect(parseAsset('HBD')).toBe(0);
    expect(parseAsset(undefined)).toBe(0);
    expect(parseAsset(null)).toBe(0);
    expect(parseAsset(NaN)).toBe(0);
    expect(parseAsset(3.5)).toBe(3.5);
  });
});

describe('postPayout', () => {
  it('sums paid author + curator + pending', () => {
    expect(postPayout({ author_payout_value: '1.500 HBD', curator_payout_value: '1.250 HBD', pending_payout_value: '0.000 HBD' })).toBeCloseTo(2.75);
    expect(postPayout({ author_payout_value: '0.000 HBD', curator_payout_value: '0.000 HBD', pending_payout_value: '4.321 HBD' })).toBeCloseTo(4.321);
  });
  it('falls back to bridge payout number when strings are missing', () => {
    expect(postPayout({ payout: 7.7 })).toBe(7.7);
    expect(postPayout({})).toBe(0);
  });
});

describe('parseHiveTime', () => {
  it('treats zone-less Hive timestamps as UTC', () => {
    expect(parseHiveTime('2026-12-08T14:21:57')).toBe(Date.UTC(2026, 11, 8, 14, 21, 57));
    expect(parseHiveTime('2026-12-08T14:21:57Z')).toBe(Date.UTC(2026, 11, 8, 14, 21, 57));
  });
  it('is NaN for junk', () => {
    expect(parseHiveTime('')).toBeNaN();
    expect(parseHiveTime(undefined)).toBeNaN();
  });
});

describe('percentile / median', () => {
  it('interpolates linearly', () => {
    const s = [1, 2, 3, 4, 5];
    expect(percentile(s, 0)).toBe(1);
    expect(percentile(s, 0.25)).toBe(2);
    expect(percentile(s, 0.5)).toBe(3);
    expect(percentile(s, 0.75)).toBe(4);
    expect(percentile(s, 1)).toBe(5);
    expect(percentile([10, 20], 0.5)).toBe(15);
  });
  it('handles tiny and empty inputs', () => {
    expect(percentile([], 0.5)).toBeNaN();
    expect(percentile([7], 0.9)).toBe(7);
  });
  it('median sorts its input without mutating it', () => {
    const v = [5, 1, 3];
    expect(median(v)).toBe(3);
    expect(v).toEqual([5, 1, 3]);
    expect(median([4, 1, 3, 2])).toBe(2.5);
  });
});

describe('ownRootPosts / payoutRange', () => {
  it('excludes reblogs, other authors, comments and declined payouts', () => {
    const posts = [
      post({ pay: 1 }),
      post({ pay: 99, author: 'bob' }),
      post({ pay: 99, reblogged_by: ['alice'] }),
      post({ pay: 99, depth: 1 }),
      post({ pay: 0, max_accepted_payout: '0.000 HBD' }),
      post({ pay: 2, max_accepted_payout: '1000000.000 HBD' }),
    ];
    expect(ownRootPosts(posts, 'Alice').map(postPayout)).toEqual([1, 2]);
  });
  it('gives the 25th–75th range and median', () => {
    const posts = [1, 2, 3, 4, 5, 6, 7, 8, 9].map(pay => post({ pay }));
    const r = payoutRange(posts, 'alice');
    expect(r).toMatchObject({ n: 9, tooSmall: false, p25: 3, median: 5, p75: 7 });
  });
  it(`flags a sample under ${MIN_SAMPLE} posts as too small`, () => {
    const r = payoutRange([1, 2, 3, 4].map(pay => post({ pay })), 'alice');
    expect(r.n).toBe(4);
    expect(r.tooSmall).toBe(true);
    expect(payoutRange([], 'alice')).toMatchObject({ n: 0, tooSmall: true });
  });
  it('leaves out unpaid posts under a day old, which read as ~$0', () => {
    const now = Date.UTC(2026, 11, 10, 12);
    const ago = (h: number) => new Date(now - h * 3600000).toISOString().slice(0, 19);
    const posts = [
      post({ pay: 0.01, created: ago(0.1) }), post({ pay: 0.2, created: ago(5) }),
      ...[4, 5, 6, 7, 8].map((pay, i) => post({ pay, created: ago(30 + i * 24) })),
    ];
    const r = payoutRange(posts, 'alice', undefined, now);
    expect(r).toMatchObject({ n: 5, fresh: 2, basis: 'mixed', median: 6 });
  });
  it('uses only paid-out posts once there are enough of them', () => {
    const now = Date.UTC(2026, 11, 10, 12);
    const paid = [1, 2, 3, 4, 5].map(v => post({
      is_paidout: true, author_payout_value: `${v.toFixed(3)} HBD`, created: '2026-11-01T00:00:00',
    }));
    const pending = [100, 200].map(pay => post({ pay, created: '2026-12-08T00:00:00' }));
    const r = payoutRange([...paid, ...pending], 'alice', undefined, now);
    expect(r).toMatchObject({ n: 5, basis: 'paid', median: 3, fresh: 0 });
    // Four paid-out posts are not enough on their own, so settled pending ones join them.
    expect(payoutRange([...paid.slice(1), ...pending], 'alice', undefined, now)).toMatchObject({ n: 6, basis: 'mixed' });
  });
  it('adds the author median in the chosen community when they post there', () => {
    const posts = [
      post({ pay: 1, community: 'hive-1' , category: 'hive-1' }),
      post({ pay: 3, community: 'hive-1', category: 'hive-1' }),
      post({ pay: 10, category: 'photography' }),
    ];
    expect(payoutRange(posts, 'alice', 'hive-1').community).toEqual({ name: 'hive-1', n: 2, median: 2 });
    expect(payoutRange(posts, 'alice', 'photography').community?.median).toBe(10);
    expect(payoutRange(posts, 'alice', 'hive-9').community).toBeUndefined();
  });
});

describe('hourBuckets', () => {
  it('weights by positive rshares and ignores downvotes', () => {
    const { buckets, weighted, votes } = hourBuckets([
      { time: '2026-12-08T14:05:00', rshares: 100 },
      { time: '2026-12-08T14:55:00', rshares: '50' },
      { time: '2026-12-09T03:00:00', rshares: 10 },
      { time: '2026-12-09T05:00:00', rshares: -500 },
      { time: 'garbage', rshares: 999 },
    ]);
    expect(weighted).toBe(true);
    expect(votes).toBe(4);
    expect(buckets[14]).toBe(150);
    expect(buckets[3]).toBe(10);
    expect(buckets[5]).toBe(0);
    expect(buckets.length).toBe(24);
  });
  it('counts votes when no vote carries rshares', () => {
    const { buckets, weighted } = hourBuckets([
      { time: '2026-12-08T01:00:00' }, { time: '2026-12-08T01:30:00', rshares: 0 }, { time: '2026-12-08T23:59:59' },
    ]);
    expect(weighted).toBe(false);
    expect(buckets[1]).toBe(2);
    expect(buckets[23]).toBe(1);
  });
});

describe('bestWindow', () => {
  it('finds the heaviest 3-hour window', () => {
    const b = new Array(24).fill(1);
    b[14] = 10; b[15] = 10; b[16] = 10;
    expect(bestWindow(b)).toEqual({ start: 14, width: 3, share: 30 / (30 + 21) });
  });
  it('wraps past midnight', () => {
    const b = new Array(24).fill(0);
    b[23] = 5; b[0] = 5; b[1] = 5;
    expect(bestWindow(b)?.start).toBe(23);
  });
  it('breaks ties toward the earliest hour, and is null with no data', () => {
    const b = new Array(24).fill(0);
    b[2] = 1; b[10] = 1;
    expect(bestWindow(b, 1)?.start).toBe(2);
    expect(bestWindow(new Array(24).fill(0))).toBeNull();
    expect(bestWindow([1, 2, 3])).toBeNull();
  });
});

describe('summarizeVotes / timingHeadline', () => {
  const at = (h: number, m = 0) => `2026-12-08T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00`;
  // The #actifit shape: many small votes 01-03 UTC, one whale 15-17 UTC.
  const actifit = [
    ...Array.from({ length: 40 }, (_, i) => ({ time: at(1 + (i % 3), i), voter: `v${i}`, rshares: 10 })),
    { time: at(15), voter: 'planetoceana', rshares: 2000 },
    { time: at(16), voter: 'planetoceana', rshares: 2000 },
    { time: at(16, 30), voter: 'small', rshares: 100 },
    { time: at(17), voter: 'other', rshares: 300 },
  ];
  it('finds the count window separately from the value window', () => {
    const s = summarizeVotes(actifit);
    expect(s.valueWindow?.start).toBe(15);
    expect(s.countWindow?.start).toBe(1);
    expect(s.counts[1] + s.counts[2] + s.counts[3]).toBe(40);
    expect(s.votes).toBe(44);
  });
  it('names a voter holding over half the value window, quoting their share of ALL value', () => {
    const d = summarizeVotes(actifit).dominant;
    expect(d?.voter).toBe('planetoceana');
    expect(d?.share).toBeCloseTo(4000 / 4800);
    expect(d?.windowShare).toBeCloseTo(4000 / 4400);
  });
  it('names nobody when value is spread out', () => {
    const spread = Array.from({ length: 30 }, (_, i) => ({ time: at(15 + (i % 3)), voter: `u${i % 10}`, rshares: 100 }));
    expect(summarizeVotes(spread).dominant).toBeNull();
    // exactly half is not "more than half"
    expect(summarizeVotes([{ time: at(5), voter: 'a', rshares: 1 }, { time: at(5), voter: 'b', rshares: 1 }]).dominant).toBeNull();
  });
  it('states both windows when they differ, with local times and the curator line', () => {
    const h = timingHeadline(summarizeVotes(actifit), 180);
    expect(h.lines[0]).toMatch(/^Most vote value: 15:00–18:00 UTC \(\d+%\) · most votes: 01:00–04:00 UTC \(\d+%\)$/);
    expect(h.lines[1]).toBe('Your time (UTC+3): value 18:00–21:00 · votes 04:00–07:00');
    expect(h.curator).toBe('Mostly one curator: @planetoceana (83% of all vote value here)');
    expect(timingHeadline(summarizeVotes(actifit), 0).lines).toHaveLength(1);
  });
  it('keeps one line when the windows overlap, and when nothing is weighted', () => {
    const same = Array.from({ length: 12 }, (_, i) => ({ time: at(14 + (i % 3)), voter: `u${i}`, rshares: 50 }));
    const h = timingHeadline(summarizeVotes(same), 0);
    expect(h.lines).toEqual(['Most vote value (100%) landed 14:00–17:00 UTC']);
    expect(h.curator).toBeNull();
    const unweighted = same.map(v => ({ time: v.time, voter: v.voter }));
    expect(timingHeadline(summarizeVotes(unweighted), 60).lines).toEqual(['Most votes (100%) landed 14:00–17:00 UTC · your time 15:00–18:00 (UTC+1)']);
  });
  it('says "mostly" only for a majority of ALL value; otherwise quotes the window share', () => {
    // Window 15-18 holds 600 of 1600; @w gives 400 of it (67% of window, 25% overall).
    const votes = [
      { time: at(15), voter: 'w', rshares: 400 }, { time: at(16), voter: 'x', rshares: 200 },
      ...Array.from({ length: 10 }, (_, i) => ({ time: at(i < 5 ? 2 : 8), voter: `u${i}`, rshares: 100 })),
    ];
    const h = timingHeadline(summarizeVotes(votes), 0);
    expect(h.curator).toBe('One curator, @w, gave 67% of the value in that window (25% overall)');
  });
  it('counts upvotes only in the vote-count strip (no downvotes, no removed votes)', () => {
    const s = summarizeVotes([
      { time: at(4), voter: 'a', rshares: 100 },
      { time: at(9), voter: 'flag1', rshares: -500 }, { time: at(9), voter: 'flag2', rshares: -500 },
      { time: at(9), voter: 'gone', rshares: 0 },
    ]);
    expect(s.counts[9]).toBe(0);
    expect(s.counts[4]).toBe(1);
  });
  it('windowsOverlap wraps midnight', () => {
    expect(windowsOverlap({ start: 22, width: 3, share: 0 }, { start: 0, width: 3, share: 0 })).toBe(true);
    expect(windowsOverlap({ start: 15, width: 3, share: 0 }, { start: 1, width: 3, share: 0 })).toBe(false);
    expect(windowsOverlap({ start: 14, width: 3, share: 0 }, { start: 16, width: 3, share: 0 })).toBe(true);
  });
});

describe('formatWindow / utcOffsetLabel', () => {
  it('formats UTC and shifted windows, wrapping the clock', () => {
    expect(formatWindow(14, 3)).toBe('14:00–17:00');
    expect(formatWindow(22, 3)).toBe('22:00–01:00');
    expect(formatWindow(14, 3, 180)).toBe('17:00–20:00');
    expect(formatWindow(1, 3, -300)).toBe('20:00–23:00');
    expect(formatWindow(14, 3, 330)).toBe('19:30–22:30');
    expect(formatWindow(23, 3, -570)).toBe('13:30–16:30');
  });
  it('labels offsets', () => {
    expect(utcOffsetLabel(0)).toBe('UTC');
    expect(utcOffsetLabel(180)).toBe('UTC+3');
    expect(utcOffsetLabel(-240)).toBe('UTC-4');
    expect(utcOffsetLabel(330)).toBe('UTC+5:30');
  });
});

describe('tagStats', () => {
  const now = Date.UTC(2026, 11, 10, 12, 0, 0);
  const at = (hoursAgo: number) => new Date(now - hoursAgo * 3600000).toISOString().slice(0, 19);
  it('counts in-window root posts and their median payout', () => {
    const posts = [
      post({ created: at(1), pay: 1 }), post({ created: at(30), pay: 3 }),
      post({ created: at(100), pay: 5 }), post({ created: at(24 * 8), pay: 100 }),
      post({ created: at(2), pay: 50, depth: 1 }),
    ];
    const s = tagStats('photography', posts, now, { more: true });
    expect(s.count).toBe(3);
    expect(s.capped).toBe(false);
    expect(s.medianPayout).toBe(3);
    expect(s.perDay).toBeCloseTo(3 / 7);
    expect(s.hint).toBe('quiet');
  });
  it('ignores pinned posts', () => {
    const s = tagStats('c', [post({ created: at(1) }), post({ created: at(24 * 60), stats: { is_pinned: true } })], now, { more: true });
    expect(s.count).toBe(1);
    expect(s.capped).toBe(true);
  });
  it('treats a capped fetch inside the window as a floor and measures the rate over its span', () => {
    const posts = Array.from({ length: 50 }, (_, i) => post({ created: at(i * 0.5), pay: i }));
    expect(tagStats('hive', posts, now).capped).toBe(false);
    const s = tagStats('hive', posts, now, { more: true });
    expect(s.capped).toBe(true);
    expect(s.count).toBe(50);
    expect(s.perDay).toBeGreaterThan(10);
    expect(s.hint).toBe('busy');
  });
  it('says trending when the tag is in trending topics, and NaN median when empty', () => {
    expect(tagStats('x', [post({ created: at(1) })], now, { trending: true }).hint).toBe('trending');
    expect(tagStats('x', [], now).medianPayout).toBeNaN();
    expect(tagStats('x', Array.from({ length: 14 }, () => post({ created: at(5) })), now).hint).toBe('steady');
  });
});

describe('pickCommunity / authorFromPath', () => {
  it('prefers a hive-NNNNN tag, then the URL, then the first tag', () => {
    expect(pickCommunity(['photo', 'hive-177727'])).toEqual({ tag: 'hive-177727', isCommunity: true });
    expect(pickCommunity(['photo'], 'https://ecency.com/submit?com=hive-167922')).toEqual({ tag: 'hive-167922', isCommunity: true });
    expect(pickCommunity(['photo', 'travel'])).toEqual({ tag: 'photo', isCommunity: false });
    expect(pickCommunity([])).toBeNull();
  });
  it('reads the author from editor paths', () => {
    expect(authorFromPath('/@hdev/my-post/edit')).toBe('hdev');
    expect(authorFromPath('/e/@itx.wardah/draft')).toBe('itx.wardah');
    expect(authorFromPath('/submit')).toBeNull();
    // A post or profile URL is not proof of who is writing.
    expect(authorFromPath('/@bob/publishing-tips')).toBeNull();
    expect(authorFromPath('/@bob')).toBeNull();
    expect(authorFromPath('/hive-1/@bob/post/edit')).toBeNull();
  });
});

describe('fetchPaged', () => {
  const now = Date.UTC(2026, 11, 10, 12);
  const feed = Array.from({ length: 45 }, (_, i) => ({
    author: 'a', permlink: `p${i}`, created: new Date(now - i * 3600000 * 6).toISOString().slice(0, 19),
  }));
  const pager = (calls: Array<string | undefined>, failAt = -1) => async (start?: { author: string; permlink: string }) => {
    calls.push(start?.permlink);
    if (calls.length - 1 === failAt) return null;
    const from = start ? feed.findIndex(p => p.permlink === start.permlink) + 1 : 0;
    return feed.slice(from, from + 20);
  };
  it('follows the cursor and stops on a short page', async () => {
    const calls: Array<string | undefined> = [];
    const r = await fetchPaged(pager(calls), { pageSize: 20, maxPages: 5 });
    expect(calls).toEqual([undefined, 'p19', 'p39']);
    expect(r?.posts.length).toBe(45);
    expect(r?.more).toBe(false);
  });
  it('stops once the feed passes stopBefore, and reports more at the page cap', async () => {
    const calls: Array<string | undefined> = [];
    const r = await fetchPaged(pager(calls), { pageSize: 20, maxPages: 5, stopBefore: now - 7 * 86400000 });
    expect(calls.length).toBe(2); // the 2nd page reaches 9.5 days back
    expect(r?.more).toBe(false);
    const capped = await fetchPaged(pager([]), { pageSize: 20, maxPages: 1 });
    expect(capped).toMatchObject({ more: true });
    expect(capped?.posts.length).toBe(20);
  });
  it('stops when enough() says so, reporting more', async () => {
    const calls: Array<string | undefined> = [];
    const r = await fetchPaged(pager(calls), { pageSize: 20, maxPages: 5, enough: (_posts, pages) => pages >= 1 });
    expect(calls.length).toBe(1);
    expect(r).toMatchObject({ more: true });
  });
  it('is null when the first page fails and keeps earlier pages when a later one does', async () => {
    expect(await fetchPaged(pager([], 0), { pageSize: 20, maxPages: 3 })).toBeNull();
    const r = await fetchPaged(pager([], 1), { pageSize: 20, maxPages: 3 });
    expect(r?.posts.length).toBe(20);
    expect(await fetchPaged(async () => { throw new Error('x'); }, { pageSize: 20, maxPages: 3 })).toBeNull();
  });
});

describe('pickTimingSample', () => {
  const now = Date.UTC(2026, 11, 10, 12);
  const p = (hoursAgo: number, extra: Partial<InsightPost> = {}): InsightPost =>
    ({ author: 'a', permlink: `h${hoursAgo}`, created: new Date(now - hoursAgo * 3600000).toISOString().slice(0, 19), ...extra });
  it('takes settled posts only, newest first', () => {
    const posts = [p(1), p(5), p(20), p(30), p(50), p(100)];
    expect(pickTimingSample(posts, now, 4).map(x => x.permlink)).toEqual(['h30', 'h50', 'h100']);
  });
  it('spreads the sample across publish hours instead of taking the newest batch', () => {
    // A busy tag: 30 posts published within 90 minutes (newest), then 1 per hour across a day.
    const burst = Array.from({ length: 30 }, (_, i) => p(25 + i * 0.05));
    const day = Array.from({ length: 24 }, (_, i) => p(28 + i));
    const s = pickTimingSample([...burst, ...day], now, 20);
    expect(s).toHaveLength(20);
    const hours = new Set(s.map(x => x.created.slice(11, 13)));
    expect(hours.size).toBe(20); // one per publish hour, not 20 from the burst
    expect(publishSpanHours(s)).toBeGreaterThan(18); // the burst alone spans 1.5h
    // newest first
    const t = s.map(x => Date.parse(x.created + 'Z'));
    expect([...t].sort((a, b) => b - a)).toEqual(t);
  });
  it('does not always drop the same clock hours when there are more hours than slots', () => {
    // One post per hour for a day, newest at 23:00 (now 12:00, so 37h ago = 23:00).
    const day = Array.from({ length: 24 }, (_, i) => p(37 + i));
    const hours = new Set(pickTimingSample(day, now, 20).map(x => x.created.slice(11, 13)));
    for (const h of ['20', '21', '22', '23']) expect(hours.has(h)).toBe(true);
  });
  it('with n = 24 (what the panel times), a full day gives every publish hour', () => {
    const day = Array.from({ length: 30 }, (_, i) => p(25 + i));
    expect(new Set(pickTimingSample(day, now, 24).map(x => x.created.slice(11, 13))).size).toBe(24);
  });
  it('publishHours lists distinct UTC publish hours, ascending, across days', () => {
    // now 12:00 UTC: 33h ago = 03:00, 33.5h = 02:30, 75h = 09:00, 67h = 17:00
    expect(publishHours([p(33), p(75), p(67), p(33.5)])).toEqual([2, 3, 9, 17]);
  });
  it('takes a second post from an hour only after every hour has given one', () => {
    const posts = [p(29.8), p(29.9), p(30), p(40)]; // three at 06:xx, one at 20:00
    expect(pickTimingSample(posts, now, 2).map(x => x.permlink).sort()).toEqual(["h29.8", "h40"]);
    expect(pickTimingSample(posts, now, 3)).toHaveLength(3);
  });
  it('returns nothing when no post has settled (a busy tag whose feed spans hours)', () => {
    expect(pickTimingSample([p(0.5), p(3), p(11.7)], now)).toEqual([]);
  });
  it('skips pinned posts and comments', () => {
    const posts = [p(30, { stats: { is_pinned: true } }), p(40, { depth: 1 }), p(60)];
    expect(pickTimingSample(posts, now).map(x => x.permlink)).toEqual(['h60']);
  });
});

describe('isMissingTagError', () => {
  it('recognises bridge asserts for unknown tags and communities', () => {
    expect(isMissingTagError({ code: -32602, data: { extension: { assertion_expression: 'Tag hive-999999 does not exist' } } })).toBe(true);
    expect(isMissingTagError({ message: 'given community name is not valid' })).toBe(true);
    expect(isMissingTagError({ code: -32000, message: 'Internal Error' })).toBe(false);
    expect(isMissingTagError(undefined)).toBe(false);
  });
});

describe('mapLimit', () => {
  it('keeps order and never exceeds the limit', async () => {
    let inFlight = 0, peak = 0;
    const out = await mapLimit([5, 1, 3, 2, 4], 2, async (x) => {
      inFlight++; peak = Math.max(peak, inFlight);
      await new Promise(r => setTimeout(r, x));
      inFlight--;
      return x * 10;
    });
    expect(out).toEqual([50, 10, 30, 20, 40]);
    expect(peak).toBeLessThanOrEqual(2);
    expect(await mapLimit([], 3, async x => x)).toEqual([]);
  });
});

describe('createLoadCache', () => {
  it('loads once, serves from cache within the TTL, and reloads after it', async () => {
    let t = 0, calls = 0, settled = 0;
    const c = createLoadCache<number>({ ttlMs: 1000, now: () => t });
    const load = async () => { calls++; return 42; };
    expect(c.get('k', load, () => settled++).state).toBe('loading');
    expect(c.get('k', load).state).toBe('loading');
    await new Promise(r => setTimeout(r, 0));
    expect(settled).toBe(1);
    expect(c.get('k', load)).toMatchObject({ state: 'ok', value: 42 });
    expect(calls).toBe(1);
    t = 2000;
    expect(c.get('k', load).state).toBe('loading');
    expect(calls).toBe(2);
  });
  it('caches failures (null or throw) as errors for the shorter error TTL', async () => {
    let t = 0;
    const c = createLoadCache<number>({ errorTtlMs: 100, now: () => t });
    c.get('a', async () => null);
    c.get('b', async () => { throw new Error('down'); });
    await new Promise(r => setTimeout(r, 0));
    expect(c.peek('a')?.state).toBe('error');
    expect(c.peek('b')?.state).toBe('error');
    t = 50;
    expect(c.get('a', async () => 1).state).toBe('error');
    t = 200;
    expect(c.get('a', async () => 1).state).toBe('loading');
  });
});

/**
 * A library the shipping code does not call proves nothing (AGENTS.md, `withRollover`).
 * These read compose.ts to prove the panel uses this module, and that the Insights tab
 * stays out of the score.
 */
describe('compose.ts wiring', () => {
  it('imports the insights module and adds the tab', () => {
    expect(composeSrc).toMatch(/from '\.\/utils\/composeInsights'/);
    expect(composeSrc).toMatch(/mkTab\('insights'/);
    expect(composeSrc).toMatch(/payoutRange\(/);
    expect(composeSrc).toMatch(/summarizeVotes\(/);
    expect(composeSrc).toMatch(/timingHeadline\(/);
    expect(composeSrc).toMatch(/tagStats\(/);
  });
  it('keeps insights out of analyze() and analyzeGeo()', () => {
    for (const fn of ['const analyze = (', 'const analyzeGeo = (']) {
      const start = composeSrc.indexOf(fn);
      const end = composeSrc.indexOf('\n};', start);
      expect(start).toBeGreaterThan(-1);
      expect(composeSrc.slice(start, end)).not.toMatch(/insight|composeInsights|payoutRange|tagStats|hourBuckets|feedCache|timingCache/i);
    }
  });
  it('renderPanel records lastArgs BEFORE the Insights early return', () => {
    // Otherwise switching back to SEO/GEO after typing on the Insights tab would show a stale analysis.
    const start = composeSrc.indexOf('function renderPanel(');
    const fn = composeSrc.slice(start, composeSrc.indexOf('\n}', start));
    const setArgs = fn.indexOf('lastArgs = {');
    const early = fn.indexOf("if (activeTab === 'insights')");
    expect(setArgs).toBeGreaterThan(-1);
    expect(early).toBeGreaterThan(setArgs);
  });
});
