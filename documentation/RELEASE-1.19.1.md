# HivePulse 1.19.1 — store submission

> **STATUS: SUBMITTED TO AMO AND CWS, 1 Dec 2026, IN REVIEW.** Owner checked the unpacked build
> in Chrome and Firefox before submitting. Both stores still showed 1.19.0 right after submission.
> Built 1 Dec 2026 from `develop` after PR #23
> (layout pass 2) was merged and 1.19.0 was confirmed live in both stores. Everything under
> Verification was run, not assumed.

**Patch bump, by the owner's choice.** `AGENTS.md` reserves patch bumps for defect fixes, and
this release also reorganises three views, so by that rule it would be 1.20.0. The owner chose
1.19.1 on 1 Dec 2026 because the change is UI-only. **The scoring engine is untouched**
(`compose.ts` and `scripts/lib/seo-score.mjs` are unchanged), so week 19 is judged on the same
engine as weeks 17 and 18, and the "apply from the first round after both stores are live"
rule in `AGENTS.md` does not bite.

**Previous published version: 1.19.0**, live on Firefox AMO (`public`, AMO API) and on the
Chrome Web Store (listing shows 1.19.0), both re-checked 1 Dec 2026.

**Manifest delta, diffed from the shipped 1.19.0 packages:** the version string only, on both
targets. No permission, host or content-script change.

## What's in it (PR #23)

| View | Change | Screens of scrolling at 380×600, 1.19.0 → 1.19.1 |
|---|---|---:|
| Pulse | The notification list was a 380px scroll box inside the scrolling popup, so two scrollbars showed and the mouse wheel got trapped. It now scrolls with the page; older rows load through an `IntersectionObserver` sentinel, capped at 10 pages that add no visible row. Date headers stay pinned at the top. | one scroller (not comparable) |
| Wallet | Prices are one slim row and the username search is compact. Send / Stake / Tokens / RC / History / Share sit behind one tab strip; panels are hidden, not unmounted, so a half-filled form survives a tab switch. | 5.64 → 2.46 |
| Settings | Five collapsible groups: General (open), Frontends, Background Monitoring, Ecency Chat, Node Settings. "Log in" opens the Ecency Chat group. | 3.47 → 1.55 |
| Feed | One control row (Posts/Communities, a sort dropdown, refresh) and tighter post rows. | 4.82 → 4.12 |

Nothing was removed: every panel and control from 1.19.0 is still reachable. An independent
review compared every Settings section body with 1.19.0 and found them identical apart from
indentation.

## Verification

Run 1 Dec 2026 on **Node 20.20.2 / npm 10.8.2**:

- [x] `npm test`: **279 passed**
- [x] `npx tsc --noEmit`: 0 errors
- [x] `npm run build && npm run build:firefox`: both green
- [x] `npx web-ext build` for both store zips
- [x] `node scripts/make-source-zip.mjs`: 189 files (1.19.0 had 186; the additions are
      `components/SettingsGroup.tsx` and two image scripts under `scripts/`)
- [x] **source archive rebuilds `dist-firefox` byte-identically**: extracted into an empty
      directory, `npm ci`, `npm run build:firefox`, **35/35 files** compared by SHA-256, zero
      differences, no file present in one and not the other
- [x] `npx web-ext lint --source-dir=dist-firefox`: **0 errors, 0 notices, 21 warnings**,
      unchanged from 1.19.0
- [x] live version re-checked: **1.19.0** on AMO (`public`) and on the Chrome Web Store
- [x] manifests diffed from the shipped 1.19.0 packages: version string only
- [x] behaviour checked in the built popup at 380×600 (headless Chrome): Pulse 96 → 176 rows
      on scroll with the date header at 0px; Wallet tabs correct for own and other accounts;
      Feed sort reloads; "Log in" opens Ecency Chat, including a repeat click

| File | Store | Notes |
|---|---|---|
| `hivepulse-1.19.1-chrome.zip` | Chrome Web Store, Edge, Opera | 35 files, sha256 `f988fab7918e22dc` |
| `hivepulse-1.19.1-firefox.zip` | Firefox AMO | 35 files, sha256 `1c329ff0e357ea93` |
| `hivepulse-1.19.1-source.zip` | Firefox AMO — **required** | 189 files, 7.1 MB, sha256 `bac2a57cf6c42053` |

---

# AMO submission — paste these two blocks

## Box 1 — Release Notes (public)

```
Less scrolling in Pulse, Wallet, Settings and Feed.

Pulse: the notification list now scrolls with the page, so there is one scrollbar and your mouse wheel no longer gets stuck inside the list. Older notifications still load as you scroll.

Wallet: your balances come first. Send, Stake, Tokens, RC, History and Share now sit behind one row of tabs, so the Wallet is less than half as long. Anything you have typed into a form stays there when you switch tabs.

Settings: grouped into five sections you can open and close: General, Frontends, Background Monitoring, Ecency Chat and Node Settings. The Log in button takes you straight to the chat login.

Feed: the Posts/Communities switch, the sort choice and refresh now share one row, so posts start higher up.

Nothing was removed, and scoring has not changed.
```

## Box 2 — Notes to Reviewer (private)

```
BUILD INSTRUCTIONS (reproduces the submitted package exactly)

Environment: Node 20.20.2, npm 10.8.2. No global tooling required.

1. Extract hivepulse-1.19.1-source.zip into an empty directory.
2. cd into that directory.
3. npm ci
4. npm run build:firefox
5. The output is in dist-firefox/ -- 35 files.

This produces dist-firefox byte-for-byte identical to the contents of
hivepulse-1.19.1-firefox.zip. We verified this for THIS build: the source
archive was extracted into an empty directory, npm ci was run from the
committed package-lock.json, npm run build:firefox was run, and all 35 output
files were compared to the submitted build by SHA-256. Zero differences, and no
file present in one and not the other.

The build is Vite 7 with a small custom plugin (see vite.config.ts) that copies
manifest.firefox.json to dist-firefox/manifest.json and copies the icon and
logo assets. No minifier configuration beyond Vite's defaults and no
post-processing step.

LINT

npx web-ext lint --source-dir=dist-firefox reports 0 errors, 0 notices and 21
warnings, unchanged from 1.19.0:

- innerHTML assignment warnings in assets/popup.js. These come from React's
  compiled output (dangerouslySetInnerHTML is not used anywhere in our
  source). No user-supplied or network-supplied string is written to
  innerHTML.
- UNSUPPORTED_API: sidePanel.open is not implemented in Firefox. This is
  guarded at runtime; under Firefox the code calls browser.sidebarAction
  instead, and sidePanel.open is never reached.

MANIFEST / PERMISSION DELTA vs THE CURRENTLY PUBLISHED VERSION

Published version on AMO at the time of this submission: 1.19.0 (status:
public, confirmed via the AMO API). Diffed from the published package, not
asserted:

- version: 1.19.0 -> 1.19.1

Nothing else. No permission, host permission or content script change.

WHAT CHANGED IN THIS RELEASE

Popup layout only. The notification list scrolls with the popup instead of
inside its own fixed-height box (an IntersectionObserver now triggers loading
older notifications). The Wallet's tools are grouped behind a tab strip, the
Settings view is grouped into collapsible sections, and the Feed controls are
on one row. No new network calls, no new stored data, no change to what is
sent anywhere.

No private keys are handled by this extension; all signing is delegated to
the Hive Keychain extension via window.hive_keychain.
```

## Chrome Web Store

Upload `hivepulse-1.19.1-chrome.zip`. Paste Box 1 into "What's new" if the dashboard asks.
The privacy practices are unchanged, and there is no permission or host change, so this should
review as a version-only update.
