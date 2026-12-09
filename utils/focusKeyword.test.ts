import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { shouldAutoDetect, kwStoreKey, persistKeyword, loadKeyword, type KeywordStorage } from './focusKeyword';
import { autoDetectKeyword, KW_STOP, analyze } from '../scripts/lib/seo-score.mjs';

/**
 * Issue #19 (@itx.wardah, week 16): the panel showed "the" / SEO 100 while she wrote, and
 * "sister" / SEO 96 after a reload. Three defects, one block each below.
 *
 * compose.ts cannot be imported under Node (a content-script IIFE that touches `document`
 * and `chrome` on load), so each block tests the extracted logic AND reads compose.ts to
 * prove the panel actually calls it. A library the shipping code does not call proves
 * nothing; see AGENTS.md on `withRollover`.
 */
const composeSrc = readFileSync(resolve(__dirname, '../compose.ts'), 'utf8').split('\r\n').join('\n');

describe('#19 defect 1: the panel refuses stopwords with the JUDGE\'s list', () => {
  // The engine-side rejection is covered in keyword.test.ts. The gap was that the panel
  // checked against its own copy of KW_STOP, and nothing tied that copy to the judge's.
  // They happened to agree (163 words each), but one edit to either would let the panel
  // award 35/35 to a word the judge refuses, or the reverse.
  it('compose.ts imports KW_STOP from the judging engine instead of keeping a copy', () => {
    expect(composeSrc).toMatch(/import\s*\{\s*KW_STOP\s*\}\s*from\s*'\.\/scripts\/lib\/seo-score\.mjs'/);
    expect(composeSrc).not.toMatch(/const KW_STOP\s*=/);
  });

  it('so "the" is a stopword to the panel exactly because it is to the judge', () => {
    expect(KW_STOP.has('the')).toBe(true);
    const body = '## Morning with my sister\n\nMy sister made breakfast and the day went well.';
    const a = analyze(body, 'The Best Day With My Sister', ['hivepulse'], 'A day with my sister.', 'the');
    expect(a.seoMax).toBe(65); // the 35-point keyword gate stays shut
  });
});

describe('#19 defect 2: the focus keyword survives a reload', () => {
  // A Map-backed stand-in for chrome.storage.local. It outlives the "page", which is the
  // point: a reload throws away the closure, not the storage.
  const fakeStorage = (): KeywordStorage & { data: Map<string, string> } => {
    const data = new Map<string, string>();
    return {
      data,
      get: (key, cb) => cb(data.has(key) ? { [key]: data.get(key)! } : {}),
      set: items => { for (const [k, v] of Object.entries(items)) data.set(k, v); },
      remove: key => { data.delete(key); },
    };
  };
  const PATH = '/submit';

  it('restores the typed keyword after a reload', async () => {
    const storage = fakeStorage();
    persistKeyword(storage, PATH, 'the');          // she types it, page 1
    expect(await loadKeyword(storage, PATH)).toBe('the'); // page 2, fresh closure
  });

  it('keeps one keyword per draft URL', async () => {
    const storage = fakeStorage();
    persistKeyword(storage, '/submit/a', 'sister');
    persistKeyword(storage, '/submit/b', 'hiking');
    expect(await loadKeyword(storage, '/submit/a')).toBe('sister');
    expect(await loadKeyword(storage, '/submit/b')).toBe('hiking');
    expect(kwStoreKey('/submit/a')).not.toBe(kwStoreKey('/submit/b'));
  });

  it('forgets the keyword when the author clears the field', async () => {
    const storage = fakeStorage();
    persistKeyword(storage, PATH, 'sister');
    persistKeyword(storage, PATH, '   ');
    expect(await loadKeyword(storage, PATH)).toBe('');
    expect(storage.data.size).toBe(0);
  });

  it('treats a missing or throwing storage as "nothing remembered", never as a crash', async () => {
    const throwing: KeywordStorage = {
      get: () => { throw new Error('blocked'); },
      set: () => { throw new Error('blocked'); },
      remove: () => { throw new Error('blocked'); },
    };
    expect(() => persistKeyword(throwing, PATH, 'sister')).not.toThrow();
    expect(await loadKeyword(throwing, PATH)).toBe('');
    expect(() => persistKeyword(undefined, PATH, 'sister')).not.toThrow();
    expect(await loadKeyword(undefined, PATH)).toBe('');
  });

  it('compose.ts saves through persistKeyword and restores before the first analysis', () => {
    expect(composeSrc).toMatch(/persistKeyword\(kwStorage\(\), location\.pathname, kw\)/);
    expect(composeSrc).toMatch(/loadKeyword\(kwStorage\(\), location\.pathname\)/);
    // Restore must gate the first scheduled analysis, or auto-detect claims the slot first.
    expect(composeSrc).toMatch(/restoreKeyword\(\)\.finally\(\(\) => \{\s*loadHiveApi\(\)/);
  });
});

describe('#19 defect 3: auto-detect waits for BOTH title and body', () => {
  // Shaped like her post. The candidates come from the title; the body decides the winner.
  const title = 'Well Spent Days With My Sister';
  const body = [
    'My sister and I planned this for weeks.',
    '',
    '## Breakfast with my sister',
    '',
    'We started early. My sister made pancakes while I packed the bags for the trip.',
  ].join('\n');

  it('the body really does decide the winner, so firing early picks a different keyword', () => {
    expect(autoDetectKeyword(title, body)).toBe('sister');
    expect(autoDetectKeyword(title, '')).toBe('spent days'); // what `||` latched on to
  });

  it('does not fire on a full title with an empty or half-painted body', () => {
    expect(shouldAutoDetect(title, '')).toBe(false);
    expect(shouldAutoDetect(title, body.slice(0, 40))).toBe(false);
  });

  it('does not fire on a full body with no title yet', () => {
    expect(shouldAutoDetect('', body)).toBe(false);
  });

  it('fires once both have loaded', () => {
    expect(body.length).toBeGreaterThan(80);
    expect(shouldAutoDetect(title, body)).toBe(true);
  });

  it('compose.ts gates auto-detection on shouldAutoDetect', () => {
    expect(composeSrc).toMatch(/kwSource !== 'user' && shouldAutoDetect\(title, content\)/);
    expect(composeSrc).not.toMatch(/title\.length > 3 \|\| content\.length > 80/);
  });
});
