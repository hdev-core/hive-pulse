# HivePulse 1.20.0 — store submission

> **STATUS: LIVE IN BOTH STORES, 11 Dec 2026.** AMO current_version 1.20.0 (14:36 UTC);
> Chrome Web Store "Version" 1.20.0 (confirmed 11 Dec). Announced the same day:
> https://actifit.io/hive-177727/@hdev/hivepulse-1-20-0-supporters-insights-safer-sends Built from `develop` at the release commit
> after PRs #25, #26, #27, #28, #29, #31, #34 and #35 were merged. Everything under
> Verification was run, not assumed.

**Minor bump.** New features for users (Supporters, the Post Analyzer's Insights tab,
Hive-Engine delegation and recent sends, the exchange memo guard). **The SEO and GEO scoring
engine is untouched** (`analyze()`, `analyzeGeo()` and `scripts/lib/seo-score.mjs` are not
changed; a test asserts Insights stays out of `analyze()`), so the panel score and the contest
judge still agree. The focus-keyword change (#27) makes the panel use the judge's own stopword
set, which removes a case where the panel promised points the judge refused.

**Previous published version: 1.19.2**, live on Firefox AMO (AMO API `current_version`
1.19.2, checked 11 Dec 2026) and on the Chrome Web Store.

**Manifest delta, compared with 1.19.2:** the version string only, on both targets. No
permission, host permission or content-script change. Every new network call goes to a Hive
or Hive-Engine RPC host that 1.19.2 already lists.

## What's in it

| PR | Change |
|---|---|
| #35 | **Supporters** (Pulse → Supporters): who upvoted your posts and comments over 30 or 90 days, by value or by count; whether you have voted them back; supporters who have gone quiet; copyable "top supporters" line; one-tap **Vote back** at 25/50/100%. Vote back picks the supporter's newest post from the last 7 days that you have not voted, and refuses any vote that would be lost: paid out or within 30 minutes of payout, payout declined, or already voted (checked on chain right before signing). Rows with nothing to vote are disabled up front with the reason. |
| #34 | **Post Analyzer → Insights tab** (advisory, never changes a score): your typical payout range, when votes land in the community or tag you are posting to (value and vote count, a dominant curator named, the sample spread across publish hours), and 7-day activity for your tags. |
| #27 | Focus keyword uses the judge's stopword set, survives a reload, and auto-detects at the right time. |
| #29 | Hive-Engine tokens: delegate and undelegate. |
| #31 | Hive-Engine tokens: recent sends list. |
| #26 | Hive-Engine send: "Sent to before" recipient dropdown. |
| #28 | Exchange memo guard: a HIVE/HBD send to a known exchange deposit account is refused without a memo (or with an encrypted `#` memo), and Hive-Engine token sends to exchanges are refused. Memo recall: a one-tap "Use last memo" chip for a recipient you have sent a memo to before (never auto-filled). |
| #25 | Contest tooling only (judge script): partial payout for 3-4 entrants from week 20. Not in the extension package's behaviour. |

## Verification

Run 11 Dec 2026 on **Node 20.20.2**:

- [x] `npm test`: **502 passed**
- [x] `npx tsc --noEmit`: 0 errors
- [x] `npm run build && npm run build:firefox`: both green
- [x] `npx web-ext build` for both store zips
- [x] `node scripts/make-source-zip.mjs`: 209 files, 7.2 MB
- [x] **source archive rebuilds `dist-firefox` byte-identically**: extracted into an empty
      directory, `npm ci`, `npm run build:firefox`, **35/35 files** compared by SHA-256, zero
      differences
- [x] `npx web-ext lint --source-dir=dist-firefox`: **0 errors, 0 notices, 23 warnings**
      (21 in 1.19.2; the 2 new ones are `innerHTML` in `compose.js` from the Insights tab, see
      the reviewer note)
- [x] headless Chrome against live chain data: Supporters list and Vote back pre-checks for
      @hdev (labels confirmed on chain); Insights for #actifit (24 posts, all 24 publish hours,
      stable across reloads)
- [x] owner tested the unpacked combined build before merge
- [x] independent review rounds: #34 seven rounds, #35 six rounds, both ending "merge as is"

| File | Store | Notes |
|---|---|---|
| `hivepulse-1.20.0-chrome.zip` | Chrome Web Store, Edge, Opera | sha256 `c27072497e5522d6` |
| `hivepulse-1.20.0-firefox.zip` | Firefox AMO | sha256 `d453ec5e6d643699` |
| `hivepulse-1.20.0-source.zip` | Firefox AMO — **required** | 209 files, 7.2 MB, sha256 `6609af0d66cdfd9b` |

---

# AMO submission — paste these two blocks

## Box 1 — Release Notes (public)

```
New: Supporters. Open the Pulse tab and switch to Supporters to see who upvoted your posts and comments over the last 30 or 90 days, how much their votes were worth, whether you have voted them back, and who has gone quiet. One tap votes back on their newest post from the last 7 days that you have not voted yet. HivePulse never casts a wasted vote: posts that have paid out, are about to, declined payout, or already have your vote are skipped, and the button tells you why.

New: Insights tab in the Post Analyzer. While you write, see your typical payout, when votes tend to land in the community or tag you are posting to (and whether one curator drives that), and how busy your tags have been this week. It is advice only and never changes your SEO or GEO score.

Hive-Engine tokens: delegate and undelegate, see your recent sends, and pick a recipient you have sent to before.

Safer exchange sends: HivePulse will not send HIVE or HBD to an exchange without a memo, since the exchange could not credit it, and it blocks token sends to exchanges. If you have sent that recipient a memo before, one tap reuses it.

The focus keyword now uses exactly the same rules as the weekly contest judge, and it is kept when you reload the editor.
```

## Box 2 — Notes to Reviewer (private)

```
BUILD INSTRUCTIONS (reproduces the submitted package exactly)

Environment: Node 20.20.2, npm 10.8.2. No global tooling required.

1. Extract hivepulse-1.20.0-source.zip into an empty directory.
2. cd into that directory.
3. npm ci
4. npm run build:firefox
5. The output is in dist-firefox/ -- 35 files.

This produces dist-firefox byte-for-byte identical to the contents of
hivepulse-1.20.0-firefox.zip. We verified this for THIS build: all 35 output
files were compared to the submitted build by SHA-256. Zero differences.

The build is Vite 7 with a small custom plugin (see vite.config.ts) that copies
manifest.firefox.json to dist-firefox/manifest.json and copies the icon and
logo assets. No post-processing step.

LINT

npx web-ext lint --source-dir=dist-firefox reports 0 errors, 0 notices and 23
warnings (21 in 1.19.2):
- 22 x UNSAFE_VAR_ASSIGNMENT (innerHTML): React's compiled output (popup.js),
  the existing Post Analyzer panel (compose.js, content.js). The 2 new ones are
  in compose.js, from the new Insights tab: it renders the tab body as an HTML
  string. Every value from the network (account names, tags, community titles,
  numbers) passes through the panel's esc() HTML-escaper before insertion.
- 1 x UNSUPPORTED_API: sidePanel.open, guarded and never reached in Firefox,
  where browser.sidebarAction is used instead.

MANIFEST / PERMISSION DELTA vs THE CURRENTLY PUBLISHED VERSION (1.19.2)

- version: 1.19.2 -> 1.20.0

Nothing else. No permission, host permission or content script change.

WHAT CHANGED IN THIS RELEASE

- Supporters view: reads the user's own account history and public post data
  from the Hive RPC nodes already listed in host_permissions. The optional
  "vote back" action is a standard Hive vote, signed by the Hive Keychain
  extension only after the user confirms it there.
- Post Analyzer Insights tab: reads public post and vote data from the same
  Hive RPC nodes. Read-only; caches results in memory for 10 minutes.
- Hive-Engine delegate/undelegate and recent sends: Hive-Engine RPC hosts
  already listed; transactions are signed by Hive Keychain.
- Exchange memo guard: a local check before a send, against a built-in list
  of exchange deposit accounts. Memo recall reads the user's own past
  transfers from the Hive RPC nodes already listed; nothing new is stored.

No private keys are handled by this extension; all signing is delegated to
the Hive Keychain extension via window.hive_keychain.
```

## Chrome Web Store

Upload `hivepulse-1.20.0-chrome.zip`. Paste Box 1 into "What's new" if asked. Privacy
practices are unchanged: no new data leaves the browser except public Hive reads, and
signing stays in Keychain.
