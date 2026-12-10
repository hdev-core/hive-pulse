/**
 * Publish-time intelligence for the compose panel's "Insights" tab: the pure data logic,
 * kept out of compose.ts so it can be tested under Node (compose.ts is a content-script
 * IIFE that touches `document` and `chrome` on load).
 *
 * Everything here is ADVISORY. Nothing in this module feeds the SEO or GEO score, and
 * nothing in the score reads it: the contest is judged by scripts/lib/seo-score.mjs and
 * this file must never be imported there.
 */

/** Fewer posts than this and a percentile range is noise, so the panel says so instead. */
export const MIN_SAMPLE = 5;

/** How long a fetched author / community / tag result is reused, in milliseconds. */
export const CACHE_TTL_MS = 10 * 60 * 1000;

/** "1.234 HBD" → 1.234. Anything unparseable is 0, never NaN. Numbers pass through. */
export const parseAsset = (v: unknown): number => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  if (typeof v !== 'string') return 0;
  const n = parseFloat(v.trim().split(/\s+/)[0].replace(/,/g, ''));
  return Number.isFinite(n) ? n : 0;
};

/** The minimal shape of a bridge post this module reads. */
export interface InsightPost {
  author?: string;
  permlink?: string;
  category?: string;
  community?: string;
  created?: string;
  depth?: number;
  is_paidout?: boolean;
  payout?: number;
  author_payout_value?: string;
  curator_payout_value?: string;
  pending_payout_value?: string;
  max_accepted_payout?: string;
  reblogged_by?: string[];
  stats?: { is_pinned?: boolean };
}

/**
 * A post's payout in HBD: what it was paid (author + curator) once paid out, plus whatever
 * is still pending. Falls back to bridge's precomputed `payout` number when the strings
 * are absent.
 */
export const postPayout = (p: InsightPost): number => {
  const hasStrings = p.author_payout_value !== undefined || p.curator_payout_value !== undefined
    || p.pending_payout_value !== undefined;
  if (!hasStrings) return parseAsset(p.payout);
  return parseAsset(p.author_payout_value) + parseAsset(p.curator_payout_value)
    + parseAsset(p.pending_payout_value);
};

/** Hive timestamps are UTC with no zone suffix ("2026-12-08T14:21:57"). */
export const parseHiveTime = (s: unknown): number => {
  if (typeof s !== 'string' || !s) return NaN;
  return Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s : `${s}Z`);
};

/** Linear-interpolated percentile (p in 0..1) of an ASCENDING-sorted array. */
export const percentile = (sorted: number[], p: number): number => {
  if (!sorted.length) return NaN;
  if (sorted.length === 1) return sorted[0];
  const idx = Math.min(1, Math.max(0, p)) * (sorted.length - 1);
  const lo = Math.floor(idx), hi = Math.ceil(idx);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
};

export const median = (values: number[]): number =>
  percentile([...values].sort((a, b) => a - b), 0.5);

/**
 * The author's own root posts: written by them (not a reblog), top-level, and not posted
 * with payout declined (a declined post would read as a 0 and drag the range down for a
 * reason that has nothing to do with how it was received).
 */
export const ownRootPosts = (posts: InsightPost[], author: string): InsightPost[] => {
  const a = author.toLowerCase();
  return posts.filter(p =>
    (p.author || '').toLowerCase() === a
    && (p.depth ?? 0) === 0
    && !(Array.isArray(p.reblogged_by) && p.reblogged_by.length > 0)
    && !(p.max_accepted_payout !== undefined && parseAsset(p.max_accepted_payout) === 0));
};

/** A post that has not paid out and is younger than this is still collecting votes. */
export const SETTLE_HOURS = 24;

export interface PayoutRange {
  n: number;
  /** 'paid': only paid-out posts (enough of them); 'mixed': paid-out plus settled pending ones. */
  basis: 'paid' | 'mixed';
  /** Own posts left out because they are unpaid and under SETTLE_HOURS old. */
  fresh: number;
  tooSmall: boolean;
  p25: number;
  median: number;
  p75: number;
  /** The author's median in the chosen community/tag, when they have posts there. */
  community?: { name: string; n: number; median: number };
}

/**
 * The author's typical payout. A post made five minutes ago reads as ~$0 pending, so
 * unpaid posts under SETTLE_HOURS old are left out; and once at least MIN_SAMPLE posts
 * have paid out, only paid-out posts count, since a pending figure can still move.
 */
export const payoutRange = (posts: InsightPost[], author: string, community?: string, now = Date.now()): PayoutRange => {
  const own = ownRootPosts(posts, author);
  const cut = now - SETTLE_HOURS * 3600000;
  const settled = own.filter(p => p.is_paidout || !(parseHiveTime(p.created) > cut));
  const paid = settled.filter(p => p.is_paidout);
  const basis = paid.length >= MIN_SAMPLE ? 'paid' : 'mixed';
  const sample = basis === 'paid' ? paid : settled;
  const vals = sample.map(postPayout).sort((a, b) => a - b);
  const out: PayoutRange = {
    n: vals.length,
    basis,
    fresh: own.length - settled.length,
    tooSmall: vals.length < MIN_SAMPLE,
    p25: percentile(vals, 0.25),
    median: percentile(vals, 0.5),
    p75: percentile(vals, 0.75),
  };
  if (community) {
    const c = community.toLowerCase();
    const inC = sample.filter(p => (p.community || p.category || '').toLowerCase() === c);
    if (inC.length) out.community = { name: community, n: inC.length, median: median(inC.map(postPayout)) };
  }
  return out;
};

export interface VoteLike { time?: string; rshares?: number | string; voter?: string }

/**
 * When votes land, by UTC hour. Each vote is weighted by its POSITIVE rshares (the stake
 * behind it), so a whale's vote counts for what it moves and a dust vote for almost
 * nothing. Downvotes carry no weight. If no vote in the set has rshares (all zero or
 * missing), falls back to counting votes, so the shape is still shown.
 */
export const hourBuckets = (votes: VoteLike[]): { buckets: number[]; weighted: boolean; votes: number } => {
  const timed = votes
    .map(v => ({ t: parseHiveTime(v.time), r: Number(v.rshares) || 0 }))
    .filter(v => Number.isFinite(v.t));
  const weighted = timed.some(v => v.r > 0);
  const buckets = new Array(24).fill(0);
  for (const v of timed) buckets[new Date(v.t).getUTCHours()] += weighted ? Math.max(0, v.r) : 1;
  return { buckets, weighted, votes: timed.length };
};

export interface BestWindow { start: number; width: number; share: number }

/**
 * The `width`-hour window (wrapping past midnight) holding the most weight. `share` is its
 * fraction of the day's total. Null when there is nothing to rank. Ties go to the earliest
 * start hour, so the answer is stable.
 */
export const bestWindow = (buckets: number[], width = 3): BestWindow | null => {
  const total = buckets.reduce((s, x) => s + x, 0);
  if (!(total > 0) || buckets.length !== 24) return null;
  const w = Math.max(1, Math.min(24, Math.round(width)));
  let best = -1, bestStart = 0;
  for (let s = 0; s < 24; s++) {
    let sum = 0;
    for (let k = 0; k < w; k++) sum += buckets[(s + k) % 24];
    if (sum > best) { best = sum; bestStart = s; }
  }
  return { start: bestStart, width: w, share: best / total };
};

const hhmm = (min: number) => {
  const m = ((Math.round(min) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};

/** "14:00–17:00" for start 14, width 3; offsetMinutes shifts it into a local zone (UTC+5:30 → "19:30–22:30"). */
export const formatWindow = (start: number, width: number, offsetMinutes = 0): string => {
  const s = start * 60 + offsetMinutes;
  return `${hhmm(s)}–${hhmm(s + width * 60)}`;
};

/**
 * "UTC+3", "UTC-4:30", "UTC". Takes minutes EAST of UTC, i.e. -Date#getTimezoneOffset().
 */
export const utcOffsetLabel = (offsetMinutes: number): string => {
  if (!offsetMinutes) return 'UTC';
  const sign = offsetMinutes > 0 ? '+' : '-';
  const abs = Math.abs(offsetMinutes), h = Math.floor(abs / 60), m = abs % 60;
  return `UTC${sign}${h}${m ? `:${String(m).padStart(2, '0')}` : ''}`;
};

/** True when two windows on the 24-hour clock share at least one hour. */
export const windowsOverlap = (a: BestWindow, b: BestWindow): boolean => {
  for (let k = 0; k < a.width; k++) if (((a.start + k - b.start + 24) % 24) < b.width) return true;
  return false;
};

export interface VoteSummary {
  /** Vote value (positive rshares) per UTC hour; equals `counts` when nothing carries rshares. */
  value: number[];
  /** Number of votes per UTC hour. */
  counts: number[];
  weighted: boolean;
  votes: number;
  valueWindow: BestWindow | null;
  countWindow: BestWindow | null;
  /**
   * One voter holding more than half of the value inside the value window. `share` is
   * their share of ALL vote value in the sample, which is what the panel quotes.
   */
  dominant: { voter: string; share: number; windowShare: number } | null;
}

/**
 * Both measures of when votes land, plus the curator who may be behind the value curve.
 * Measured on #actifit: one voter gave 75% of all vote value, all inside 15:00-18:00 UTC,
 * so the value curve said 82% landed then while by count the busiest hours were 01:00-03:00.
 * A single whale's schedule is not a community pattern, so the panel names them.
 */
export const summarizeVotes = (votes: VoteLike[], width = 3): VoteSummary => {
  const { buckets: value, weighted, votes: n } = hourBuckets(votes);
  // Count upvotes only, the same set the value strip measures: downvotes and removed votes
  // (rshares <= 0) would otherwise make a flagging run look like a busy hour.
  const upvotes = votes.filter(v => v.rshares === undefined || Number(v.rshares) > 0);
  const { buckets: counts } = hourBuckets(upvotes.map(v => ({ time: v.time })));
  const valueWindow = bestWindow(value, width);
  const countWindow = bestWindow(counts, width);
  let dominant: VoteSummary['dominant'] = null;
  if (weighted && valueWindow) {
    const inWin = (h: number) => ((h - valueWindow.start + 24) % 24) < valueWindow.width;
    const total = new Map<string, number>(), inside = new Map<string, number>();
    let all = 0, winTotal = 0;
    for (const v of votes) {
      const t = parseHiveTime(v.time), r = Math.max(0, Number(v.rshares) || 0);
      if (!Number.isFinite(t) || !r) continue;
      const who = (v.voter || '').toLowerCase();
      all += r;
      total.set(who, (total.get(who) || 0) + r);
      if (inWin(new Date(t).getUTCHours())) { winTotal += r; inside.set(who, (inside.get(who) || 0) + r); }
    }
    for (const [who, r] of inside) {
      if (who && winTotal > 0 && r / winTotal > 0.5) { dominant = { voter: who, share: total.get(who)! / all, windowShare: r / winTotal }; break; }
    }
  }
  return { value, counts, weighted, votes: n, valueWindow, countWindow, dominant };
};

/**
 * The headline text, plain (the caller escapes and styles it). One line when the value
 * and count windows overlap (or nothing is weighted); both windows when they differ, so a
 * whale's hours are never presented as the only answer.
 */
export const timingHeadline = (s: VoteSummary, offsetMinutes = 0): { lines: string[]; curator: string | null } => {
  const v = s.valueWindow, c = s.countWindow;
  const pct = (w: BestWindow) => `${Math.round(w.share * 100)}%`;
  const fw = (w: BestWindow, off = 0) => formatWindow(w.start, w.width, off);
  const localLabel = offsetMinutes ? utcOffsetLabel(offsetMinutes) : '';
  const lines: string[] = [];
  if (!v || !c) return { lines, curator: null };
  if (!s.weighted || windowsOverlap(v, c)) {
    lines.push(`Most ${s.weighted ? 'vote value' : 'votes'} (${pct(s.weighted ? v : c)}) landed ${fw(s.weighted ? v : c)} UTC`
      + (localLabel ? ` · your time ${fw(s.weighted ? v : c, offsetMinutes)} (${localLabel})` : ''));
  } else {
    lines.push(`Most vote value: ${fw(v)} UTC (${pct(v)}) · most votes: ${fw(c)} UTC (${pct(c)})`);
    if (localLabel) lines.push(`Your time (${localLabel}): value ${fw(v, offsetMinutes)} · votes ${fw(c, offsetMinutes)}`);
  }
  // "Mostly" only when they hold most of ALL value; otherwise quote the window measure that
  // triggered the line, so "mostly" never sits next to a minority share.
  const d = s.dominant;
  const curator = !d ? null
    : d.share > 0.5
      ? `Mostly one curator: @${d.voter} (${Math.round(d.share * 100)}% of all vote value here)`
      : `One curator, @${d.voter}, gave ${Math.round(d.windowShare * 100)}% of the value in that window (${Math.round(d.share * 100)}% overall)`;
  return { lines, curator };
};

export type TagHint = 'trending' | 'busy' | 'steady' | 'quiet';

export interface TagStats {
  tag: string;
  /** Root posts created in the window that were found. */
  count: number;
  /** True when more posts exist past what was fetched and all of it is in the window, so `count` is a floor. */
  capped: boolean;
  /** Days the counted posts actually span (<= windowDays). */
  spanDays: number;
  perDay: number;
  medianPayout: number;
  hint: TagHint;
}

/**
 * Activity and payout for one tag, from its most recent created posts. `more` says the
 * fetch stopped at its cap with posts still left: if every fetched post is inside the
 * window the true count is higher, so it is reported as a floor and the rate is measured
 * over the span the fetched posts actually cover. Pinned posts are ignored (a community
 * can pin an old post to the top of its feed).
 */
export const tagStats = (
  tag: string, posts: InsightPost[], now: number, opts: { windowDays?: number; more?: boolean; trending?: boolean } = {},
): TagStats => {
  const windowDays = opts.windowDays ?? 7;
  const since = now - windowDays * 86400000;
  const roots = posts.filter(p => (p.depth ?? 0) === 0 && !p.stats?.is_pinned);
  const inWin = roots.filter(p => { const t = parseHiveTime(p.created); return Number.isFinite(t) && t >= since && t <= now + 60000; });
  const capped = !!opts.more && roots.length > 0 && inWin.length === roots.length;
  const oldest = inWin.reduce((m, p) => Math.min(m, parseHiveTime(p.created)), now);
  const spanDays = capped ? Math.max((now - oldest) / 86400000, 1 / 24) : windowDays;
  const perDay = inWin.length / spanDays;
  const hint: TagHint = opts.trending ? 'trending' : perDay >= 10 ? 'busy' : perDay < 1 ? 'quiet' : 'steady';
  return {
    tag, count: inWin.length, capped, spanDays, perDay,
    medianPayout: inWin.length ? median(inWin.map(postPayout)) : NaN,
    hint,
  };
};

/**
 * The community the post is going to: an explicit `hive-NNNNN` tag (that is how every
 * frontend encodes a community in the tag list), else one in the page URL (Ecency's
 * `?com=`, PeakD's `/c/hive-NNNNN`), else the first tag.
 */
export const pickCommunity = (tags: string[], url = ''): { tag: string; isCommunity: boolean } | null => {
  const t = tags.find(x => /^hive-\d{3,}$/.test(x));
  if (t) return { tag: t, isCommunity: true };
  const m = url.match(/\bhive-\d{3,}\b/);
  if (m) return { tag: m[0], isCommunity: true };
  return tags[0] ? { tag: tags[0], isCommunity: false } : null;
};

/**
 * The author named by an EDIT url: Ecency `/@alice/<permlink>/edit`, PeakD `/e/@alice/...`.
 * Any other `/@user/` path is someone's post or profile, not proof of who is writing, so it
 * returns null and the caller falls back to the stored account.
 */
export const authorFromPath = (path: string): string | null => {
  const m = path.match(/^\/@([a-z0-9][a-z0-9.-]{1,15})\/[^/]+\/edit\/?$/i)
    || path.match(/^\/e\/@([a-z0-9][a-z0-9.-]{1,15})(?:\/|$)/i);
  return m ? m[1].toLowerCase() : null;
};

/** bridge answers an unknown tag or community with an assert "Tag x does not exist". */
export const isMissingTagError = (err: unknown): boolean => {
  try { return /does not exist|not valid/i.test(JSON.stringify(err)); } catch { return false; }
};

/**
 * Walk a newest-first feed (bridge.get_ranked_posts caps a page at 20) until a page comes
 * back short, a non-pinned post is older than `stopBefore`, or `maxPages` is reached.
 * `enough(posts, pagesRead)` can stop it early. Null only when the FIRST page fails; a
 * later failure keeps what was already read. `more` is true when it stopped on a full page
 * (page cap or `enough`) before reaching `stopBefore`, i.e. there may be more posts inside
 * the window than were read.
 */
export const fetchPaged = async (
  fetchPage: (start?: { author: string; permlink: string }) => Promise<InsightPost[] | null>,
  opts: { pageSize: number; maxPages: number; stopBefore?: number; enough?: (posts: InsightPost[], pages: number) => boolean },
): Promise<{ posts: InsightPost[]; more: boolean } | null> => {
  const posts: InsightPost[] = [];
  const seen = new Set<string>();
  let start: { author: string; permlink: string } | undefined;
  for (let page = 0; page < opts.maxPages; page++) {
    const got = await fetchPage(start).catch(() => null);
    if (!Array.isArray(got)) return page === 0 ? null : { posts, more: false };
    for (const p of got) {
      const k = `${p.author}/${p.permlink}`;
      if (!seen.has(k)) { seen.add(k); posts.push(p); }
    }
    const last = got[got.length - 1];
    if (got.length < opts.pageSize || !last?.author || !last?.permlink) return { posts, more: false };
    if (opts.stopBefore !== undefined
      && got.some(p => !p.stats?.is_pinned && parseHiveTime(p.created) < opts.stopBefore!)) return { posts, more: false };
    if (opts.enough?.(posts, page + 1)) return { posts, more: true };
    start = { author: last.author, permlink: last.permlink };
  }
  return { posts, more: true };
};

/**
 * Settled root posts (at least SETTLE_HOURS old), newest first, pinned posts skipped. A post
 * under a day old is still collecting its votes, and timing those skews the curve toward
 * whatever hour it is now (measured on LeoFinance: the 20 newest posts were all under 12
 * hours old and put 30% of the vote value at 01:00 UTC).
 */
export const settledPosts = (posts: InsightPost[], now: number): InsightPost[] => {
  const cut = now - SETTLE_HOURS * 3600000;
  return posts
    .filter(p => (p.depth ?? 0) === 0 && !p.stats?.is_pinned && p.author && p.permlink && parseHiveTime(p.created) <= cut)
    .sort((a, b) => parseHiveTime(b.created) - parseHiveTime(a.created));
};

/** Hours between the newest and oldest publish time of `posts` (any order). */
export const publishSpanHours = (posts: InsightPost[]): number => {
  if (posts.length < 2) return 0;
  const ts = posts.map(p => parseHiveTime(p.created));
  return (Math.max(...ts) - Math.min(...ts)) / 3600000;
};

/** The distinct UTC hours (0-23) `posts` were published in, ascending. */
export const publishHours = (posts: InsightPost[]): number[] =>
  [...new Set(posts.map(p => new Date(parseHiveTime(p.created)).getUTCHours()))].sort((a, b) => a - b);

/**
 * Which settled posts to time votes on, spread across the UTC hour they were PUBLISHED:
 * one per publish hour, newest first within each hour, round after round until `n`.
 * Within a round the hours are taken newest post first, not 00 to 23: walking a fixed
 * clock order with n < 24 always dropped 20:00-23:00.
 * Votes cluster soon after posting, so the newest `n` alone mirror when that batch went
 * up: in #actifit (about 100 posts a day) the 12 newest settled posts were all published
 * within 90 minutes, and the "best window" moved every time the panel was opened.
 * May return fewer than `n`, or none; the caller decides whether that is enough to show.
 */
export const pickTimingSample = (posts: InsightPost[], now: number, n = 20): InsightPost[] => {
  const byHour: InsightPost[][] = Array.from({ length: 24 }, () => []);
  for (const p of settledPosts(posts, now)) byHour[new Date(parseHiveTime(p.created)).getUTCHours()].push(p);
  const out: InsightPost[] = [];
  const newest = (a: InsightPost, b: InsightPost) => parseHiveTime(b.created) - parseHiveTime(a.created);
  for (let round = 0; out.length < n && byHour.some(b => b.length > round); round++) {
    const layer = byHour.filter(b => b.length > round).map(b => b[round]).sort(newest);
    out.push(...layer.slice(0, n - out.length));
  }
  return out.sort(newest);
};

/** Run `fn` over `items` with at most `limit` in flight; results keep input order. */
export const mapLimit = async <T, R>(items: T[], limit: number, fn: (x: T, i: number) => Promise<R>): Promise<R[]> => {
  const out = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) { const i = next++; out[i] = await fn(items[i], i); }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, worker));
  return out;
};

export type Loadable<T> = { state: 'loading' } | { state: 'ok'; value: T; at: number } | { state: 'error'; at: number };

/**
 * In-memory TTL cache of async loads. `get` returns the current state and starts a load
 * when there is none (or it has expired); `onSettle` fires when a load finishes so the
 * panel can re-render. A failure is cached too, for a shorter time, so a dead node is not
 * hammered on every keystroke-driven re-render.
 */
export const createLoadCache = <T>(opts: { ttlMs?: number; errorTtlMs?: number; now?: () => number } = {}) => {
  const ttl = opts.ttlMs ?? CACHE_TTL_MS, errTtl = opts.errorTtlMs ?? 60000;
  const now = opts.now ?? (() => Date.now());
  const map = new Map<string, Loadable<T>>();
  return {
    peek: (key: string): Loadable<T> | undefined => map.get(key),
    get(key: string, load: () => Promise<T | null>, onSettle?: () => void): Loadable<T> {
      const cur = map.get(key);
      if (cur && (cur.state === 'loading'
        || (cur.state === 'ok' && now() - cur.at < ttl)
        || (cur.state === 'error' && now() - cur.at < errTtl))) return cur;
      const pending: Loadable<T> = { state: 'loading' };
      map.set(key, pending);
      load().then(
        v => { map.set(key, v === null || v === undefined ? { state: 'error', at: now() } : { state: 'ok', value: v, at: now() }); },
        () => { map.set(key, { state: 'error', at: now() }); },
      ).finally(() => onSettle?.());
      return pending;
    },
  };
};
