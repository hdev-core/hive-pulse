import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { metaDescNote, isPeakdHost } from './metaDescHint';
import { analyze as judgeAnalyze } from '../scripts/lib/seo-score.mjs';

const composeSrc = readFileSync(resolve(__dirname, '../compose.ts'), 'utf8').split('\r\n').join('\n');
const text = (n: number) => 'x'.repeat(n);

describe('metaDescNote', () => {
  it('says nothing for a clean description off PeakD', () => {
    expect(metaDescNote(text(119), false)).toBe('');
    expect(metaDescNote(text(140), false)).toBe('');
  });

  it('says nothing for an empty or all-space field', () => {
    expect(metaDescNote('', true)).toBe('');
    expect(metaDescNote('   ', true)).toBe('');
  });

  // The Discord report: PeakD counted 120, the panel 119, because of a trailing space.
  it('explains a trailing space and quotes the count the editor shows', () => {
    const note = metaDescNote(text(119) + ' ', false);
    expect(note).toContain("spaces or line breaks at the start or end don't count");
    expect(note).toContain('your editor may show 120');
  });

  it('explains leading spaces and newlines too', () => {
    expect(metaDescNote('  ' + text(130), false)).toContain('may show 132');
    expect(metaDescNote(text(130) + '\n', false)).toContain('may show 131');
  });

  it('on PeakD below 120, says PeakD still publishes past its red counter', () => {
    const note = metaDescNote(text(115), true);
    expect(note).toContain('PeakD turns red past 120 but still publishes');
    expect(note).toContain('120–160');
  });

  it('on PeakD at 121-160, says the red is only a guide', () => {
    expect(metaDescNote(text(121), true)).toContain("PeakD's red past 120 is only a guide");
    expect(metaDescNote(text(160), true)).toContain('only a guide');
  });

  it('on PeakD at exactly 120 with no spaces, says nothing: PeakD and the panel agree', () => {
    expect(metaDescNote(text(120), true)).toBe('');
  });

  it('on PeakD, 119 characters plus a space gets both notes', () => {
    const note = metaDescNote(text(119) + ' ', true);
    expect(note).toContain('may show 120');
    expect(note).toContain('still publishes');
  });

  it('on PeakD, no PeakD note for a too-short or over-160 description', () => {
    expect(metaDescNote(text(30), true)).toBe('');
    expect(metaDescNote(text(170), true)).toBe('');
    // Too short, padded past PeakD's 120 with line breaks: only the edge-space note, since the
    // base hint already says "too short" and "only a guide" would contradict it.
    expect(metaDescNote(text(30) + '\n'.repeat(100), true))
      .toBe("spaces or line breaks at the start or end don't count (your editor may show 130)");
  });

  // PeakD's counter (raw length) is already red, but the trimmed text is short of 120.
  it('on PeakD, raw past 120 but trimmed under 120: says the red is a guide AND where full marks start', () => {
    expect(metaDescNote(text(118) + '   ', true)).toBe(
      "spaces or line breaks at the start or end don't count (your editor may show 121)" +
      " · PeakD's red past 120 is only a guide, it still publishes, and 120–160 scores full marks");
  });
});

describe('isPeakdHost', () => {
  it('matches peakd.com and its subdomains only', () => {
    expect(isPeakdHost('peakd.com')).toBe(true);
    expect(isPeakdHost('www.peakd.com')).toBe(true);
    expect(isPeakdHost('beta.peakd.com')).toBe(true);
    expect(isPeakdHost('ecency.com')).toBe(false);
    expect(isPeakdHost('notpeakd.com')).toBe(false);
    expect(isPeakdHost('peakd.com.evil.io')).toBe(false);
  });
});

// The panel side of this is guarded by the compose.ts wiring tests below (analyze() trims first).
describe('the judge ignores edge spaces', () => {
  it('the judge scores a description the same with or without edge spaces', () => {
    const body = '## Heading\n\n' + 'Plain words in a sentence here. '.repeat(40);
    const clean = judgeAnalyze(body, 'A Title For Testing Meta Descriptions', ['hive'], text(119), 'title');
    const spaced = judgeAnalyze(body, 'A Title For Testing Meta Descriptions', ['hive'], text(119) + ' ', 'title');
    expect(spaced.seoScore).toBe(clean.seoScore);
  });
});

describe('compose.ts wiring', () => {
  it('imports the note from this module', () => {
    expect(composeSrc).toContain("import { metaDescNote, isPeakdHost } from './utils/metaDescHint';");
  });

  it('analyze() trims the description before scoring and passes the raw value only to the note', () => {
    expect(composeSrc).toContain('const metaDesc = metaDescRaw.trim();');
    expect(composeSrc).toContain('const metaLen = metaDesc.trim().length;');
    expect(composeSrc).toContain('metaDescNote(metaDescRaw, ON_PEAKD)');
    // The raw value must not reach anything else in analyze().
    const start = composeSrc.indexOf('const analyze = (');
    const end = composeSrc.indexOf('\n};', start);
    const uses = composeSrc.slice(start, end).match(/metaDescRaw/g) ?? [];
    expect(uses.length).toBe(3); // the parameter, the trim, the note
  });

  it('getMetaDescription returns the raw field value so the hint can see edge spaces', () => {
    const start = composeSrc.indexOf('const getMetaDescription = ');
    const fn = composeSrc.slice(start, composeSrc.indexOf('\n};', start));
    expect(fn).not.toMatch(/return [\w.]+\.value\.trim\(\)/);
    // Both return sites: the selector loop and the Ecency step-2 fallback.
    expect(fn).toContain('return el.value;');
    expect(fn).toContain('return ta.value;');
  });
});
