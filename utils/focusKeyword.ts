/**
 * The focus keyword's lifecycle in the compose panel: when auto-detection may run, and how
 * an author's own keyword survives a reload. Lives here rather than inside compose.ts
 * because compose.ts is a content-script IIFE that touches `document` and `chrome` on load
 * and cannot be imported under Node, so nothing in it could be tested. compose.ts imports
 * these, and `utils/focusKeyword.test.ts` reads compose.ts to prove it still does.
 *
 * Both rules come from issue #19 (@itx.wardah, week 16): the panel showed her one keyword
 * and score while she wrote and a different one after a reload.
 */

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

/**
 * Keyed on the draft's own URL path, so two drafts in two tabs cannot overwrite each
 * other, and returning to a post restores the keyword chosen for THAT post.
 */
export const kwStoreKey = (pathname: string): string => `hp-kw:${pathname}`;

/** The slice of `chrome.storage.local` this needs. Optional because it can be absent. */
export interface KeywordStorage {
  get(key: string, cb: (got: Record<string, unknown>) => void): void;
  set(items: Record<string, string>): void;
  remove(key: string): void;
}

/**
 * Remember the author's keyword, or forget it when they clear the field. Best effort:
 * storage can throw in a private window or with site data blocked, and a keyword that fails
 * to persist must not break the panel that is still showing it.
 */
export const persistKeyword = (
  storage: KeywordStorage | undefined, pathname: string, kw: string,
): void => {
  try {
    if (kw.trim()) storage?.set({ [kwStoreKey(pathname)]: kw });
    else storage?.remove(kwStoreKey(pathname));
  } catch { /* non-fatal */ }
};

/**
 * The keyword saved for this draft, or '' if there is none. Never rejects: a storage
 * failure means "nothing remembered", and the panel falls back to auto-detection.
 */
export const loadKeyword = (
  storage: KeywordStorage | undefined, pathname: string,
): Promise<string> => new Promise(resolve => {
  if (!storage) { resolve(''); return; }
  try {
    storage.get(kwStoreKey(pathname), got => {
      const saved = got?.[kwStoreKey(pathname)];
      resolve(typeof saved === 'string' && saved.trim() ? saved : '');
    });
  } catch { resolve(''); }
});
