# Week 20 judged / week 21 post — what is decided and what is open

Judged 15 Dec 2026, 12:00 UTC, from `develop` (engine unchanged since week 17). Archived as `contest-results-week20.csv`.

## Decided by the published rules

- **Nine qualifying entries**, all tagged `#hivepulse` in `json_metadata.tags`, all published inside 8 Dec 00:00 – 15 Dec 12:00 UTC (latest: @praise1 at 07:30 on 15 Dec). No late entries, no wrong-link corrections.
- **5-9 tier with week 19's 300 carried = 600, slots 300 / 200 / 100.** Seven entries tied on a perfect 100/100 (combined 100 exactly), so under "ties split the slots they span" the seven share all 600: **85.714 HIVE each, 599.998 total**. The 0.002 left over cannot be sent at 3 decimals and is not paid. @ekads (99 / 84 → 91.5) and @beelzael (99 / 53 → 76) qualify but sit outside the tie: curated, not paid.
- **Nothing carries into week 21**, so the judge's `CARRIED_FORWARD` goes back to 0 for week 21 and the post shows the base tiers.
- **Referral: 25 + 25.** @praise1 wrote "I was invited by my professional colleague @nursejoe". @praise1 appears in no earlier entries file, and the entry qualified. Rule 7 has no account-age limit.
- **X prize: @nabbas0786**: https://x.com/nabbas_0786/status/2131749570346406061 had 7 likes, 4 reposts and 2 replies (13), against @ekads https://x.com/ekads/status/2130321199632884100 with 3 / 1 / 1 (5). Both quote the week 20 announcement (status 2130304348731093128), and both entrants have a qualifying entry. Counted 15 Dec 12:05 UTC through a public read-only mirror (api.fxtwitter.com), not on X itself.
- DHF #391: live and above the line by 2.5% (`check-proposal.mjs`, 15 Dec). Re-run before posting.

## Needs the owner before publishing

1. **🚨 Curation is time-critical. Run the console's "Upvote + reblog" NOW.** @hdev has not voted on or reblogged any of the nine entries. @ekads pays out at **15:06 UTC today** and @nursejoe at **22:41 UTC today**; a vote after payout is worth nothing to them. The post says all nine were upvoted and reblogged.
2. **Rule 9 (one person, one entrant) is NEW wording**, drafted in answer to @beelzael's question about a secondary account. Approve it, edit it, or delete it from the post. It does not affect week 20: nobody entered from two accounts that we know of.
3. **X prize count**: confirm the 13 vs 5 by hand on X before sending.
4. **Payout rounding**: 85.714 × 7 = 599.998. The alternative is to give one entrant 85.716 so the total is exactly 600 (rank.mjs puts a rounding remainder on 1st place, but all seven are 1st). Recommended: equal 85.714 each, as the post says.
5. Placeholders: `COVER_URL` (upload `enhancements/images/contest-week21-cover.jpg` by dragging), `TWEET_URL` (after tweet 1 of `x-plan-week21.md`, in both the post and the X plan).
6. Publish under permlink `hivepulse-seo-contest-week-20-results-week-21-open` (composer preset `week21`, now the default) so the actifit.io links in the promo and the X thread resolve.

## Payouts (tools/contest-payouts.html, data block updated, expectedTotal 699.998)

| To | Amount | Parts |
|---|---:|---|
| @nabbas0786 | 135.714 | 85.714 tied 1st + 50 X prize |
| @nursejoe | 110.714 | 85.714 tied 1st + 25 referral |
| @praise1 | 110.714 | 85.714 tied 1st + 25 referral |
| @ahmedabbaci | 85.714 | tied 1st |
| @itx.wardah | 85.714 | tied 1st |
| @fnzcmd | 85.714 | tied 1st |
| @jaybee2 | 85.714 | tied 1st |
| **Total** | **699.998** | |

The console's self-check compared amounts with `!==` on floats, and 85.714 + 25 is not exactly 110.714 in floating point, so it would have refused this round. It now compares in milli-HIVE.

## Worth raising with the owner (not for this post)

**The scoring no longer separates the field.** Seven of nine entries scored a perfect 200/200, and 13 of the 17 qualifying entries in weeks 16-19 did the same. The tie-split rule keeps it fair, but at this rate the prize is a flat participation payment among everyone who reaches 200/200, which the rank.mjs notes say was rejected on purpose (it rewards volume and makes alt accounts worth running). That is also why rule 9 matters now. Any rubric change must be announced before the round it applies to, and must ship in both stores first.

## When judging week 21 (22 Dec)

- `WINDOW_START = 2026-12-15T00:00:00Z`, `WINDOW_END = 2026-12-22T12:00:00Z`, `CARRIED_FORWARD = 0`.
- If 3-4 qualify: 150 as 75 / 50 / 25, and 150 carries.
