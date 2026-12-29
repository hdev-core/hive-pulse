# Week 22 judged / week 23 post — what must be carried

Written 28 Dec 2026, before week 22 closes (29 Dec, 12:00 UTC). Add the judging facts below this section once the round is judged.

## Must carry: the reading-ease reminder (owner-approved 28 Dec)

**Why:** this is the second time an entrant has asked whether the ease-60 rule changed. @nabbas0786 asked in week 20, and on 26 Dec @ahmedabbaci asked in Discord: "did HivePulse removed 60% readability rule bcz people with 80% are winning?" Week 21's winners ran from ease 60 to ease 81 and were all paid the same, which reads as if the rule vanished. Nothing changed: `easeScore` in `scripts/lib/seo-score.mjs` is still `>= 60 → 5, >= 40 → 4, >= 20 → 2, else 1`, and `EASE_TARGET = 60` in `scripts/lib/rank.mjs` only orders tied rows in the results table.

**Paste into the week 23 post**, as a short `###` section after the results and before the week 23 tiers. If week 22 has winners with different ease scores, swap the example for one from week 22:

```markdown
### Reading ease, one more time 📖

Ease 60 is a floor for full marks, not a target. **Ease 60 or higher earns the full readability points**, so 60, 70 and 80 all score exactly the same, and a higher ease is never penalised. Below 60 you lose a point or so of SEO. Ease does not decide prizes either: since week 15, tied posts split the prize, so ease only sets the order of tied rows in the table. In week 21, @nursejoe (ease 81) and @itx.wardah (ease 60) both scored 200/200 and both received 50 HIVE.
```

Re-check the claim against the code before publishing: if the readability bands or the tie rule have changed since 28 Dec, rewrite the paragraph rather than paste it.

## Judging facts

Judged 29 Dec 2026 from `develop` (engine unchanged since week 17). Archived as `contest-results-week22.csv`.

- **Eleven qualifying entries, 400 tier, nothing carried.** Nine tied on 100/100: 44.444 HIVE each, 399.996 in total. @elemprendedor (94/94) and @jeongpd (83/88) are curated, not paid.
- **@nursejoe linked a community page.** The screenshots (625 words, focus keyword "brain") match one tagged in-window post, so it counts. The tier is 400 with or without it.
- **No referral declared.** X prize: @nabbas0786, 11 engagements. @itx.wardah had no week 22 entry; the tagged post of 22 Dec was the week 21 entry.
- **Owner decision, 29 Dec:** every account counts separately in week 22. From week 23 the checks are strict (rules 9 and 10 in the post, step 8 in `AGENTS.md`).
- Nothing carries into week 23, so `CARRIED_FORWARD` stays 0. Window: 29 Dec 2026 to 5 Jan 2027, 12:00 UTC.
