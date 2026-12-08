# Week 19 judged / week 20 post — what is decided and what is open

Judged 8 Dec 2026, 13:50 UTC, from `develop`. Archived as `contest-results-week19.csv`.

## Decided

- **Four qualifying entries, all 200/200**: @nursejoe, @jaybee2, @nabbas0786, @itx.wardah.
  Week 19 predates the partial tier (week gate = 20), so **no prize is paid**; the judge
  prints `CARRIED_FORWARD = 300 for week 20` (300 + 300 capped at +300).
- **@vaneex is out of window.** The post was published on chain at 12:50:36 UTC on 8 Dec,
  after the 12:00 close (the comment came at 12:52). Rule 3 is about publish time, so
  this is not a discretionary call. With it the field would have been five and paid 600,
  and the post says so plainly. Not curated.
- **Referral paid: 25 + 25.** @jaybee2 named @nursejoe in his entry comment. @jaybee2 is new to
  the contest (in no earlier CSV or post); his account was created by @nursejoe on 3 Dec
  (recovery account nursejoe), and he posted an introduction as a microbiologist that day.
  The two write from different cities on unrelated topics, which is consistent with "cousin".
  Rule 7 has no account-age limit and pays "when your entry qualifies", not on the pool.
- DHF #391: live, above the line by 1.4% (`check-proposal.mjs` on 8 Dec). Re-run before posting.

## Open before publishing

1. **DONE 8 Dec: X prize to @nabbas0786 (6 likes vs 1), owner count. Referrals + curation sent and verified on chain.** Was: X prize (50 HIVE). Two quote-tweets were submitted with entries:
   - @nabbas0786: https://x.com/nabbas_0786/status/2129680925797830721
   - @itx.wardah: https://x.com/itx_wardah/status/2130046449086026108
   Check that each quotes the announcement (https://x.com/HdevCore/status/2127811290341212263),
   count likes + reposts + replies, then replace `X_PRIZE_RESULT` in the post and add the
   winner to `PAYMENTS` in `tools/contest-payouts.html` (raise `expectedTotal` to 100).
   X blocked automated reads, so this has to be checked by hand.
2. **Run the console's "Upvote + reblog" BEFORE publishing**: the post says all four were
   upvoted and reblogged. All four still pay out after today (earliest: @nursejoe, 11 Dec).
3. Placeholders: `COVER_URL` (upload `enhancements/images/contest-week20-cover.jpg` by
   dragging), `TWEET_URL` (after tweet 1 of `x-plan-week20.md`), `X_PRIZE_RESULT`.
4. Publish under permlink `hivepulse-seo-contest-week-19-results-week-20-open` so the
   actifit.io links in `week20-promo.md` and the X thread resolve.

## When judging week 20 (15 Dec)

- This is the first round where `isPartialRound` can fire. Name the file `entries-week20.txt`
  (the judge refuses a 3-4 field without a week number in the filename).
- `CARRIED_FORWARD = 300`.
