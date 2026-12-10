import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Heart, RefreshCw, Loader, Copy, Check, ThumbsUp, ChevronDown, Moon, Info } from 'lucide-react';
import { AppSettings } from '../types';
import { fetchSupporterHistoryPage, fetchVoteValueRate, fetchRecentPosts, hasVoted } from '../utils/hiveHelpers';
import { broadcastKeychainOp, SCAM_SHIELD_BLOCKED } from '../utils/keychainHelpers';
import {
  Supporter, SupporterReport, WindowDays, TtlCache, SUPPORTER_CACHE_TTL_MS, VOTE_WEIGHT_PRESETS,
  loadSupporterReport, supporterCacheKey, coveredDays, voteBackCandidates, firstUnvoted, VOTE_BACK_LOOKBACK, PRECHECK_BLOCKED_TTL_MS, buildVoteOp, buildShareText,
  runPool, VOTE_BACK_BLOCK_TEXT, precheckKey, precheckTodo, precheckTtl, blockedLabel, type Precheck,
} from '../utils/supporters';

interface SupportersPanelProps {
  username: string;
  settings: AppSettings;
}

// Module scope so a report survives the panel unmounting (tab switches, popup re-renders)
// for the ten minutes it stays fresh. Keyed by user AND window.
const reportCache = new TtlCache<SupporterReport>(SUPPORTER_CACHE_TTL_MS);

type VoteState =
  | { state: 'working'; msg: string }
  | { state: 'done'; msg: string }
  | { state: 'skip'; msg: string }
  | { state: 'error'; msg: string };

const SHOWN_DEFAULT = 10;

/** `priced` false means the reward-rate read failed, so there is no value to show at all. */
const fmtValue = (v: number, priced: boolean): string =>
  !priced ? '—' : v <= 0 ? '$0' : v < 0.01 ? '<$0.01' : `$${v.toFixed(v < 10 ? 2 : 0)}`;

const daysAgo = (ms: number): string => {
  const d = Math.floor((Date.now() - ms) / 86_400_000);
  return d <= 0 ? 'today' : d === 1 ? 'yesterday' : `${d} days ago`;
};

const friendlyKeychainError = (msg?: string): string => {
  if (!msg) return 'Vote was not sent.';
  if (msg.startsWith(SCAM_SHIELD_BLOCKED)) return msg.replace(`${SCAM_SHIELD_BLOCKED}: `, 'Scam Shield: ');
  if (/keychain not found|KEYCHAIN_NOT_FOUND/i.test(msg)) return 'Hive Keychain not found. Is it installed and unlocked?';
  if (/cancel|reject|denied|declined/i.test(msg)) return 'Vote cancelled in Keychain.';
  return msg;
};

// Vote-backs in flight, keyed voter|supporter. Module scope, not a ref: the panel remounts on
// an account switch, and switching away and back mid-prompt must not allow a second broadcast.
const inFlight = new Set<string>();

// Up-front "is there anything to vote on" result per voter|supporter, so a row whose vote
// would be lost (paid out, payout declined, already voted, no post) is disabled before the
// tap. Advisory only: the click-time voteBackCandidates + hasVoted stays the authority.
// Keyed voter|supporter, so a result can never be shown for the wrong account after a
// switch; the post's state does not depend on the 30/90 window. Open rows keep 10 minutes,
// blocked rows 2 (precheckTtl). Only RESULTS are shared across mounts; what is pending is
// per mount (see precheckTodo).
const precheckCache = new TtlCache<Precheck>(SUPPORTER_CACHE_TTL_MS);
const PRECHECK_CONCURRENCY = 4;

export const SupportersPanel: React.FC<SupportersPanelProps> = ({ username, settings }) => {
  const [windowDays, setWindowDays] = useState<WindowDays>(30);
  const [report, setReport] = useState<SupporterReport | null>(() => reportCache.get(supporterCacheKey(username, 30)) ?? null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sortBy, setSortBy] = useState<'votes' | 'value'>('value');
  const [weight, setWeight] = useState<number>(100);
  const [showAll, setShowAll] = useState(false);
  const [copied, setCopied] = useState(false);
  const [votes, setVotes] = useState<Record<string, VoteState>>({});
  // Bumped whenever a pre-check settles; the results themselves live in precheckCache.
  const [, setPrecheckTick] = useState(0);
  // Pre-checks this mount started and has not seen finish. Per mount, not module scope:
  // App unmounts the Pulse view on a tab switch, and a module-level set left the new mount
  // waiting on checks whose completion could only re-render the old one -- spinners for good.
  const precheckPending = useRef(new Set<string>());
  // Pre-checks that failed (RPC error) this mount: the button stays enabled, no retry loop.
  const precheckFailed = useRef(new Set<string>());

  // Every async result checks it is still for the account and window on screen before it
  // writes state: an account switch or a 30/90 flip mid-load must not paint stale rows.
  const userRef = useRef(username);
  userRef.current = username;
  const windowRef = useRef(windowDays);
  windowRef.current = windowDays;

  // Settings are read through a ref: App writes a fresh settings object (and a fresh
  // customHiveRpcNodes array) on every settings save, including the background chat-token
  // refresh, and depending on it reset the rows and refetched up to ten pages each time.
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const load = useCallback(async (days: WindowDays, force = false) => {
    const key = supporterCacheKey(username, days);
    if (force) reportCache.delete(key);
    const cached = reportCache.get(key);
    if (cached) { setReport(cached); setError(null); setLoading(false); return; }
    setLoading(true);
    setError(null);
    setReport(null);
    try {
      const r = await loadSupporterReport(username, days, {
        fetchPage: (start, limit) => fetchSupporterHistoryPage(username, start, limit, settingsRef.current),
        fetchRate: () => fetchVoteValueRate(settingsRef.current),
      });
      // A report whose price read failed shows no values; do not pin that for ten minutes.
      if (r.hbdPerRshare > 0) reportCache.set(key, r);
      if (userRef.current !== username || windowRef.current !== days) return;
      setReport(r);
    } catch (e: any) {
      if (userRef.current !== username || windowRef.current !== days) return;
      setError(e?.message || 'Unknown error');
    } finally {
      if (userRef.current === username && windowRef.current === days) setLoading(false);
    }
  }, [username]);

  useEffect(() => {
    setVotes({});
    setShowAll(false);
    load(windowDays);
  }, [load, windowDays]);

  // Refresh re-reads everything: the report and every row's pre-check.
  const refresh = () => {
    precheckCache.clear();
    precheckFailed.current.clear();
    load(windowDays, true);
  };

  const recordPrecheck = (forUser: string, who: string, p: Precheck) => {
    precheckCache.set(precheckKey(forUser, who), p, Date.now(), precheckTtl(p));
    if (userRef.current === forUser) setPrecheckTick(t => t + 1);
  };

  const handleVoteBack = async (s: Supporter) => {
    // `who` is the supporter's account: it is what fetchRecentPosts reads and what the row
    // state is keyed by. The in-flight key adds the voter so it survives an account switch.
    const who = s.account;
    const flightKey = `${username}|${who}`;
    if (inFlight.has(flightKey)) return;
    inFlight.add(flightKey);
    const forUser = username;
    const setRow = (v: VoteState) => {
      if (userRef.current !== forUser) return;
      setVotes(prev => ({ ...prev, [who]: v }));
    };
    setRow({ state: 'working', msg: 'Finding a post you have not voted…' });
    try {
      const nodes = settingsRef.current;
      const posts = await fetchRecentPosts(who, forUser, nodes, VOTE_BACK_LOOKBACK);
      const { candidates, reason } = voteBackCandidates(posts, forUser, Date.now());
      // bridge caps active_votes, so confirm each candidate against consensus state, newest
      // first, and take the first one the user has not voted.
      const check = await firstUnvoted(candidates, (a, p) => hasVoted(a, p, forUser, nodes));
      if (!check) {
        const why = candidates.length ? 'already-voted' : reason;
        setRow({ state: 'skip', msg: `${VOTE_BACK_BLOCK_TEXT[why]}.` });
        recordPrecheck(forUser, who, { state: 'blocked', reason: why });
        return;
      }
      setRow({ state: 'working', msg: 'Confirm in Keychain…' });
      // The popup usually closes when Keychain takes focus, so drop the cached reports now:
      // a reopen must re-read history rather than show the old reciprocity count.
      for (const d of [30, 90] as WindowDays[]) reportCache.delete(supporterCacheKey(forUser, d));
      const op = buildVoteOp(forUser, check.author, check.permlink, weight);
      const r = await broadcastKeychainOp(forUser, [op], 'Posting');
      if (!r.success) { setRow({ state: 'error', msg: friendlyKeychainError(r.error) }); return; }
      setRow({ state: 'done', msg: `Voted ${weight}% on “${(check.title || check.permlink).slice(0, 40)}”` });
      // They may have other open posts, so "Voted" is held only briefly: long enough that a
      // lagging bridge read cannot offer the post just voted again, then it is re-checked.
      precheckCache.set(precheckKey(forUser, who), { state: 'blocked', reason: 'already-voted' }, Date.now(), PRECHECK_BLOCKED_TTL_MS);
      if (userRef.current !== forUser) return;
      const bump = (x: Supporter) => x.account === who ? { ...x, votedBack: x.votedBack + 1 } : x;
      setReport(prev => prev && { ...prev, supporters: prev.supporters.map(bump), goneQuiet: prev.goneQuiet.map(bump) });
    } catch (e: any) {
      setRow({ state: 'error', msg: friendlyKeychainError(e?.message) });
    } finally {
      inFlight.delete(flightKey);
    }
  };

  const handleCopy = async () => {
    if (!report) return;
    const text = buildShareText(sorted, windowDays);
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      // Clipboard refused (no user gesture / permission); the button simply stays "Copy".
    }
  };

  const sorted = report
    ? (sortBy === 'votes' ? report.supporters
        : [...report.supporters].sort((a, b) => b.value - a.value || b.votes - a.votes))
    : [];
  const shown = showAll ? sorted.slice(0, 50) : sorted.slice(0, SHOWN_DEFAULT);
  const partialDays = report?.coverage.capped ? coveredDays(report.coverage, report.loadedAt) : null;
  const priced = (report?.hbdPerRshare ?? 0) > 0;

  // Rows with a Vote back button on screen: the shown supporters plus the gone-quiet card.
  const visibleAccounts = report
    ? [...new Set([...shown, ...report.goneQuiet.slice(0, 10)].map(s => s.account))]
    : [];
  const visibleKey = visibleAccounts.join(',');

  // Lazily pre-check each visible row's recent posts: one bridge.get_account_posts per row,
  // at most PRECHECK_CONCURRENCY at a time, cached per voter|supporter for ten minutes.
  useEffect(() => {
    const forUser = username;
    const pending = precheckPending.current;
    const todo = precheckTodo(visibleAccounts, forUser, precheckCache, pending, precheckFailed.current);
    if (todo.length === 0) return;
    for (const a of todo) pending.add(precheckKey(forUser, a));
    setPrecheckTick(t => t + 1);
    runPool(todo, PRECHECK_CONCURRENCY, async who => {
      const k = precheckKey(forUser, who);
      try {
        const posts = await fetchRecentPosts(who, forUser, settingsRef.current, VOTE_BACK_LOOKBACK);
        const { candidates, reason } = voteBackCandidates(posts, forUser, Date.now());
        const p: Precheck = candidates.length ? { state: 'open' } : { state: 'blocked', reason };
        precheckCache.set(k, p, Date.now(), precheckTtl(p));
      } catch {
        precheckFailed.current.add(k);
      } finally {
        pending.delete(k);
        if (userRef.current === forUser) setPrecheckTick(t => t + 1);
      }
    });
    // visibleKey stands in for visibleAccounts, which is a fresh array every render.
  }, [username, visibleKey]);

  const renderRow = (s: Supporter, quiet = false) => {
    const v = votes[s.account];
    return (
      <div key={(quiet ? 'q-' : '') + s.account} className="px-3 py-2 border-b border-slate-100 last:border-b-0">
        <div className="flex items-center gap-2">
          <img
            src={`https://images.hive.blog/u/${s.account}/avatar/small`}
            alt=""
            className="w-7 h-7 rounded-full bg-slate-100 shrink-0"
            onError={e => { (e.target as HTMLImageElement).style.visibility = 'hidden'; }}
          />
          <div className="flex-1 min-w-0">
            <div className="flex items-baseline gap-1.5">
              <span className="text-xs font-semibold text-slate-800 truncate">@{s.account}</span>
              {!quiet && <span className="text-[10px] text-slate-400 shrink-0">{fmtValue(s.value, priced)}</span>}
            </div>
            <div className="text-[10px] text-slate-500 truncate">
              {quiet
                ? `${s.earlierVotes} votes earlier · last ${daysAgo(s.lastVoteMs)}`
                : `${s.votes} vote${s.votes === 1 ? '' : 's'} · `}
              {!quiet && (s.votedBack > 0
                ? <span className="text-emerald-600">You voted them {s.votedBack} time{s.votedBack === 1 ? '' : 's'}</span>
                : <span className="text-slate-400">You haven't voted them yet</span>)}
            </div>
          </div>
          {(() => {
            const k = precheckKey(username, s.account);
            const checking = precheckPending.current.has(k);
            const pre = precheckCache.get(k);
            const label = blockedLabel(pre);
            // A finished or in-progress vote on this row outranks the pre-check.
            if (pre?.state === 'blocked' && label && v?.state !== 'working' && v?.state !== 'done') {
              return (
                <button
                  disabled
                  title={VOTE_BACK_BLOCK_TEXT[pre.reason]}
                  className={`shrink-0 flex items-center gap-1 px-2 py-1 text-[10px] font-semibold rounded-md border cursor-default ${
                    label === 'Voted' ? 'border-emerald-200 bg-emerald-50 text-emerald-600' : 'border-slate-200 bg-slate-50 text-slate-400'
                  }`}
                >
                  {label === 'Voted' && <Check size={11} />}
                  {label}
                </button>
              );
            }
            return (
              <button
                onClick={() => handleVoteBack(s)}
                disabled={checking || v?.state === 'working' || v?.state === 'done'}
                title={checking ? 'Checking their recent posts…' : `Upvote @${s.account}'s newest post from the last 7 days that you have not voted, at ${weight}%`}
                className={`shrink-0 flex items-center gap-1 px-2 py-1 text-[10px] font-semibold rounded-md border transition-colors disabled:cursor-default ${
                  v?.state === 'done'
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-600'
                    : 'border-slate-200 text-slate-600 hover:text-blue-600 hover:border-blue-200 hover:bg-blue-50 disabled:opacity-60 disabled:hover:text-slate-600 disabled:hover:border-slate-200 disabled:hover:bg-transparent'
                }`}
              >
                {v?.state === 'working' || (checking && !v) ? <Loader size={11} className="animate-spin" />
                  : v?.state === 'done' ? <Check size={11} /> : <ThumbsUp size={11} />}
                {v?.state === 'done' ? 'Voted' : `Vote back ${weight}%`}
              </button>
            );
          })()}
        </div>
        {v && (
          <div className={`mt-1 pl-9 text-[10px] ${
            v.state === 'error' ? 'text-red-500' : v.state === 'done' ? 'text-emerald-600 truncate' : 'text-slate-500'
          }`}>{v.msg}</div>
        )}
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col bg-white rounded-xl border border-slate-200 shadow-sm overflow-clip">
        {/* Header */}
        <div className="flex items-center justify-between px-3 pt-3 pb-2 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <div className="bg-rose-500 rounded-lg p-1.5">
              <Heart size={13} className="text-white" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-800">Top supporters</h3>
              <p className="text-[10px] text-slate-400">Who upvoted your posts and comments</p>
            </div>
          </div>
          <div className="flex items-center gap-1">
            <div className="flex rounded-lg border border-slate-200 overflow-hidden text-[10px] font-semibold">
              {([30, 90] as WindowDays[]).map(d => (
                <button
                  key={d}
                  onClick={() => setWindowDays(d)}
                  disabled={loading}
                  className={`px-2 py-1 ${windowDays === d ? 'bg-slate-800 text-white' : 'text-slate-500 hover:bg-slate-50'}`}
                >
                  {d}d
                </button>
              ))}
            </div>
            <button
              onClick={refresh}
              disabled={loading}
              className="p-1.5 text-slate-400 hover:text-slate-600 rounded-lg hover:bg-slate-100 transition-colors disabled:opacity-40"
              title="Refresh"
            >
              <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
            </button>
          </div>
        </div>

        {/* Controls */}
        {report && report.supporters.length > 0 && (
          <div className="flex items-center justify-between gap-2 px-3 py-1.5 bg-slate-50/60 border-b border-slate-100 text-[10px] text-slate-500">
            <div className="flex items-center gap-1">
              <span>Sort</span>
              {(['votes', 'value'] as const).map(k => (
                <button
                  key={k}
                  onClick={() => setSortBy(k)}
                  className={`px-1.5 py-0.5 rounded font-semibold ${sortBy === k ? 'bg-white border border-slate-200 text-blue-600' : 'hover:text-slate-700'}`}
                >
                  {k === 'votes' ? 'Votes' : 'Value'}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-1" title="Weight used by Vote back">
              <span>Vote back at</span>
              {VOTE_WEIGHT_PRESETS.map(p => (
                <button
                  key={p}
                  onClick={() => setWeight(p)}
                  className={`px-1.5 py-0.5 rounded font-semibold ${weight === p ? 'bg-white border border-slate-200 text-blue-600' : 'hover:text-slate-700'}`}
                >
                  {p}%
                </button>
              ))}
            </div>
          </div>
        )}

        {partialDays !== null && (
          <div className="flex items-start gap-1.5 px-3 py-1.5 text-[10px] text-amber-700 bg-amber-50 border-b border-amber-100">
            <Info size={11} className="mt-px shrink-0" />
            <span>Showing the last {partialDays} days; history cap reached.</span>
          </div>
        )}

        {/* Body */}
        {loading && !report ? (
          <div className="flex flex-col items-center justify-center gap-2 py-10 text-slate-400">
            <Loader size={20} className="animate-spin opacity-40" />
            <span className="text-xs">Reading your vote history…</span>
          </div>
        ) : error && !report ? (
          <div className="flex flex-col items-center justify-center gap-2 py-10 px-6 text-center">
            <span className="text-xs text-red-400">Couldn't load your supporters</span>
            <span className="text-[10px] text-slate-400 break-all">{error}</span>
            <button
              onClick={refresh}
              className="mt-1 px-3 py-1.5 text-xs font-medium text-slate-500 hover:text-blue-600 hover:bg-slate-50 rounded-lg border border-slate-200 transition-all"
            >
              Try again
            </button>
          </div>
        ) : report && report.supporters.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 py-10 text-slate-400">
            <Heart size={24} className="opacity-20" />
            <span className="text-xs">No votes in this window yet</span>
          </div>
        ) : report ? (
          <>
            <div className="px-3 py-1.5 text-[10px] text-slate-400 border-b border-slate-100">
              {report.supporters.length} supporter{report.supporters.length === 1 ? '' : 's'} · {report.totalVotes} votes · ≈{fmtValue(report.totalValue, priced)} est. value
            </div>
            <div className="flex flex-col">{shown.map(s => renderRow(s))}</div>
            {sorted.length > SHOWN_DEFAULT && (
              <button
                onClick={() => setShowAll(v => !v)}
                className="flex items-center justify-center gap-1 py-2 text-[11px] font-medium text-slate-500 hover:text-blue-600 border-t border-slate-100"
              >
                <ChevronDown size={12} className={showAll ? 'rotate-180' : ''} />
                {showAll ? 'Show fewer' : `Show more (${Math.min(sorted.length, 50) - SHOWN_DEFAULT})`}
              </button>
            )}
            <div className="flex items-center justify-between gap-2 px-3 py-2 border-t border-slate-100 bg-slate-50/50">
              <span className="text-[10px] text-slate-400 leading-tight">
                {report.hbdPerRshare > 0
                  ? "Estimated vote value (author + curators) at today's reward rate."
                  : 'Vote values are unavailable right now.'}
                {report.downvoters.length > 0 && ` ${report.downvoters.reduce((n, d) => n + d.count, 0)} downvote(s) not counted.`}
              </span>
              <button
                onClick={handleCopy}
                className="shrink-0 flex items-center gap-1 px-2 py-1 text-[10px] font-semibold rounded-md border border-slate-200 text-slate-600 hover:text-blue-600 hover:border-blue-200 hover:bg-white"
              >
                {copied ? <Check size={11} className="text-emerald-500" /> : <Copy size={11} />}
                {copied ? 'Copied!' : 'Copy my top supporters'}
              </button>
            </div>
          </>
        ) : null}
      </div>

      {/* Gone quiet: a gentle reconnect list, nothing more. */}
      {report && report.supporters.length > 0 && (report.goneQuiet.length > 0 || report.quietSuppressed) && (
        <div className="flex flex-col bg-white rounded-xl border border-slate-200 shadow-sm overflow-clip">
          <div className="flex items-center gap-2 px-3 pt-3 pb-2 border-b border-slate-100">
            <div className="bg-indigo-400 rounded-lg p-1.5">
              <Moon size={13} className="text-white" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-800">Haven't seen them lately</h3>
              <p className="text-[10px] text-slate-400">Regulars with no votes in the last {report.quietDays} days. Maybe say hi.</p>
            </div>
          </div>
          {report.quietSuppressed ? (
            <div className="px-3 py-4 text-[11px] text-slate-500 text-center">
              Nobody has voted your posts in the last {report.quietDays} days, so there's nothing to compare yet. Post something new and check back.
            </div>
          ) : (
            report.goneQuiet.slice(0, 10).map(s => renderRow(s, true))
          )}
        </div>
      )}
    </div>
  );
};
