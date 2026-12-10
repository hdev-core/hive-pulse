/**
 * Supporter dashboard ("Know your true fans"): pure logic, no network and no React.
 *
 * DATA SOURCE. One account-history filter, `effective_comment_vote` only (virtual op 72).
 * hived records it in BOTH the voter's and the author's history, so a single filtered read
 * of the active account returns votes it received (author === user) and votes it cast
 * (voter === user). Filtering on the plain `vote` op as well would double the page volume
 * for nothing: every vote that changed anything has a matching effective_comment_vote, and
 * only the virtual op carries rshares.
 *
 * VALUE. Each effective_comment_vote carries the vote's rshares. Since HF25 the author
 * reward curve is linear, so a vote's share of the payout is
 *
 *     rshares * reward_balance / recent_claims          (HIVE)
 *             * median feed price (HBD per HIVE)        (HBD)
 *
 * which is the same figure frontends show as "vote value". It is the gross value of the
 * vote to the post (author + curation share), estimated at TODAY's reward-pool rate, so a
 * vote cast 80 days ago is valued at current prices, not at what it actually paid. That is
 * deliberate: it costs two small RPC calls instead of one per post, and it ranks supporters
 * by the weight they put behind you rather than by the HIVE price swings in between.
 *
 * Rejected alternatives: `pending_payout` on the op is the post's running total after the
 * vote, not this vote's share, so it needs every earlier vote on the post to difference,
 * which a window boundary cuts off. `curation_reward` lands in the CURATOR's history, not
 * the author's, and `author_reward` is not broken down per voter at all.
 */

/** Hive operation id 72; the high 64 bits of the operation filter start at op 64. */
export const EFFECTIVE_COMMENT_VOTE_OP_ID = 72;
export const SUPPORTER_FILTER_LOW = 0;
export const SUPPORTER_FILTER_HIGH = 2 ** (EFFECTIVE_COMMENT_VOTE_OP_ID - 64); // 256

export const DAY_MS = 86_400_000;
export const PAGE_SIZE = 1000;
export const MAX_PAGES = 10;
export const PAYOUT_WINDOW_MS = 7 * DAY_MS;
export const SUPPORTER_CACHE_TTL_MS = 10 * 60_000;
/** A supporter counts as "regular" with at least this many votes before the quiet period. */
export const REGULAR_MIN_VOTES = 3;

export type WindowDays = 30 | 90;

export interface VoteEvent {
  seq: number;
  ts: number;           // ms since epoch, UTC
  voter: string;
  author: string;
  permlink: string;
  rshares: number;
}

export interface Supporter {
  account: string;
  votes: number;        // distinct posts/comments upvoted in the window
  value: number;        // estimated HBD (~USD)
  firstVoteMs: number;
  lastVoteMs: number;
  /** How many distinct posts/comments of theirs the user upvoted in the same window. */
  votedBack: number;
  /** Votes before the quiet period; only meaningful for gone-quiet rows. */
  earlierVotes: number;
}

export interface Downvoter {
  account: string;
  count: number;
}

export interface SupporterSummary {
  supporters: Supporter[];
  goneQuiet: Supporter[];
  downvoters: Downvoter[];
  totalVotes: number;
  totalValue: number;
  quietDays: number;
  /**
   * True when nobody at all voted on the user's content during the quiet period, i.e. the
   * user probably has not posted. Listing everyone as "gone quiet" then would be wrong.
   */
  quietSuppressed: boolean;
}

export interface WindowCoverage {
  windowDays: WindowDays;
  windowStartMs: number;
  /** Oldest moment actually covered. Later than windowStartMs only when the cap was hit. */
  coveredFromMs: number;
  pagesUsed: number;
  capped: boolean;
}

export interface SupporterReport extends SupporterSummary {
  coverage: WindowCoverage;
  hbdPerRshare: number;
  loadedAt: number;
}

/** Hive timestamps are UTC with no zone suffix. */
export const hiveTimeToMs = (t: string): number =>
  new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(t) ? t : t + 'Z').getTime();

const lc = (s: unknown): string => String(s ?? '').trim().toLowerCase();

/** Parse raw `[seq, entry]` history tuples, keeping only well-formed effective_comment_votes. */
export function parseVoteOps(raw: unknown): VoteEvent[] {
  if (!Array.isArray(raw)) return [];
  const out: VoteEvent[] = [];
  for (const item of raw) {
    try {
      const [seq, entry] = item as [number, any];
      const [type, d] = entry.op;
      if (type !== 'effective_comment_vote' || !d) continue;
      const ts = hiveTimeToMs(entry.timestamp);
      const rshares = Number(d.rshares);
      if (!Number.isFinite(ts) || !Number.isFinite(rshares) || !d.voter || !d.author) continue;
      out.push({ seq: Number(seq), ts, voter: lc(d.voter), author: lc(d.author), permlink: String(d.permlink ?? ''), rshares });
    } catch {
      // A malformed row must not take the whole dashboard down with it.
    }
  }
  return out;
}

/** HBD per rshare at the current reward-pool rate (see the header comment). */
export function rshareRate(
  fund: { reward_balance?: string; recent_claims?: string | number } | null | undefined,
  median: { base?: string; quote?: string } | null | undefined,
): number {
  const amt = (s: unknown) => parseFloat(String(s ?? '').split(' ')[0]) || 0;
  const balance = amt(fund?.reward_balance);
  const claims = Number(fund?.recent_claims) || 0;
  const base = amt(median?.base);
  const quote = amt(median?.quote);
  if (!balance || !claims || !base || !quote) return 0;
  return (balance / claims) * (base / quote);
}

/**
 * Collapse vote edits: a voter who changes their vote on the same post emits another
 * effective_comment_vote, and only the latest one stands.
 *
 * rshares 0 is ambiguous. Every vote below the dust threshold is recorded with effective
 * rshares 0 (a small account's votes are ALL like that: 477 of 477 for one measured
 * account), and an unvote is also a 0. So a 0 is read as an unvote only when an earlier
 * non-zero vote by the same voter on the same post is in the history read; otherwise it is
 * a real vote worth $0. A dust DOWNvote is indistinguishable from a dust upvote here and
 * counts as an upvote; an unvote whose original vote predates the history read counts as
 * a $0 vote. Both are rare enough not to justify reading the plain `vote` op as well,
 * which would double the history pages.
 */
export function latestVotes(events: VoteEvent[]): VoteEvent[] {
  const byKey = new Map<string, { latest: VoteEvent; hadNonZero: boolean }>();
  for (const e of [...events].sort((a, b) => a.seq - b.seq)) {
    const key = `${e.voter}|${e.author}|${e.permlink}`;
    const prev = byKey.get(key);
    byKey.set(key, { latest: e, hadNonZero: (prev?.hadNonZero ?? false) || e.rshares !== 0 });
  }
  return [...byKey.values()]
    .filter(({ latest, hadNonZero }) => !(latest.rshares === 0 && hadNonZero))
    .map(({ latest }) => latest);
}

export const quietDaysFor = (windowDays: number): number => (windowDays >= 90 ? 14 : 10);

export interface AggregateOptions {
  user: string;
  nowMs: number;
  windowDays: WindowDays;
  hbdPerRshare: number;
  /** Earliest moment the history read actually covers (cap). Defaults to the window start. */
  coveredFromMs?: number;
}

export function aggregateSupporters(events: VoteEvent[], opts: AggregateOptions): SupporterSummary {
  const user = lc(opts.user);
  const windowStart = opts.nowMs - opts.windowDays * DAY_MS;
  const from = Math.max(windowStart, opts.coveredFromMs ?? windowStart);
  const quietDays = quietDaysFor(opts.windowDays);
  const quietStart = opts.nowMs - quietDays * DAY_MS;

  const inWindow = latestVotes(events).filter(e => e.ts >= from && e.ts <= opts.nowMs);

  const map = new Map<string, Supporter>();
  const down = new Map<string, number>();
  const outgoing = new Map<string, number>();
  let anyRecentIncoming = false;

  for (const e of inWindow) {
    if (e.voter === e.author) continue;                  // self-votes are not support
    if (e.voter === user && e.rshares >= 0) {        // dust votes count as voting back
      outgoing.set(e.author, (outgoing.get(e.author) ?? 0) + 1);
      continue;
    }
    if (e.author !== user || e.voter === user) continue;
    if (e.rshares < 0) { down.set(e.voter, (down.get(e.voter) ?? 0) + 1); continue; }
    if (e.ts >= quietStart) anyRecentIncoming = true;
    const s = map.get(e.voter) ?? {
      account: e.voter, votes: 0, value: 0, firstVoteMs: e.ts, lastVoteMs: e.ts, votedBack: 0, earlierVotes: 0,
    };
    s.votes += 1;
    s.value += e.rshares * opts.hbdPerRshare;
    s.firstVoteMs = Math.min(s.firstVoteMs, e.ts);
    s.lastVoteMs = Math.max(s.lastVoteMs, e.ts);
    if (e.ts < quietStart) s.earlierVotes += 1;
    map.set(e.voter, s);
  }

  const supporters = [...map.values()]
    .map(s => ({ ...s, votedBack: outgoing.get(s.account) ?? 0 }))
    .sort((a, b) => b.votes - a.votes || b.value - a.value || a.account.localeCompare(b.account));

  // A quiet list only makes sense if the window reaches back past the quiet period.
  const windowSpansQuiet = from < quietStart;
  const quietSuppressed = !anyRecentIncoming && supporters.length > 0;
  const goneQuiet = windowSpansQuiet && !quietSuppressed
    ? supporters
        .filter(s => s.earlierVotes >= REGULAR_MIN_VOTES && s.lastVoteMs < quietStart)
        .sort((a, b) => b.earlierVotes - a.earlierVotes || b.value - a.value)
    : [];

  const downvoters = [...down.entries()]
    .map(([account, count]) => ({ account, count }))
    .sort((a, b) => b.count - a.count || a.account.localeCompare(b.account));

  return {
    supporters,
    goneQuiet,
    downvoters,
    totalVotes: supporters.reduce((n, s) => n + s.votes, 0),
    totalValue: supporters.reduce((n, s) => n + s.value, 0),
    quietDays,
    quietSuppressed,
  };
}

export type FetchHistoryPage = (start: number, limit: number) => Promise<unknown[]>;

/**
 * Page backwards through the filtered history until the window is covered, the account's
 * history begins, or `maxPages` is spent. Pages are `[seq, entry]` tuples, oldest first.
 */
export async function collectWindow(
  fetchPage: FetchHistoryPage,
  windowStartMs: number,
  maxPages = MAX_PAGES,
  pageSize = PAGE_SIZE,
): Promise<{ events: VoteEvent[]; pagesUsed: number; capped: boolean; coveredFromMs: number }> {
  const events: VoteEvent[] = [];
  let start = -1;
  let pagesUsed = 0;
  let oldestTs = Number.POSITIVE_INFINITY;

  while (pagesUsed < maxPages) {
    // condenser asserts start >= limit - 1 for any start other than -1 (same clamp as
    // fetchAccountHistoryFinance), so the last page is requested narrower, not refused.
    const limit = start >= 0 ? Math.min(pageSize, start + 1) : pageSize;
    const page = await fetchPage(start, limit);
    pagesUsed += 1;
    if (!Array.isArray(page) || page.length === 0) return { events, pagesUsed, capped: false, coveredFromMs: windowStartMs };

    events.push(...parseVoteOps(page));
    let oldestSeq = Number.POSITIVE_INFINITY;
    for (const item of page) {
      const [seq, entry] = (item as [number, any]) ?? [];
      if (Number.isFinite(Number(seq))) oldestSeq = Math.min(oldestSeq, Number(seq));
      const ts = entry?.timestamp ? hiveTimeToMs(entry.timestamp) : NaN;
      if (Number.isFinite(ts)) oldestTs = Math.min(oldestTs, ts);
    }
    if (oldestTs < windowStartMs) return { events, pagesUsed, capped: false, coveredFromMs: windowStartMs };
    // Sequence 0 means the account's whole history has been read. A short page is NOT
    // taken as the end: how a filtered read counts its limit differs between node
    // implementations, and one more request that comes back empty is cheap.
    if (!Number.isFinite(oldestSeq) || oldestSeq <= 0) {
      return { events, pagesUsed, capped: false, coveredFromMs: windowStartMs };
    }
    start = oldestSeq - 1;
  }
  return {
    events,
    pagesUsed,
    capped: true,
    coveredFromMs: Number.isFinite(oldestTs) ? Math.max(oldestTs, windowStartMs) : windowStartMs,
  };
}

export interface SupporterDeps {
  fetchPage: FetchHistoryPage;
  fetchRate: () => Promise<number>;
  now?: () => number;
  maxPages?: number;
}

export async function loadSupporterReport(
  user: string,
  windowDays: WindowDays,
  deps: SupporterDeps,
): Promise<SupporterReport> {
  const nowMs = (deps.now ?? Date.now)();
  const windowStartMs = nowMs - windowDays * DAY_MS;
  const [collected, hbdPerRshare] = await Promise.all([
    collectWindow(deps.fetchPage, windowStartMs, deps.maxPages ?? MAX_PAGES),
    // The value column is a nicety; a failed price read must not hide the supporters.
    deps.fetchRate().catch(() => 0),
  ]);
  const summary = aggregateSupporters(collected.events, {
    user, nowMs, windowDays, hbdPerRshare, coveredFromMs: collected.coveredFromMs,
  });
  return {
    ...summary,
    hbdPerRshare,
    loadedAt: nowMs,
    coverage: {
      windowDays,
      windowStartMs,
      coveredFromMs: collected.coveredFromMs,
      pagesUsed: collected.pagesUsed,
      capped: collected.capped,
    },
  };
}

/** Whole days the report actually covers; equals windowDays unless the cap cut it short. */
export const coveredDays = (c: WindowCoverage, nowMs: number): number =>
  Math.max(0, Math.floor((nowMs - c.coveredFromMs) / DAY_MS));

// ── cache ────────────────────────────────────────────────────────────────────

export class TtlCache<T> {
  private store = new Map<string, { expires: number; value: T }>();
  constructor(private ttlMs: number) {}
  get(key: string, nowMs = Date.now()): T | undefined {
    const hit = this.store.get(key);
    if (!hit) return undefined;
    if (nowMs >= hit.expires) { this.store.delete(key); return undefined; }
    return hit.value;
  }
  /** `ttlMs` overrides the cache's default for this one entry. */
  set(key: string, value: T, nowMs = Date.now(), ttlMs = this.ttlMs): void {
    this.store.set(key, { expires: nowMs + ttlMs, value });
  }
  delete(key: string): void { this.store.delete(key); }
  clear(): void { this.store.clear(); }
}

export const supporterCacheKey = (user: string, windowDays: WindowDays): string => `${lc(user)}|${windowDays}`;

// ── vote back ────────────────────────────────────────────────────────────────

export interface LatestPost {
  author: string;
  permlink: string;
  title?: string;
  created?: string;
  /** When the post pays out; votes are refused after this. */
  payout_at?: string;
  is_paidout?: boolean;
  /** e.g. "0.000 HBD" when the author declined payout; bridge exposes it on every post. */
  max_accepted_payout?: string;
  active_votes?: { voter: string; rshares?: number | string }[];
}

export type VoteBackCheck =
  | { ok: true; author: string; permlink: string; title?: string }
  | { ok: false; reason: VoteBackBlock };

export type VoteBackBlock = 'no-post' | 'paid-out' | 'declined' | 'already-voted';

/** Why a supporter's row has no vote to give. Tooltip and click-time message alike. */
export const VOTE_BACK_BLOCK_TEXT: Record<VoteBackBlock, string> = {
  'paid-out': 'No post of theirs is still open for votes',
  'declined': 'Payout declined on their open posts',
  'already-voted': 'You already voted their open posts',
  'no-post': 'No posts yet',
};

/**
 * A post this close to payout is treated as paid out: the Keychain prompt can sit open for
 * minutes, and a vote that lands after payout is lost. Only matters now that older posts
 * (up to 7 days) are vote-back targets.
 */
export const VOTE_BACK_PAYOUT_MARGIN_MS = 30 * 60_000;

/**
 * Decide whether one of the supporter's posts can take a vote from `user`.
 *
 * Payout uses the post's own `payout_at`, falling back to created + 7 days. There is no
 * 12-hour upvote lockout to allow for: measured on chain (Dec 2026), non-dust upvotes
 * landed 11.0 h, 11.2 h and 4.3 h before payout on @hdev's posts.
 *
 * A post whose author declined payout (max_accepted_payout 0) is refused too: a vote
 * there earns the supporter nothing, so it would be a lost vote.
 *
 * Any entry for the user in active_votes means already voted, including a dust vote
 * recorded at rshares 0. Bridge caps active_votes, so the caller confirms with
 * `hasVoted` (database_api.list_votes) before broadcasting.
 */
export function checkVoteBack(post: LatestPost | null | undefined, user: string, nowMs: number): VoteBackCheck {
  if (!post?.author || !post.permlink) return { ok: false, reason: 'no-post' };
  const payoutAt = post.payout_at ? hiveTimeToMs(post.payout_at)
    : post.created ? hiveTimeToMs(post.created) + PAYOUT_WINDOW_MS : NaN;
  if (post.is_paidout || !Number.isFinite(payoutAt) || nowMs >= payoutAt - VOTE_BACK_PAYOUT_MARGIN_MS) {
    return { ok: false, reason: 'paid-out' };
  }
  if (post.max_accepted_payout !== undefined && !(parseFloat(post.max_accepted_payout) > 0)) {
    return { ok: false, reason: 'declined' };
  }
  const me = lc(user);
  if ((post.active_votes ?? []).some(v => lc(v.voter) === me)) {
    return { ok: false, reason: 'already-voted' };
  }
  return { ok: true, author: post.author, permlink: post.permlink, title: post.title };
}

/** How many of the supporter's newest posts are read: more than anyone posts in 7 days. */
export const VOTE_BACK_LOOKBACK = 20;

/**
 * Every post of the supporter's that can still take a vote from `user` -- inside its 7-day
 * payout window, payout not declined, not already voted -- newest first. When there is
 * none, `reason` says why, naming the closest miss: an open post that was already voted
 * beats one with payout declined, which beats nothing recent at all.
 * The caller still confirms each candidate with `hasVoted`, since bridge caps active_votes.
 */
export function voteBackCandidates(
  posts: (LatestPost | null | undefined)[] | null | undefined, user: string, nowMs: number,
): { candidates: Extract<VoteBackCheck, { ok: true }>[]; reason: VoteBackBlock } {
  // Sorted here, not trusted from bridge: a pinned post can come first whatever its age.
  const at = (p: LatestPost) => hiveTimeToMs(p.created ?? '') || 0;
  const checks = (posts ?? []).filter((p): p is LatestPost => !!p)
    .sort((a, b) => at(b) - at(a))
    .map(p => checkVoteBack(p, user, nowMs));
  const candidates = checks.filter((c): c is Extract<VoteBackCheck, { ok: true }> => c.ok);
  const reasons = new Set(checks.map(c => ('reason' in c ? c.reason : null)));
  const reason: VoteBackBlock = checks.length === 0 ? 'no-post'
    : reasons.has('already-voted') ? 'already-voted'
    : reasons.has('declined') ? 'declined'
    : 'paid-out';
  return { candidates, reason };
}

/**
 * The first candidate (newest first) that `hasVoted` says the user has not voted, or null.
 * `hasVoted` reads consensus state, since bridge caps active_votes; an error from it
 * propagates, so nothing is broadcast on a failed check.
 */
export async function firstUnvoted<T extends { author: string; permlink: string }>(
  candidates: T[], hasVoted: (author: string, permlink: string) => Promise<boolean>,
): Promise<T | null> {
  for (const c of candidates) if (!(await hasVoted(c.author, c.permlink))) return c;
  return null;
}

export const VOTE_WEIGHT_PRESETS = [25, 50, 100] as const;

/** A posting-key `vote` op. `weightPct` is 1..100 and becomes Hive's basis points. */
export function buildVoteOp(voter: string, author: string, permlink: string, weightPct: number): [string, Record<string, unknown>] {
  const pct = Math.min(100, Math.max(1, Math.round(Number(weightPct) || 100)));
  return ['vote', { voter: lc(voter), author: lc(author), permlink, weight: pct * 100 }];
}

// ── share ────────────────────────────────────────────────────────────────────

export function buildShareText(supporters: Pick<Supporter, 'account'>[], windowDays: WindowDays, max = 5): string {
  const names = supporters.slice(0, max).map(s => `@${s.account}`);
  const period = windowDays === 30 ? 'this month' : 'these last 3 months';
  if (names.length === 0) return '';
  return `My top supporters on Hive ${period}: ${names.join(', ')}, via HivePulse`;
}

/**
 * Run `fn` over `items` with at most `limit` in flight. Failures are the caller's to catch
 * inside `fn`; one rejected item does not stop the others.
 */
export async function runPool<T>(items: T[], limit: number, fn: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const item = items[next++];
      try { await fn(item); } catch { /* per-item failure is handled by fn */ }
    }
  };
  await Promise.all(Array.from({ length: Math.min(Math.max(1, limit), items.length) }, worker));
}

// ── vote-back pre-check ──────────────────────────────────────────────────────

/** Result of the up-front check on a supporter's recent posts. */
export type Precheck = { state: 'open' } | { state: 'blocked'; reason: VoteBackBlock };

/**
 * A blocked row can open up soon (they publish, or an already-voted check was a stale
 * read), so it is re-checked after two minutes; an open row keeps the ten-minute TTL.
 */
export const PRECHECK_BLOCKED_TTL_MS = 2 * 60_000;
export const precheckTtl = (p: Precheck): number =>
  // Already-voted only reopens when they publish again, so it keeps the long TTL; otherwise
  // "Voted" would flip back to an enabled button after two minutes.
  p.state === 'blocked' && p.reason !== 'already-voted' ? PRECHECK_BLOCKED_TTL_MS : SUPPORTER_CACHE_TTL_MS;

export const precheckKey = (user: string, supporter: string): string => `${lc(user)}|${lc(supporter)}`;

/**
 * Which visible rows still need a pre-check. `pending` and `failed` belong to ONE mounted
 * panel: a check started by a panel that has since unmounted is not "pending" here, because
 * its completion cannot re-render this one, and treating it as pending left the row a
 * disabled spinner for good. Re-requesting it costs one cheap read.
 */
export function precheckTodo(
  visible: string[],
  user: string,
  cache: Pick<TtlCache<Precheck>, 'get'>,
  pending: ReadonlySet<string>,
  failed: ReadonlySet<string>,
): string[] {
  return visible.filter(a => {
    const k = precheckKey(user, a);
    return !cache.get(k) && !pending.has(k) && !failed.has(k);
  });
}

export type VoteButtonLabel = 'Voted' | 'No open post' | null;
/** Label for a pre-check-blocked row; null when the normal Vote back button applies. */
export const blockedLabel = (p: Precheck | undefined): VoteButtonLabel =>
  p?.state !== 'blocked' ? null : p.reason === 'already-voted' ? 'Voted' : 'No open post';
