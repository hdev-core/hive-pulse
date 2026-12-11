/**
 * Extra words for the Post Analyzer's preview-description hint. This is text only: the score
 * counts the trimmed length, exactly as the contest judge does, and nothing here changes it.
 *
 * Why it exists (Discord report, 11 Dec 2026):
 * - An editor's own counter includes spaces at the start or end. The panel ignores them, like
 *   the judge, so PeakD showed 120 while the panel showed 119, with no explanation.
 * - PeakD shows "x/120" and turns it red past 120, although it publishes any length. The score
 *   gives full marks only at 120-160, so a writer who obeyed PeakD's red had a one-character
 *   window.
 */
export const metaDescNote = (raw: string, onPeakd: boolean): string => {
  const len = raw.trim().length;
  if (!len) return '';
  const notes: string[] = [];
  if (raw.length !== len) {
    notes.push(`spaces or line breaks at the start or end don't count (your editor may show ${raw.length})`);
  }
  // Only for a description long enough to be in the scoring range where PeakD's counter
  // matters: under 50 the base hint already says "too short", over 160 it says "may truncate".
  if (onPeakd && len >= 50 && len <= 160) {
    const fullMarks = len < 120 ? ', and 120–160 scores full marks' : '';
    if (raw.length > 120) {
      // PeakD's counter (raw length) is already red.
      notes.push(`PeakD's red past 120 is only a guide, it still publishes${fullMarks}`);
    } else if (len < 120) {
      notes.push(`PeakD turns red past 120 but still publishes${fullMarks}`);
    }
  }
  return notes.join(' · ');
};

/** peakd.com, with or without a subdomain. */
export const isPeakdHost = (hostname: string): boolean => /(^|\.)peakd\.com$/i.test(hostname);
