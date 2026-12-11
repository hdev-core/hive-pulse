// @vitest-environment happy-dom
import { describe, it, expect, beforeEach } from 'vitest';
import { scanChipTags, chipLabel, selectTags } from './tagScan';

/**
 * The markup below is copied from SlothBuzz's own bundle (chunk 3cnp39x25-_co.js), not
 * guessed. Its tag editor renders:
 *
 *   <div class="flex flex-wrap gap-2">
 *     <span class="inline-flex items-center gap-1 …">
 *       <span>#</span><span>{tag}</span>
 *       <button type="button" aria-label="{remove}">×</button>   ← omitted when disabled
 *     </span>…
 *   </div>
 *   <input placeholder="Add a tag…">        ← rendered only while tags.length < max
 *   <div class="flex flex-wrap items-center gap-1.5">   ← suggestions, same condition
 *     <span class="text-xs">Suggestions:</span><button>#foo</button>…
 *   </div>
 *   <p class="text-xs">{n}/{max} tags • First tag is the main category</p>
 *
 * The bug this covers: at the cap both the input AND the suggestions row unmount, so a
 * fallback anchored on the input reported a fully tagged post as 0 tags.
 */
const chip = (tag: string, withClose = true) =>
  `<span class="inline-flex items-center gap-1 px-2 py-1 rounded-md text-sm bg-bg-hover">
     <span>#</span><span>${tag}</span>
     ${withClose ? `<button type="button" aria-label="Remove ${tag}">\u00d7</button>` : ''}
   </span>`;

const slothbuzz = (tags: string[], { input = true, suggestions = [] as string[] } = {}) => `
  <div class="space-y-2">
    <div class="flex flex-wrap gap-2">${tags.map(t => chip(t)).join('')}</div>
    ${input ? '<input type="text" placeholder="Add a tag..." />' : ''}
    ${suggestions.length ? `<div class="flex flex-wrap items-center gap-1.5">
        <span class="text-xs text-text-muted">Suggestions:</span>
        ${suggestions.map(s => `<button type="button">#${s}</button>`).join('')}
      </div>` : ''}
    <p class="text-xs text-text-muted">${tags.length}/10 tags • First tag is the main category</p>
  </div>`;

const scan = (html: string) => {
  document.body.innerHTML = html;
  return scanChipTags(document, '#hivepulse-post-analyzer');
};

beforeEach(() => { document.body.innerHTML = ''; });

describe('SlothBuzz tag chips', () => {
  it('reads all 10 when the cap has removed the input and the suggestions', () => {
    const tags = ['tag1','tag2','tag3','tag4','tag5','tag6','tag7','tag8','tag9','tag10'];
    expect(scan(slothbuzz(tags, { input: false }))).toEqual(tags);
  });

  it('reads a partial set while the input is still present', () => {
    expect(scan(slothbuzz(['hive', 'seo']))).toEqual(['hive', 'seo']);
  });

  it('reads a single tag', () => {
    expect(scan(slothbuzz(['hive']))).toEqual(['hive']);
  });

  it('does not count suggestion buttons as selected tags', () => {
    // Same "#word" text as a chip; an offer, not a selection.
    expect(scan(slothbuzz(['hive'], { suggestions: ['photography', 'travel'] })))
      .toEqual(['hive']);
  });

  it('returns nothing when no tag has been entered', () => {
    expect(scan(slothbuzz([]))).toEqual([]);
  });

  it('does not concatenate the whole row into one tag', () => {
    // The row's own text is "#tag1×#tag2×" → "tag1tag2", which has no whitespace and
    // passes the tag grammar. Only the one-close-control rule rejects it.
    expect(scan(`<div><div class="flex flex-wrap gap-2">${chip('tag1')}${chip('tag2')}</div></div>`))
      .toEqual(['tag1', 'tag2']);
  });

  it('reads chips that render without a close control as no tags rather than as prose', () => {
    // The editor disables removal while publishing; nothing is better than something wrong.
    expect(scan(`<div class="flex flex-wrap gap-2">${chip('a1', false)}${chip('b2', false)}</div>`))
      .toEqual([]);
  });
});

describe('the false positives that sank three earlier attempts', () => {
  it('does not read hashtags out of a CodeMirror body', () => {
    // This is the regression that broke PeakD and hive.blog: #posh in a draft was scraped
    // as a tag and evicted the real ones.
    expect(scan(`
      <div class="cm-editor"><div class="cm-content" contenteditable="true">
        <div class="cm-line">#posh</div><div class="cm-line">#hive</div>
        <div class="cm-line">#travel</div>
      </div></div>`)).toEqual([]);
  });

  it('does not read hashtags out of a contenteditable body', () => {
    expect(scan(`<div contenteditable="true"><p>#posh</p><p>#hive</p></div>`)).toEqual([]);
  });

  it('does not read a rendered post body full of hashtag links', () => {
    expect(scan(`<div class="post-body">
      <a href="/trending/posh">#posh</a><a href="/trending/hive">#hive</a>
    </div>`)).toEqual([]);
  });

  it('does not read the editor toolbar as tags', () => {
    // Matching "contains a button" pulled these in as phantom tags.
    expect(scan(`<div class="toolbar">
      <button>H1</button><button>H2</button><button>H3</button>
    </div>`)).toEqual([]);
  });

  it('does not read a navigation row as tags', () => {
    expect(scan(`<nav><a href="/feed">Feed</a><a href="/about">About</a></nav>`)).toEqual([]);
  });

  it('ignores chips rendered inside our own panel', () => {
    expect(scan(`<div id="hivepulse-post-analyzer">
      <div class="flex">${chip('mine')}</div></div>`)).toEqual([]);
  });
});

describe('chipLabel — a chip without its own remove control', () => {
  // Copied verbatim from banksia.io/compose after typing the tag "photography" into its tag
  // field in a headless browser (Quasar QSelect with use-chips, Material Icons as a font).
  const banksiaChip = '<div class="q-chip row inline no-wrap items-center q-chip--dense q-chip--dark q-dark"><div class="q-chip__content col row no-wrap items-center q-anchor--skip"><span class="ellipsis">photography</span></div><i aria-hidden="false" class="q-icon notranslate material-icons q-chip__icon q-chip__icon--remove cursor-pointer" role="button" aria-label="Remove" tabindex="0"><span aria-hidden="true">cancel</span></i></div>';
  const el = (html: string) => {
    const d = document.createElement('div');
    d.innerHTML = html;
    return d.firstElementChild!;
  };

  it('drops the ligature text of a font-icon remove button', () => {
    // Before chipLabel this read "photographycancel".
    expect(el(banksiaChip).textContent).toBe('photographycancel');
    expect(chipLabel(el(banksiaChip))).toBe('photography');
  });

  it('leaves an SVG close control, which has no text, exactly as before', () => {
    // Illustrative markup, not copied from any site: the point is a close control that
    // contributes no text, which is how the long-standing scan was always handled.
    const svgClose = '<span class="tag">hive<button class="close"><svg viewBox="0 0 1 1"></svg></button></span>';
    expect(chipLabel(el(svgClose))).toBe('hive');
  });

  it('strips a typed × the same way the old scan did', () => {
    expect(chipLabel(el('<span class="chip">seo ×</span>'))).toBe('seo');
  });

  it('falls back to the whole chip when the label itself carries a control class', () => {
    // Removing descendants must never be able to erase the tag on some frontend.
    const odd = '<span class="pill"><span class="remove-able">travel</span></span>';
    expect(chipLabel(el(odd))).toBe('travel');
  });

  it('never touches the live chip', () => {
    const chip = el(banksiaChip);
    chipLabel(chip);
    expect(chip.querySelector('.q-chip__icon--remove')).not.toBeNull();
  });
});

/**
 * PeakD's publish page, 12 Dec 2026. Markup from PeakD's own bundles: flatpickr (chunk 7889)
 * builds its month dropdown with option.value = the month index, and the publish chunk's
 * reward split is a select with values 50 / 75 / 100 / -3 / -1. Actifit's community picker
 * (the reason selects are read at all, 7777eaf) has hive-NNNNN values.
 */
describe('selectTags', () => {
  const month = (selected: number) =>
    `<select class="flatpickr-monthDropdown-months">${
      Array.from({ length: 12 }, (_, i) => `<option class="flatpickr-monthDropdown-month" value="${i}"${i === selected ? ' selected' : ''}>m${i}</option>`).join('')
    }</select>`;

  it('ignores PeakD\'s date-picker month in December, the phantom "#11"', () => {
    document.body.innerHTML = `<div class="flatpickr-calendar" style="display:none">${month(11)}</div>`;
    expect(selectTags(document)).toEqual([]);
  });

  it('ignores the November month ("10") and PeakD\'s reward-split select ("50")', () => {
    document.body.innerHTML = month(10) +
      '<select name="select"><option value="50" selected>50%</option><option value="100">100%</option></select>';
    expect(selectTags(document)).toEqual([]);
  });

  // Actifit's editor (actifit-landingpage pages/_username/blog/new.vue): the community picker
  // next to the payout select, whose default "split" was a phantom tag on every Actifit draft.
  it('reads Actifit\'s community id and ignores its payout select ("split")', () => {
    const payment = '<select id="paymentApproach"><option value="split" selected>50/50</option><option value="hp">HP</option><option value="decline">Decline</option></select>';
    document.body.innerHTML = '<select id="targetCommunity"><option value="_blog_">My blog</option><option value="hive-193552" selected>Actifit</option></select>' + payment;
    expect(selectTags(document)).toEqual(['hive-193552']);
    document.body.innerHTML = '<select id="targetCommunity"><option value="_blog_" selected>My blog</option></select>' + payment;
    expect(selectTags(document)).toEqual([]);
  });

  it('ignores language codes and other word-like values', () => {
    document.body.innerHTML = '<select><option value="en" selected>English</option></select>' +
      '<select><option value="photography" selected>Photography</option></select>';
    expect(selectTags(document)).toEqual([]);
  });
});

describe('compose.ts reads selects only through selectTags', () => {
  it('getTags calls selectTags and has no select loop of its own', async () => {
    const { readFileSync } = await import('node:fs');
    const { resolve } = await import('node:path');
    const src = readFileSync(resolve(__dirname, '../compose.ts'), 'utf8').split('\r\n').join('\n');
    const start = src.indexOf('const getTags = ');
    const fn = src.slice(start, src.indexOf('\n};', start));
    expect(fn).toContain('selectTags(document).forEach(add);');
    expect(fn).not.toMatch(/querySelectorAll<HTMLSelectElement>/);
    expect(fn).not.toMatch(/sel\.value/);
  });
});
