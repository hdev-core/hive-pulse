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

(fill in on 29 Dec)
