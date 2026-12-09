/**
 * The focus keyword's lifecycle in the compose panel: when auto-detection may run, and how
 * an author's own keyword survives a reload. Lives here rather than inside compose.ts
 * because compose.ts is a content-script IIFE that touches `document` and `chrome` on load
 * and cannot be imported under Node, so nothing in it could be tested. compose.ts imports
 * these, and `utils/focusKeyword.test.ts` reads compose.ts to prove it still does.
 *
 * Every rule here comes from issue #19 (@itx.wardah, week 16): the panel showed her one
 * keyword and score while she wrote and a different one after a reload.
 */
import { toPermlink } from '../scripts/lib/seo-score.mjs';

export type KwSource = 'user' | 'auto' | 'none';

/**
 * Whether the editor holds enough of BOTH fields for auto-detection to be meaningful.
 *
 * `autoDetectKeyword` draws its candidates from the title and ranks them by how often each
 * occurs in the body. With `||` it ran as soon as either field had painted, so a body that
 * had not loaded yet ranked every candidate against empty text. On her post that gave
 * "sister" (both loaded), "spent days" (empty body) and "faiza sister" (truncated title):
 * three answers for one draft, decided by load timing.
 */
export const shouldAutoDetect = (title: string, content: string): boolean =>
  title.length > 3 && content.length > 80;

// Edit pages carry the post's permlink in the URL: PeakD /e/@author/permlink, Ecency
// /@author/permlink/edit. That is stable while the title is being changed.
const EDIT_PERMLINK = [/\/e\/@[\w.-]+\/([\w-]+)/, /\/@[\w.-]+\/([\w-]+)\/edit\b/];

/**
 * Which post a draft is. The new-post editors all sit at ONE fixed path (peakd /publish,
 * ecency /submit, hive.blog /submit.html, actifit /blog/new, banksia /compose), so the
 * path alone cannot tell this week's post from last week's. An edit URL's permlink wins;
 * otherwise the permlink the title will publish under. '' when there is no title yet.
 */
export const draftPermlink = (pathname: string, title: string): string => {
  for (const re of EDIT_PERMLINK) {
    const m = pathname.match(re);
    if (m) return m[1].toLowerCase();
  }
  return toPermlink(title);
};

export const kwStoreKey = (pathname: string): string => `hp-kw:${pathname}`;

/** A remembered keyword, tied to the post it was chosen for. */
export interface KwRecord { kw: string; permlink: string; }

/** The slice of `chrome.storage.local` this needs. Optional because it can be absent. */
export interface KeywordStorage {
  get(key: string, cb: (got: Record<string, unknown>) => void): void;
  set(items: Record<string, unknown>): void;
  remove(key: string): void;
}

/**
 * Remember the author's keyword for this post, or forget it when they clear the field.
 * Best effort: storage can throw in a private window or with site data blocked, and a
 * keyword that fails to persist must not break the panel that is still showing it.
 */
export const persistKeyword = (
  storage: KeywordStorage | undefined, pathname: string, kw: string, permlink: string,
): void => {
  try {
    if (kw.trim()) storage?.set({ [kwStoreKey(pathname)]: { kw, permlink } satisfies KwRecord });
    else storage?.remove(kwStoreKey(pathname));
  } catch { /* non-fatal */ }
};

/**
 * The record saved at this path, or null. Never rejects: a storage failure means "nothing
 * remembered". A bare string (the format before this record existed) carries no permlink,
 * so it cannot be matched to a post and is ignored rather than guessed at.
 */
export const loadKeyword = (
  storage: KeywordStorage | undefined, pathname: string,
): Promise<KwRecord | null> => new Promise(resolve => {
  if (!storage) { resolve(null); return; }
  try {
    storage.get(kwStoreKey(pathname), got => {
      const r = got?.[kwStoreKey(pathname)] as Partial<KwRecord> | string | undefined;
      if (typeof r === 'string') {
        try { storage.remove(kwStoreKey(pathname)); } catch { /* non-fatal */ }
        resolve(null);
        return;
      }
      resolve(r && typeof r.kw === 'string' && r.kw.trim() && typeof r.permlink === 'string' && r.permlink
        ? { kw: r.kw, permlink: r.permlink } : null);
    });
  } catch { resolve(null); }
});

/**
 * Settle the restore, then run `onSettled` at once. The panel's first analysis runs
 * synchronously while the restore is still in flight, so the panel MUST re-analyse as soon
 * as it lands — not after the trending-tag network chain, which has no timeout. A storage
 * callback that never fires (an extension reloaded under an open tab) must not hold
 * auto-detection off for ever, hence the timeout.
 */
export const settleRestore = (
  restore: Promise<unknown>, timeoutMs: number, onSettled: () => void,
): Promise<void> =>
  Promise.race([restore.catch(() => {}), new Promise(r => setTimeout(r, timeoutMs))])
    .then(() => onSettled());

export interface KwState {
  kw: string;
  source: KwSource;
  /** False until the restore has settled; no auto-detection before that. */
  restored: boolean;
  /** A remembered keyword waiting for its post's title to load. */
  pending: KwRecord | null;
}

/**
 * The keyword to score with on this analysis.
 *
 * - An author's own keyword always stands.
 * - Before the restore settles, nothing is auto-detected: detecting first and restoring
 *   second is the race that showed @itx.wardah "sister" where she had typed "the".
 * - A remembered keyword is adopted only once the draft is the same post it was chosen for.
 *   It waits while the title is still empty, and never attaches to a different post.
 * - Otherwise auto-detect, once both fields have loaded.
 */
export const resolveKeyword = (
  s: KwState, permlink: string, title: string, content: string,
  detect: (title: string, content: string) => string,
): KwState => {
  if (s.source === 'user' || !s.restored) return s;
  if (s.pending && permlink && s.pending.permlink === permlink)
    return { ...s, kw: s.pending.kw, source: 'user', pending: null };
  if (shouldAutoDetect(title, content)) {
    const d = detect(title, content);
    if (d) return { ...s, kw: d, source: 'auto' };
  }
  return s;
};

export interface KeywordSessionOptions {
  storage: () => KeywordStorage | undefined;
  path: () => string;
  detect: (title: string, content: string) => string;
  /** Re-analyse now. */
  rerun: () => void;
  timeoutMs?: number;
}

/**
 * The panel's keyword state for ONE mounted panel. `start()` must run every time a panel
 * mounts fresh. On PeakD, publishing navigates to the post page without a reload, which
 * unmounts the panel; "New post" then remounts it at /publish, still without a reload. If
 * the state from the previous post survived that, its 'user' keyword would switch
 * auto-detect off and be re-saved under the new post's permlink — last week's keyword on
 * this week's post again.
 */
export const createKeywordSession = (o: KeywordSessionOptions) => {
  const fresh = (): KwState => ({ kw: '', source: 'none', restored: false, pending: null });
  let state = fresh();
  let savedPermlink = '';
  // A restore still in flight from an earlier mount must not land on this one.
  let generation = 0;
  // The path this session started on. A different path is a different draft, even when
  // the panel never unmounted: PeakD /publish -> /e/@a/other is an SPA navigation between
  // two editors, and so is "New post" clicked before the 3 s poll noticed the post page.
  let startedPath: string | null = null;
  let started: Promise<void> = Promise.resolve();
  // Whether the editor has held a draft since the last reset. A blank editor AFTER content
  // is a new draft at the same path: PeakD "New post" clicked inside the 3 s poll window
  // shows no path change at all. A blank editor before any content is not (the author may
  // type the keyword first).
  let sawContent = false;

  return {
    /** A panel has just mounted: forget the last post, restore this path's record. */
    start(): Promise<void> {
      const gen = ++generation;
      startedPath = o.path();
      state = fresh();
      savedPermlink = '';
      sawContent = false;
      const restore = loadKeyword(o.storage(), o.path()).then(rec => {
        if (gen !== generation) return;
        state = { ...state, pending: rec };
        // Arrived after the timeout had already settled: adopt it now, not on the next
        // keystroke or RPC round trip.
        if (state.restored) o.rerun();
      });
      started = settleRestore(restore, o.timeoutMs ?? 1500, () => {
        if (gen !== generation) return;
        state = { ...state, restored: true };
        o.rerun();
      });
      return started;
    },

    /**
     * Restart if the URL path has moved to a different POST since start(). Same path (a
     * React rebuild) never restarts. Nor does a URL rewrite of the same draft, such as
     * /compose -> /compose/<draftId> after an autosave: the author's keyword is carried to
     * the new path's key instead of being thrown away. Resolves when the current
     * session's restore has settled.
     */
    followPath(title: string): Promise<void> {
      const path = o.path();
      if (startedPath === null || path === startedPath) return started;
      if (state.source === 'user' && savedPermlink && draftPermlink(path, title) === savedPermlink) {
        persistKeyword(o.storage(), path, state.kw, savedPermlink);
        startedPath = path;
        return started;
      }
      return this.start();
    },

    /** The author typed (or cleared) a keyword. */
    save(typed: string, title: string): void {
      void this.followPath(title);
      state = { ...state, kw: typed, source: typed.trim() ? 'user' : 'none', pending: null };
      savedPermlink = draftPermlink(o.path(), title);
      persistKeyword(o.storage(), o.path(), typed, savedPermlink);
    },

    /** The keyword to score this analysis with. */
    resolve(title: string, content: string): KwState {
      // Before anything is saved: the old draft's keyword must never be written under the
      // new path or the new permlink.
      void this.followPath(title);
      if (!title.trim() && !content.trim()) {
        // Memory only: the stored record stays, and is matched by permlink as ever.
        if (sawContent) { state = { ...state, kw: '', source: 'none', pending: null }; savedPermlink = ''; }
        sawContent = false;
      } else sawContent = true;
      const permlink = draftPermlink(o.path(), title);
      state = resolveKeyword(state, permlink, title, content, o.detect);
      // The record follows the title, so retitling a draft does not orphan its keyword.
      if (state.source === 'user' && permlink && permlink !== savedPermlink) {
        persistKeyword(o.storage(), o.path(), state.kw, permlink);
        savedPermlink = permlink;
      }
      return state;
    },
  };
};
