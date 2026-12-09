import { describe, it, expect, vi, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  shouldAutoDetect, kwStoreKey, persistKeyword, loadKeyword, draftPermlink, settleRestore,
  resolveKeyword, type KeywordStorage, type KwState,
} from './focusKeyword';
import { autoDetectKeyword, KW_STOP, analyze, toPermlink } from '../scripts/lib/seo-score.mjs';

/**
 * Issue #19 (@itx.wardah, week 16): the panel showed "the" / SEO 100 while she wrote, and
 * "sister" / SEO 96 after a reload.
 *
 * compose.ts cannot be imported under Node (a content-script IIFE that touches `document`
 * and `chrome` on load), so each block tests the extracted logic AND reads compose.ts to
 * prove the panel actually calls it. A library the shipping code does not call proves
 * nothing; see AGENTS.md on `withRollover`.
 */
const composeSrc = readFileSync(resolve(__dirname, '../compose.ts'), 'utf8').split('\r\n').join('\n');

// A Map-backed stand-in for chrome.storage.local. It outlives the "page", which is the
// point: a reload throws away the closure, not the storage.
const fakeStorage = (): KeywordStorage & { data: Map<string, unknown> } => {
  const data = new Map<string, unknown>();
  return {
    data,
    get: (key, cb) => cb(data.has(key) ? { [key]: data.get(key) } : {}),
    set: items => { for (const [k, v] of Object.entries(items)) data.set(k, v); },
    remove: key => { data.delete(key); },
  };
};

// Shaped like her post. The candidates come from the title; the body decides the winner.
const TITLE = 'Well Spent Days With My Sister';
const BODY = [
  'My sister and I planned this for weeks.',
  '',
  '## Breakfast with my sister',
  '',
  'We started early. My sister made pancakes while I packed the bags for the trip.',
].join('\n');

const fresh = (): KwState => ({ kw: '', source: 'none', restored: false, pending: null });
const run = (s: KwState, path: string, title: string, body = BODY) =>
  resolveKeyword(s, draftPermlink(path, title), title, body, autoDetectKeyword);

describe('#19 defect 1: the panel refuses stopwords with the JUDGE\'s list', () => {
  // The engine-side rejection is covered in keyword.test.ts. The gap was that the panel
  // checked against its own copy of KW_STOP, and nothing tied that copy to the judge's.
  it('compose.ts imports KW_STOP from the judging engine instead of keeping a copy', () => {
    expect(composeSrc).toMatch(/import\s*\{\s*KW_STOP\s*\}\s*from\s*'\.\/scripts\/lib\/seo-score\.mjs'/);
    expect(composeSrc).not.toMatch(/const KW_STOP\s*=/);
  });

  it('the panel\'s keyword gate still excludes stopwords', () => {
    // The line that shuts the 35-point gate in the PANEL. keyword.test.ts proves it for
    // the engine; nothing caught this one being removed from compose.ts.
    expect(composeSrc).toMatch(/const hasKw = keyword\.trim\(\)\.length > 0 && !kwIsStopword;/);
  });

  it('so "the" is a stopword to the panel exactly because it is to the judge', () => {
    expect(KW_STOP.has('the')).toBe(true);
    const a = analyze(BODY, 'The Best Day With My Sister', ['hivepulse'], 'A day with my sister.', 'the');
    expect(a.seoMax).toBe(65); // the 35-point keyword gate stays shut
  });
});

describe('#19 defect 2: the keyword survives a reload, on the same post only', () => {
  // Every new-post editor sits at ONE fixed path, so a path-only key handed last week's
  // keyword to this week's post as if the author had typed it, switching auto-detect off.
  const NEW_POST_PATHS = ['/publish', '/submit', '/submit.html', '/blog/new', '/compose'];

  it('restores the typed keyword after a reload of the same post', async () => {
    const storage = fakeStorage();
    persistKeyword(storage, '/submit', 'the', toPermlink(TITLE));
    const rec = await loadKeyword(storage, '/submit');
    const s = run({ ...fresh(), restored: true, pending: rec }, '/submit', TITLE);
    expect(s).toMatchObject({ kw: 'the', source: 'user' });
  });

  for (const path of NEW_POST_PATHS) {
    it(`does not carry last week's keyword to a new post at ${path}`, async () => {
      const storage = fakeStorage();
      persistKeyword(storage, path, 'hike', toPermlink('Week 19 Mountain Hike'));
      const rec = await loadKeyword(storage, path);
      const s = run({ ...fresh(), restored: true, pending: rec }, path, TITLE);
      expect(s.source).toBe('auto');
      expect(s.kw).toBe('sister');
    });
  }

  it('waits for the title to load, then restores if it is the same post', async () => {
    const storage = fakeStorage();
    persistKeyword(storage, '/publish', 'the', toPermlink(TITLE));
    let s: KwState = { ...fresh(), restored: true, pending: await loadKeyword(storage, '/publish') };
    s = run(s, '/publish', '', BODY);        // title not painted yet
    expect(s.source).toBe('none');
    expect(s.pending).not.toBeNull();
    s = run(s, '/publish', TITLE);           // now it has
    expect(s).toMatchObject({ kw: 'the', source: 'user', pending: null });
  });

  it('uses the edit URL\'s permlink, so retitling an existing post keeps its keyword', () => {
    expect(draftPermlink('/e/@alice/my-post', 'A Brand New Title')).toBe('my-post');
    expect(draftPermlink('/@alice/my-post/edit', 'A Brand New Title')).toBe('my-post');
    expect(draftPermlink('/submit', 'A Brand New Title')).toBe('a-brand-new-title');
  });

  it('ignores the old bare-string format, which cannot be matched to a post', async () => {
    const storage = fakeStorage();
    storage.data.set(kwStoreKey('/submit'), 'hike');
    expect(await loadKeyword(storage, '/submit')).toBeNull();
  });

  it('forgets the keyword when the author clears the field', async () => {
    const storage = fakeStorage();
    persistKeyword(storage, '/submit', 'sister', 'p');
    persistKeyword(storage, '/submit', '   ', 'p');
    expect(await loadKeyword(storage, '/submit')).toBeNull();
    expect(storage.data.size).toBe(0);
  });

  it('treats a missing or throwing storage as "nothing remembered", never as a crash', async () => {
    const throwing: KeywordStorage = {
      get: () => { throw new Error('blocked'); },
      set: () => { throw new Error('blocked'); },
      remove: () => { throw new Error('blocked'); },
    };
    expect(() => persistKeyword(throwing, '/submit', 'sister', 'p')).not.toThrow();
    expect(await loadKeyword(throwing, '/submit')).toBeNull();
    expect(() => persistKeyword(undefined, '/submit', 'sister', 'p')).not.toThrow();
    expect(await loadKeyword(undefined, '/submit')).toBeNull();
  });

  it('compose.ts saves and restores through these helpers, keyed by permlink', () => {
    expect(composeSrc).toMatch(/persistKeyword\(kwStorage\(\), location\.pathname, typed, savedPermlink\)/);
    expect(composeSrc).toMatch(/loadKeyword\(kwStorage\(\), location\.pathname\)/);
    expect(composeSrc).toMatch(/draftPermlink\(location\.pathname, title\)/);
  });
});

describe('#19 defect 2b: the restore does not race the first analysis', () => {
  afterEach(() => { vi.useRealTimers(); });

  it('auto-detects nothing before the restore settles', () => {
    // Detect-then-restore is the race: injectPanel analyses synchronously while the
    // restore is in flight, latched "sister", and the restored "the" never got rendered.
    expect(run(fresh(), '/submit', TITLE)).toMatchObject({ kw: '', source: 'none' });
  });

  it('replays the page load: the author\'s keyword is the only one ever rendered', async () => {
    const storage = fakeStorage();
    persistKeyword(storage, '/submit', 'the', toPermlink(TITLE));
    let s = fresh();
    const rendered: string[] = [];
    const analyse = () => { s = run(s, '/submit', TITLE); rendered.push(s.kw); };
    // compose.ts order: start the restore, analyse synchronously, re-analyse on settle.
    const restore = loadKeyword(storage, '/submit').then(rec => { s = { ...s, pending: rec }; });
    const settled = settleRestore(restore, 1500, () => { s = { ...s, restored: true }; analyse(); });
    analyse();
    await settled;
    expect(rendered).toEqual(['', 'the']);
    expect(rendered).not.toContain('sister');
  });

  it('settles on a storage callback that never fires, so auto-detect is not blocked for ever', async () => {
    vi.useFakeTimers();
    const onSettled = vi.fn();
    const p = settleRestore(new Promise(() => {}), 1500, onSettled);
    await vi.advanceTimersByTimeAsync(1499);
    expect(onSettled).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await p;
    expect(onSettled).toHaveBeenCalledOnce();
  });

  it('compose.ts re-analyses as soon as the restore settles, not after the network chain', () => {
    const at = composeSrc.indexOf('settleRestore(restoreKeyword()');
    expect(at, 'compose.ts must restore through settleRestore').toBeGreaterThan(-1);
    const net = composeSrc.indexOf('loadHiveApi()', at);
    const cb = composeSrc.slice(at, net);
    expect(cb).toMatch(/restored: true/);
    expect(cb).toMatch(/if \(active\) safeRun\(\);/);
    expect(composeSrc).toMatch(/kwState = resolveKeyword\(kwState, permlink, title, content, autoDetectKeyword\)/);
  });
});

describe('#19 defect 3: auto-detect waits for BOTH title and body', () => {
  it('the body really does decide the winner, so firing early picks a different keyword', () => {
    expect(autoDetectKeyword(TITLE, BODY)).toBe('sister');
    expect(autoDetectKeyword(TITLE, '')).toBe('spent days'); // what `||` latched on to
  });

  it('does not fire on a full title with an empty or half-painted body', () => {
    expect(shouldAutoDetect(TITLE, '')).toBe(false);
    expect(shouldAutoDetect(TITLE, BODY.slice(0, 40))).toBe(false);
    expect(run({ ...fresh(), restored: true }, '/submit', TITLE, '').source).toBe('none');
  });

  it('does not fire on a full body with no title yet', () => {
    expect(shouldAutoDetect('', BODY)).toBe(false);
  });

  it('fires once both have loaded', () => {
    expect(BODY.length).toBeGreaterThan(80);
    expect(shouldAutoDetect(TITLE, BODY)).toBe(true);
  });

  it('compose.ts no longer carries the `||` guard', () => {
    expect(composeSrc).not.toMatch(/title\.length > 3 \|\| content\.length > 80/);
  });
});
