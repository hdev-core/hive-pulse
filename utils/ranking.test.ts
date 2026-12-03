import { describe, it, expect } from 'vitest';
import { byRank, easeGap, EASE_TARGET, tierFor, allocatePrizes, MIN_ENTRANTS, withRollover, ROLLOVER_CAP, isPartialRound, partialPayout, PARTIAL_MIN, PARTIAL_FROM_WEEK } from '../scripts/lib/rank.mjs';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

/**
 * The comparator that decides who gets paid. It had no test until week 14, when it was
 * found ranking a strictly lower score above a higher one — worth 50 HIVE that round.
 */

type Row = {
  author: string; permlink: string; qualifies: boolean;
  combinedExact: number; geoScore: number; easeGap: number; created: number;
};

const row = (author: string, o: Partial<Row> = {}): Row => ({
  author, permlink: author + '-post', qualifies: true,
  combinedExact: 100, geoScore: 100, easeGap: 0, created: 0, ...o,
});

const order = (rows: Row[]) => [...rows].sort(byRank).map(r => r.author);

describe('ranking — the published rule', () => {
  it('ranks by the exact mean, never the rounded one', () => {
    // (99+100)/2 = 99.5 and (100+100)/2 = 100. Rounding both to 100 makes them tie, and
    // the reading-ease rule then hands the place to the 99.5. This is week 14 exactly.
    const better = row('nursejoe',   { combinedExact: 100,  easeGap: 5 });
    const worse  = row('nabbas0786', { combinedExact: 99.5, easeGap: 1 });
    expect(order([worse, better])).toEqual(['nursejoe', 'nabbas0786']);
  });

  it('a half-point difference is not a tie, whichever way it leans', () => {
    expect(order([row('a', { combinedExact: 98.5 }), row('b', { combinedExact: 99 })]))
      .toEqual(['b', 'a']);
  });

  // A `geoScore` term used to sit ahead of reading ease in the chain. It is not in the
  // published rule and it pre-empted the tiebreak that is.
  it('settles a tie on reading ease, not on GEO', () => {
    const easeWins = row('easeWins', { combinedExact: 95, geoScore: 90,  easeGap: easeGap(60) });
    const highGeo  = row('highGeo',  { combinedExact: 95, geoScore: 100, easeGap: easeGap(70) });
    expect(order([highGeo, easeWins])).toEqual(['easeWins', 'highGeo']);
  });

  // A truncating comparator (Math.floor before comparing) sees 99.0 and 99.5 as equal and
  // falls through to the alphabetical fallback. The author names here are deliberately
  // ordered so that fallback gives the WRONG answer — otherwise it rescues the mutant by
  // coincidence and the test passes against broken code. (It did, on the first attempt.)
  it('separates two means that share a floor', () => {
    const lower  = row('aaa', { combinedExact: 99 });    // alphabetically first
    const higher = row('zzz', { combinedExact: 99.5 });  // alphabetically last, but better
    expect(order([lower, higher])).toEqual(['zzz', 'aaa']);
  });

  // Every other test hands byRank a pre-computed easeGap, so a wiring slip that passed raw
  // ease through instead of the distance from 60 would go unnoticed — and it would be live:
  // week 14 had ease 59 and 65, where raw-value ordering and distance ordering disagree.
  it('drives correctly from raw ease values, not just pre-computed gaps', () => {
    const near = row('ease59', { easeGap: easeGap(59) });   // distance 1
    const far  = row('ease65', { easeGap: easeGap(65) });   // distance 5
    expect(order([far, near])).toEqual(['ease59', 'ease65']);
    // and the raw values sort the other way, which is the mistake being guarded against
    expect(59).toBeLessThan(65);
  });

  it('refuses to rank a row with a non-finite score', () => {
    const broken = { ...row('broken'), combinedExact: undefined as unknown as number };
    expect(() => [broken, row('ok')].sort(byRank)).toThrow(/combinedExact/);
  });

  it('does not let a malformed qualifies flag outrank a real entry', () => {
    const good = row('good', { combinedExact: 71 });
    const bad = { ...row('bad', { combinedExact: 100 }), qualifies: undefined as unknown as boolean };
    expect(order([bad, good])).toEqual(['good', 'bad']);
  });

  it('breaks a genuine tie on reading ease closest to 60', () => {
    const near = row('near', { easeGap: easeGap(61) });
    const far  = row('far',  { easeGap: easeGap(70) });
    expect(order([far, near])).toEqual(['near', 'far']);
  });

  it('treats reading ease as a distance, so 59 and 61 are equal', () => {
    expect(easeGap(59)).toBe(easeGap(61));
    expect(easeGap(EASE_TARGET)).toBe(0);
    expect(easeGap(65)).toBeGreaterThan(easeGap(61));
  });

  it('falls through to earliest publication when ease ties too', () => {
    const early = row('early', { created: 1000 });
    const late  = row('late',  { created: 2000 });
    expect(order([late, early])).toEqual(['early', 'late']);
  });

  it('puts every qualifying entry above every non-qualifying one', () => {
    const out = row('out', { qualifies: false, combinedExact: 100 });
    const inn = row('in',  { qualifies: true,  combinedExact: 71 });
    expect(order([out, inn])).toEqual(['in', 'out']);
  });

  it('is deterministic when everything else is identical', () => {
    const a = row('alice'), b = row('bob');
    expect(order([b, a])).toEqual(['alice', 'bob']);
    expect(order([a, b])).toEqual(['alice', 'bob']);
  });

  // Week 14's real board, as a whole-round guard.
  it('reproduces the week 14 podium', () => {
    const wk14 = [
      row('itx.wardah',  { combinedExact: 100,  easeGap: 0, created: Date.parse('2026-10-27T14:02:03Z') }),
      row('ahmedabbaci', { combinedExact: 100,  easeGap: 0, created: Date.parse('2026-11-01T04:38:24Z') }),
      row('nabbas0786',  { combinedExact: 99.5, easeGap: 1, created: Date.parse('2026-10-27T14:33:48Z') }),
      row('nursejoe',    { combinedExact: 100,  easeGap: 5, created: Date.parse('2026-10-27T15:58:27Z') }),
      row('ekads',       { combinedExact: 93,   easeGap: 11, geoScore: 88, created: Date.parse('2026-11-03T03:17:12Z') }),
    ];
    expect(order(wk14)).toEqual(['itx.wardah', 'ahmedabbaci', 'nursejoe', 'nabbas0786', 'ekads']);
  });
});

/**
 * Prize structure effective from week 16: the pool scales with the field, nothing is paid
 * below five entrants, and tied entries split the slots they span instead of being
 * separated by who published first.
 */
describe('prize tiers — the pool moves with the field', () => {
  it.each([
    [0, 0], [1, 0], [4, 0],
    [5, 300], [9, 300],
    [10, 400], [14, 400],
    [15, 500], [19, 500],
    [20, 600], [57, 600],
  ])('a field of %i pays a pool of %i', (n, pool) => {
    expect(tierFor(n).pool).toBe(pool);
  });

  it('pays nothing below the minimum, and the minimum is five', () => {
    expect(MIN_ENTRANTS).toBe(5);
    expect(tierFor(MIN_ENTRANTS - 1).slots).toEqual([]);
    expect(tierFor(MIN_ENTRANTS).slots.length).toBeGreaterThan(0);
  });

  it('pays more places as the field grows', () => {
    const places = [5, 10, 15, 20].map(n => tierFor(n).slots.length);
    expect(places).toEqual([3, 4, 4, 5]);
  });

  it('every tier\'s slots sum exactly to its pool', () => {
    for (const n of [5, 10, 15, 20]) {
      const t = tierFor(n);
      expect(t.slots.reduce((a: number, b: number) => a + b, 0), `field of ${n}`).toBe(t.pool);
    }
  });
});

describe('tie-splitting', () => {
  const ent = (author: string, combinedExact: number) => ({
    author, permlink: author + '-p', qualifies: true,
    combinedExact, geoScore: 100, easeGap: 0, created: 0,
  });
  const SLOTS = [150, 100, 50];
  const pay = (scores: number[]) =>
    allocatePrizes(scores.map((s, i) => ent(String.fromCharCode(97 + i), s)), SLOTS)
      .map((r: { prize: number }) => r.prize);

  it('pays 125 each when two tie for first, then 50 to the next', () => {
    expect(pay([100, 100, 90])).toEqual([125, 125, 50]);
  });

  it('pays 100 each when three tie for first', () => {
    expect(pay([100, 100, 100])).toEqual([100, 100, 100]);
  });

  it('pays four people 75 each when four tie for first', () => {
    expect(pay([100, 100, 100, 100])).toEqual([75, 75, 75, 75]);
  });

  it('pays five people 60 each when five tie — week 9 really happened', () => {
    expect(pay([100, 100, 100, 100, 100])).toEqual([60, 60, 60, 60, 60]);
  });

  it('handles a tie below first place', () => {
    expect(pay([100, 90, 90])).toEqual([150, 75, 75]);
    expect(pay([100, 95, 90, 90])).toEqual([150, 100, 25, 25]);
  });

  it('is unchanged from today when nothing ties', () => {
    expect(pay([100, 95, 90, 85])).toEqual([150, 100, 50]);
  });

  it('always pays out exactly the pool, however the ties fall', () => {
    for (const scores of [[100,100,90],[100,100,100],[100,100,100,100],[100,90,90],[100,95,90],[100,100,100,100,100]]) {
      const total = pay(scores).reduce((a, b) => a + b, 0);
      expect(total, JSON.stringify(scores)).toBe(300);
    }
  });

  it('never pays an entry that scored strictly less than a paid one nothing extra', () => {
    // 99.5 must not share with 100 — this is the week 14 case that started all of it
    const out = allocatePrizes([ent('a',100), ent('b',100), ent('c',100), ent('d',99.5)], SLOTS);
    expect(out.map((r: { author: string }) => r.author)).toEqual(['a','b','c']);
  });
});

/**
 * Rollover: a round below the threshold pays nothing and its pool carries into the next.
 * Week 15 drew four entrants, so week 16 runs on 600 instead of 300.
 */
describe('rollover', () => {
  const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);

  it('adds the carried pool and scales every slot to match', () => {
    const t = withRollover(tierFor(5), 300);
    expect(t.pool).toBe(600);
    expect(t.slots).toEqual([300, 200, 100]);
  });

  it.each([[5, 600], [10, 700], [15, 800], [20, 900]])(
    'a field of %i with 300 carried pays a pool of %i that its slots sum to exactly',
    (n, pool) => {
      const t = withRollover(tierFor(n), 300);
      expect(t.pool).toBe(pool);
      expect(sum(t.slots)).toBe(pool);
    });

  it('pays nothing below the threshold however much has rolled over', () => {
    const t = withRollover(tierFor(MIN_ENTRANTS - 1), 300);
    expect(t.pool).toBe(0);
    expect(t.slots).toEqual([]);
  });

  it('caps the carry so the pool waits rather than growing forever', () => {
    const capped = withRollover(tierFor(5), 9999);
    expect(capped.pool).toBe(300 + ROLLOVER_CAP);
  });

  it('is a no-op when nothing has rolled over', () => {
    expect(withRollover(tierFor(5), 0)).toEqual(tierFor(5));
  });

  it('puts any rounding remainder in first place, never short-changes a lower one', () => {
    // 500 base scaled by 7/5 gives fractional slots; the total must still be exact
    const t = withRollover(tierFor(15), 200);
    expect(sum(t.slots)).toBe(t.pool);
    expect(t.slots[0]).toBeGreaterThan(t.slots[1]);
  });

  it('still splits correctly when a rolled pool meets a tie', () => {
    const t = withRollover(tierFor(5), 300);          // 600, slots 300/200/100
    const ent = (a: string, s: number) => ({
      author: a, permlink: a, qualifies: true, combinedExact: s, geoScore: 100, easeGap: 0, created: 0,
    });
    const paid = allocatePrizes([ent('a',100), ent('b',100), ent('c',100)], t.slots);
    expect(paid.map((r: { prize: number }) => r.prize)).toEqual([200, 200, 200]);
    expect(sum(paid.map((r: { prize: number }) => r.prize))).toBe(600);
  });
});


/**
 * The library above was already correct and already tested — including the exact week 16
 * case, withRollover(tierFor(5), 300) paying 200/200/200. None of that mattered, because
 * scripts/judge-contest.mjs never imported withRollover. It did
 *
 *     const tier = tierFor(qualified.length);
 *
 * and handed the bare tier to allocatePrizes, so week 16 — announced to entrants at
 * 600 HIVE — was about to pay 300. Half the pool, in the very first round the rollover
 * was written for, with the worked example sitting in rank.mjs naming week 16 by number.
 *
 * Testing a library the shipping code does not call proves nothing, so these tests read
 * the judge's own source. This is the second time a prize rule shipped in lib/rank.mjs
 * and was never wired into the judge; the first was the threshold and tie-splitting.
 */
describe('the judge is actually wired to the prize library', () => {
  const judge = readFileSync(new URL('../scripts/judge-contest.mjs', import.meta.url), 'utf8');

  it('imports withRollover', () => {
    expect(judge).toContain('withRollover');
  });

  it('does not hand a bare tier to allocatePrizes', () => {
    expect(judge).not.toContain('const tier = tierFor(');
  });

  it('applies the carry to the tier', () => {
    expect(judge).toContain('withRollover(base, carry)');
    expect(judge).toContain('const CARRIED_FORWARD');
  });

  it('refuses to run when the previous round died and no carry is set', () => {
    expect(judge).toContain('REFUSING TO RUN');
    expect(judge).toContain('CARRIED_FORWARD is 0');
  });

  it('shows how the pool was derived, so a wrong carry is visible in the output', () => {
    expect(judge).toContain('carried forward');
  });
});

/**
 * Partial payout from week 20: a field of 3-4 is paid half of what five would earn with the
 * same carry, and the other half carries. Agreed 3 December 2026 after @nabbas0786 pointed
 * out that a possible zero kept people from entering a thin round at all.
 */
describe('partial payout — 3 or 4 entrants, from week 20', () => {
  const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);

  it.each([
    [2, 20, false], [3, 20, true], [4, 20, true], [5, 20, false],
    [3, 19, false], [4, 19, false], [3, 25, true], [3, NaN, false],
  ])('a field of %i in week %s takes the partial tier: %s', (n, week, expected) => {
    expect(isPartialRound(n, week)).toBe(expected);
  });

  it('a plain round pays 150 as 75 / 50 / 25 and carries 150', () => {
    expect(partialPayout(0)).toEqual({ pool: 150, slots: [75, 50, 25], carryOut: 150 });
  });

  it('a round that came in with 300 pays 300 as 150 / 100 / 50 and carries 300', () => {
    expect(partialPayout(300)).toEqual({ pool: 300, slots: [150, 100, 50], carryOut: 300 });
  });

  it('pays exactly its pool and never carries past the cap, whatever came in', () => {
    for (const carried of [0, 1, 75, 150, 225, 263, 299, 300, 9999]) {
      const t = partialPayout(carried);
      expect(sum(t.slots), `carry ${carried}`).toBe(t.pool);
      // Nothing is lost: what is paid plus what carries is exactly what five would have shared.
      expect(t.pool + t.carryOut, `carry ${carried}`).toBe(300 + Math.min(carried, ROLLOVER_CAP));
      expect(t.carryOut).toBeLessThanOrEqual(ROLLOVER_CAP);
      expect(t.slots[0]).toBeGreaterThanOrEqual(t.slots[1]);
    }
  });

  it('always pays less than five entrants would, so the fifth entrant stays worth finding', () => {
    for (const carried of [0, 150, 300])
      expect(partialPayout(carried).pool).toBeLessThan(withRollover(tierFor(MIN_ENTRANTS), carried).pool);
  });

  it('splits a tie on the partial slots and still pays exactly the pool', () => {
    const ent = (a: string, s: number) => ({
      author: a, permlink: a, qualifies: true, combinedExact: s, geoScore: 100, easeGap: 0, created: 0,
    });
    const prizes = (rows: ReturnType<typeof ent>[], carried: number) =>
      allocatePrizes(rows, partialPayout(carried).slots).map((r: { prize: number }) => r.prize);
    expect(prizes([ent('a', 100), ent('b', 100), ent('c', 90)], 0)).toEqual([62.5, 62.5, 25]);
    expect(prizes([ent('a', 100), ent('b', 90), ent('c', 90), ent('d', 90)], 0)).toEqual([75, 25, 25, 25]);
    const four = prizes([ent('a', 100), ent('b', 100), ent('c', 100), ent('d', 100)], 150);
    expect(four).toEqual([56.25, 56.25, 56.25, 56.25]);
    expect(sum(four)).toBe(partialPayout(150).pool);
  });

  it('starts at three and leaves the five-entrant minimum alone', () => {
    expect(PARTIAL_MIN).toBe(3);
    expect(PARTIAL_FROM_WEEK).toBe(20);
    expect(MIN_ENTRANTS).toBe(5);
  });

  it('is wired into the judge, gated on the week', () => {
    const judge = readFileSync(new URL('../scripts/judge-contest.mjs', import.meta.url), 'utf8');
    expect(judge).toContain('isPartialRound(qualified.length, weekNo)');
    expect(judge).toContain('partialPayout(carry)');
    // The week comes from the file NAME, and a 3-4 field with no week refuses to run.
    expect(judge).toContain('file.split(/[\\\\/]/).pop()');
    expect(judge).toContain('the entries file name carries no week number');
  });

  // The checks above only read the judge's text, and passed while an edit had left it unable
  // to parse at all. Ask node to parse it, without running it.
  it('the judge still parses', () => {
    expect(() => execFileSync(process.execPath, ['--check', fileURLToPath(new URL('../scripts/judge-contest.mjs', import.meta.url))])).not.toThrow();
  });
});
