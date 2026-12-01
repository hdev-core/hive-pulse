# HivePulse 1.19.0 — store submission

> **STATUS: SUBMITTED 1 Dec 2026. LIVE on Firefox AMO (`public`, AMO API, 1 Dec). Chrome Web
> Store: in review, listing still shows 1.18.0.**
>
> Packaging: Built 1 Dec 2026 from `develop` after PR #20,
> #21 and #22 were merged and after week 18 was judged and archived as
> `contest-results-week18.csv`. Everything under Verification was run, not assumed.

**Minor bump.** The popup layout and auto-redirect behaviour change for users. **The scoring
engine is untouched** — `compose.ts` gained Banksia's editor selectors only, and
`scripts/lib/seo-score.mjs` is unchanged — so this release carries no rubric change and the
"apply from the first round after both stores are live" rule in `AGENTS.md` does not bite.
Week 19 is judged on the same engine as weeks 17 and 18.

**Previous published version: 1.18.0**, live on Firefox AMO (`public`, AMO API) and on the
Chrome Web Store (listing shows 1.18.0), both re-checked 1 Dec 2026.

**Manifest delta, diffed from the shipped 1.18.0 packages:** the version string, plus
`https://banksia.io/*` added to `host_permissions` and to the compose content script's
`matches`, on both targets. No new API permissions. Because the `content_scripts` block
already matches `<all_urls>`, the new host does not widen the install-time warning.

## What's in it

### Compact popup (PR #22)

| | 1.18.0 | 1.19.0 |
|---|---:|---:|
| header | 3 rows, ~123px (price ticker, title bar, VP/RC gauges) | 1 row, 44px |
| bottom tabs | 7, 9px labels | 5, 11px labels |
| content area at 380×600 | 424px | 506px |
| Switch, screens of scrolling | 2.92 | 1.00 |
| Wallet / Feed / Settings | 6.73 / 5.72 / 4.14 | 5.64 / 4.82 / 3.47 |

- VP/RC are pills in the header; each one opens the existing Tooltip on click, hover or
  keyboard (new `childrenAreTrigger` mode — the separate "?" buttons overflowed 380px for
  usernames of ~12+ characters).
- Switch shows frontends as a two-column tile grid without descriptions.
- **Share tab removed**; each tile carries a copy-link button computing the same URL
  `ShareView` did. It now follows the user's enabled frontends (`activeFrontendIds`) rather
  than the seeded `active` flag, so it respects Settings.
- Settings moved to a header gear. Prices moved to Wallet, which now also shows the internal
  market price; the unused CoinGecko poll in `App.tsx` was dropped.
- Removed: `ShareView`, `Gauge`, `AppView.SHARE`. `currentView` is never persisted, so no
  stored state can point at the removed view.

### Banksia (PR #20) and redirect fixes (PR #21)

- `banksia.io` is a default frontend: switching, compose detection, and analyzer field
  reading through the editor's aria-labels, verified against the live editor over CDP.
- Only condenser-style routes carry across frontends; Banksia's compose path is anchored.
- New built-in frontends are switched on for existing users (`mergeStoredSettings`).
- Auto-redirect no longer sends a user to a target's home page when the target has no
  equivalent of the page they are on.

## Verification

Run 1 Dec 2026 on **Node 20.20.2 / npm 10.8.2**:

- [x] `npm test` — **279 passed**
- [x] `npx tsc --noEmit` — 0 errors
- [x] `npm run build && npm run build:firefox` — both green
- [x] `npx web-ext build` for both store zips
- [x] `node scripts/make-source-zip.mjs` — 186 files
- [x] **source archive rebuilds `dist-firefox` byte-identically** — extracted into an empty
      directory, `npm ci`, `npm run build:firefox`, **35/35 files** compared by SHA-256,
      zero differences, no file present in one and not the other
- [x] `npx web-ext lint --source-dir=dist-firefox` — **0 errors, 0 notices, 21 warnings**,
      unchanged from 1.18.0
- [x] live version re-checked: **1.18.0** on AMO (`public`) and on the Chrome Web Store
- [x] manifests diffed from the shipped 1.18.0 packages (above)
- [x] popup measured and screenshotted at 380×600 from the built `dist/`; header measured
      with a 16-character username (Hive's maximum): no overflow, side-panel button ends at
      368px

| File | Store | Notes |
|---|---|---|
| `hivepulse-1.19.0-chrome.zip` | Chrome Web Store, Edge, Opera | 35 files, sha256 `7a94dd24d7539cd7` |
| `hivepulse-1.19.0-firefox.zip` | Firefox AMO | 35 files, sha256 `cba38be0f16b0886` |
| `hivepulse-1.19.0-source.zip` | Firefox AMO — **required** | 186 files, 7.1 MB, sha256 `bb2ff79bfb780b4f` |

---

# AMO submission — paste these two blocks

## Box 1 — Release Notes (public)

```
A cleaner, smaller popup.

The header is now a single row. Your Voting Power and Resource Credits sit at the top as two small pills; tap one to see what it means. Settings moved behind the gear icon.

Every frontend now fits on one screen. The Switch tab shows them as compact tiles instead of a long list with descriptions.

Sharing is built into Switch. On any Hive page, the copy icon beside a frontend copies the same page's link for that frontend. The separate Share tab is gone, and the bottom bar has five tabs with larger labels.

Prices moved to the Wallet tab, which now also shows the internal market price of HIVE.

Banksia (banksia.io) is now a supported frontend: you can switch to it, and the post analyzer works in its editor. If you already use HivePulse, it is switched on for you.

Auto-redirect no longer sends you to a frontend's home page when that frontend has no matching page. It leaves you where you are.

Scoring has not changed in this release.
```

## Box 2 — Notes to Reviewer (private)

```
BUILD INSTRUCTIONS (reproduces the submitted package exactly)

Environment: Node 20.20.2, npm 10.8.2. No global tooling required.

1. Extract hivepulse-1.19.0-source.zip into an empty directory.
2. cd into that directory.
3. npm ci
4. npm run build:firefox
5. The output is in dist-firefox/ -- 35 files.

This produces dist-firefox byte-for-byte identical to the contents of
hivepulse-1.19.0-firefox.zip. We verified this for THIS build: the source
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
warnings, unchanged from 1.18.0:

- innerHTML assignment warnings in assets/popup.js. These come from React's
  compiled output (dangerouslySetInnerHTML is not used anywhere in our
  source). No user-supplied or network-supplied string is written to
  innerHTML.
- UNSUPPORTED_API: sidePanel.open is not implemented in Firefox. This is
  guarded at runtime; under Firefox the code calls browser.sidebarAction
  instead, and sidePanel.open is never reached.

MANIFEST / PERMISSION DELTA vs THE CURRENTLY PUBLISHED VERSION

Published version on AMO at the time of this submission: 1.18.0 (status:
public, confirmed via the AMO API). Diffed from the published package, not
asserted:

- version: 1.18.0 -> 1.19.0
- host_permissions: + https://banksia.io/*
- content_scripts[compose].matches: + https://banksia.io/*

banksia.io is a Hive blockchain frontend (a website for reading and writing
Hive posts), added alongside the other Hive frontends already listed. The
compose content script runs on its post editor to read the draft the user is
writing and score it locally, exactly as it does on the other frontends. No
new API permissions; permissions remain activeTab, tabs, storage, alarms,
cookies, notifications, scripting.

WHAT CHANGED IN THIS RELEASE

1. Popup layout. The header was reduced to one row, the Share view was folded
   into the frontend switcher as a per-frontend copy-link button, Settings
   moved to a header button, and the bottom navigation went from 7 to 5 tabs.
   UI-only; no new network calls. One periodic request was REMOVED: the popup
   no longer polls CoinGecko for a price it no longer displays.
2. banksia.io added as a supported frontend (see delta above).
3. Frontend switching carries only routes that exist across frontends, and
   auto-redirect (an existing opt-in setting) no longer navigates the user to
   a target's home page when the target has no equivalent page.
4. Frontends added in new releases are enabled for existing users through a
   settings merge on load. Stored data is unchanged in shape.

No changes to the scoring engine. No private keys are handled by this
extension; all signing is delegated to the Hive Keychain extension via
window.hive_keychain.
```

## Chrome Web Store

Upload `hivepulse-1.19.0-chrome.zip`. Paste Box 1 into "What's new" if the dashboard asks.
The privacy practices are unchanged: no new data collected, one third-party request (the
CoinGecko price poll in the popup) removed. `banksia.io` is a new host permission, so
expect the review to take longer than a version-only bump.
