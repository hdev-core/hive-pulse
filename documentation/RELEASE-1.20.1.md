# HivePulse 1.20.1 — store submission

> **STATUS: BUILT 12 Dec 2026, NOT YET SUBMITTED.** Built from `develop` at the release commit,
> after PRs #36 and #37 were merged. Everything under Verification was run, not assumed.

**Patch bump.** Two Post Analyzer defects fixed, both reported by a PeakD user on Discord on
11-12 Dec. **The SEO and GEO scoring rules are untouched** (`scripts/lib/seo-score.mjs` is not
changed). #37 makes the panel count the same tags the judge counts, which it did not always
do before.

**Previous published version: 1.20.0**, live on Firefox AMO (AMO API `current_version`
1.20.0, checked 12 Dec 2026) and on the Chrome Web Store (1.20.0 confirmed 11 Dec).

**Manifest delta, compared with 1.20.0:** the version string only, on both targets. No
permission, host permission or content-script change, and no new network call.

## What's in it

| PR | Change |
|---|---|
| #37 | **Phantom tags removed.** The Post Analyzer read the value of every dropdown on the page as a tag, hidden ones included. On PeakD, the date picker's month dropdown made a phantom **"#11"** tag in December (and "#10" in November). It was counted toward "3–5 content tags" and listed in the Insights tab. Actifit drafts got a phantom **"split"** from the payout dropdown, and hive.blog probably got "blog". Dropdowns are now read only for community ids (`hive-NNNNN`), which is all they were ever meant to supply. The judge reads tags from the chain and was never affected, but on PeakD in Nov/Dec the panel's tag score could disagree with it. Now it matches. |
| #36 | **Preview-description hint explains the count.** The panel ignores spaces or line breaks at the start or end of the description, as the judge does, while PeakD's counter includes them, so PeakD could show 120 while the panel showed 119. The hint now says so ("your editor may show 120"). On PeakD it also says that PeakD's red counter past 120 is only a guide: the post still publishes, and 120–160 scores full marks. Text only, and no score changes. |

## Verification

Run 12 Dec 2026 on **Node 20.20.2**:

- [x] `npm ci`, then `npm test`: **522 passed**
- [x] `npx tsc --noEmit`: 0 errors
- [x] `npm run build && npm run build:firefox`: both green
- [x] `npx web-ext build` for both store zips
- [x] `node scripts/make-source-zip.mjs`: 211 files, 7.2 MB
- [x] **the source archive rebuilds `dist-firefox` byte-identically**: extracted into an empty
      directory, `npm ci`, `npm run build:firefox`, **35/35 files** compared by SHA-256, zero
      differences
- [x] `npx web-ext lint --source-dir=dist-firefox`: **0 errors, 0 notices, 23 warnings**
      (the same 23 as 1.20.0)
- [x] real editor, before and after (banksia.io/compose with the built `compose.js` injected):
  - a hidden December month dropdown gave "1 content tag(s)" on 1.20.0 and "No content tags
    detected" on this build;
  - 119 characters plus a trailing space shows the new description note.
- [x] independent review rounds: #36 two rounds, #37 one round, all ending "merge as is"

| File | Store | Notes |
|---|---|---|
| `hivepulse-1.20.1-chrome.zip` | Chrome Web Store, Edge, Opera | sha256 `1c99cd6fa4fed5c5` |
| `hivepulse-1.20.1-firefox.zip` | Firefox AMO | sha256 `e2def39920bd6b9d` |
| `hivepulse-1.20.1-source.zip` | Firefox AMO — **required** | 211 files, 7.2 MB, sha256 `a504856fbe0fc296` |

---

# AMO submission — paste these two blocks

## Box 1 — Release Notes (public)

```
Fixed: the Post Analyzer no longer counts a phantom tag. On PeakD it showed an extra "#11" tag in December (from the date picker), and on Actifit an extra "split" tag (from the payout setting). Your tag count, and the tag list in the Insights tab, now show only the tags you chose.

Clearer preview description count: HivePulse does not count spaces or line breaks at the start or end of your description, and now says so when your editor's counter shows a different number. On PeakD it also explains that the counter turning red past 120 is only a guide: your post still publishes, and 120 to 160 characters scores full marks.

Scoring is unchanged.
```

## Box 2 — Notes to Reviewer (private)

```
BUILD INSTRUCTIONS (reproduces the submitted package exactly)

Environment: Node 20.20.2, npm 10.8.2. No global tooling required.

1. Extract hivepulse-1.20.1-source.zip into an empty directory.
2. cd into that directory.
3. npm ci
4. npm run build:firefox
5. The output is in dist-firefox/ -- 35 files.

This produces dist-firefox byte-for-byte identical to the contents of
hivepulse-1.20.1-firefox.zip. We verified this for THIS build: all 35 output
files were compared to the submitted build by SHA-256. Zero differences.

The build is Vite 7 with a small custom plugin (see vite.config.ts) that copies
manifest.firefox.json to dist-firefox/manifest.json and copies the icon and
logo assets. No post-processing step.

LINT

npx web-ext lint --source-dir=dist-firefox reports 0 errors, 0 notices and 23
warnings, the same 23 as 1.20.0:
- 22 x UNSAFE_VAR_ASSIGNMENT (innerHTML): React's compiled output (popup.js)
  and the Post Analyzer panel (compose.js, content.js). Every value from the
  network or the page passes through the panel's esc() HTML-escaper before
  insertion.
- 1 x UNSUPPORTED_API: sidePanel.open, guarded and never reached in Firefox,
  where browser.sidebarAction is used instead.

MANIFEST / PERMISSION DELTA vs THE CURRENTLY PUBLISHED VERSION (1.20.0)

- version: 1.20.0 -> 1.20.1

Nothing else. No permission, host permission or content script change.

WHAT CHANGED IN THIS RELEASE

Two fixes in the Post Analyzer content script (compose.js), both local DOM
reading only, with no new network calls and no new stored data:
- Tags are read from <select> elements only when the value is a Hive
  community id (hive-NNNNN). Before, any select value shaped like a tag was
  counted, including a date picker's month.
- The preview-description hint adds a note when the field has leading or
  trailing whitespace, and on peakd.com explains its 120-character counter.

No private keys are handled by this extension; all signing is delegated to
the Hive Keychain extension via window.hive_keychain.
```

## Chrome Web Store

Upload `hivepulse-1.20.1-chrome.zip`. Paste Box 1 into "What's new" if asked. Privacy
practices are unchanged.
