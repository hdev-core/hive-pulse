# HivePulse 1.19.2 — store submission

> **STATUS: LIVE IN BOTH STORES, 8 Dec 2026** (AMO API `current_version` 1.19.2; Chrome Web Store listing 1.19.2). The first Chrome Web Store submit was refused with
> "Privacy policy link is not reachable", a transient GitHub 503 on the PRIVACY.md page (it returned
> 200 on retry); the resubmit went through. Built 2 Dec 2026 from `develop` after PR #24
> (side panel fill) was merged and 1.19.1 was confirmed live in both stores. Everything under
> Verification was run, not assumed.

**Patch bump.** It fixes a defect: in the side panel and sidebar, the extension stayed in the popup's
380×600 box. **The scoring engine is untouched**, so contest judging is unaffected.

**Previous published version: 1.19.1**, live on Firefox AMO (AMO API `current_version`) and on
the Chrome Web Store (listing shows 1.19.1), both checked 2 Dec 2026.

**Manifest delta, compared with 1.19.1:** the version string only, on both targets. No
permission, host or content-script change. (`extension.getViews` needs no permission.)

## What's in it (PR #24)

| Change | Detail |
|---|---|
| Side panel / sidebar fill the panel | The Chrome side panel and Firefox sidebar load the same `index.html` as the popup and inherited its fixed 380×600 box: the bottom nav sat partway up, with a scrollbar inside the panel. `utils/surface.ts` detects the toolbar popup with `extension.getViews({ type: 'popup' })`; everywhere else `<html>` gets `surface-panel` before the first render and fills the viewport. |
| Side-panel button hidden inside the panel | "Open in Side Panel" did nothing when already in the panel; it now renders only in the popup. |
| Emoji picker clamp | The chat emoji picker clamped to a 380px width; it now uses the real width, so in a wide panel it opens next to its button. |

The popup itself is unchanged (380×600, button shown).

## Verification

Run 2 Dec 2026 on **Node 20.20.2 / npm 10.8.2**:

- [x] `npm test`: **279 passed**
- [x] `npx tsc --noEmit`: 0 errors
- [x] `npm run build && npm run build:firefox`: both green
- [x] `npx web-ext build` for both store zips
- [x] `node scripts/make-source-zip.mjs`: 190 files (adds `utils/surface.ts`)
- [x] **source archive rebuilds `dist-firefox` byte-identically**: extracted into an empty
      directory, `npm ci`, `npm run build:firefox`, **35/35 files** compared by SHA-256, zero
      differences
- [x] `npx web-ext lint --source-dir=dist-firefox`: **0 errors, 0 notices, 21 warnings**,
      unchanged from 1.19.1
- [x] headless Chrome, built page: popup body 380×600 with the button; panel body 470×960, nav
      at the bottom, button hidden
- [x] owner checked the unpacked build in the Chrome side panel and the Firefox sidebar before merge
- [x] independent review of PR #24: no blockers; its should-fix (emoji picker) is included

| File | Store | Notes |
|---|---|---|
| `hivepulse-1.19.2-chrome.zip` | Chrome Web Store, Edge, Opera | sha256 `fe8e4c3f9b1be655` |
| `hivepulse-1.19.2-firefox.zip` | Firefox AMO | sha256 `6d6ca8617375ea36` |
| `hivepulse-1.19.2-source.zip` | Firefox AMO — **required** | 190 files, 7.1 MB, sha256 `e8101a35415d6ee8` |

---

# AMO submission — paste these two blocks

## Box 1 — Release Notes (public)

```
Sidebar fix: HivePulse now fills the whole side panel / sidebar instead of staying popup-sized, and the "Open in Side Panel" button no longer shows inside the panel, where it did nothing.

In chat, the emoji picker now opens next to its message in a wide panel.
```

## Box 2 — Notes to Reviewer (private)

```
BUILD INSTRUCTIONS (reproduces the submitted package exactly)

Environment: Node 20.20.2, npm 10.8.2. No global tooling required.

1. Extract hivepulse-1.19.2-source.zip into an empty directory.
2. cd into that directory.
3. npm ci
4. npm run build:firefox
5. The output is in dist-firefox/ -- 35 files.

This produces dist-firefox byte-for-byte identical to the contents of
hivepulse-1.19.2-firefox.zip. We verified this for THIS build: all 35 output
files were compared to the submitted build by SHA-256. Zero differences.

The build is Vite 7 with a small custom plugin (see vite.config.ts) that copies
manifest.firefox.json to dist-firefox/manifest.json and copies the icon and
logo assets. No post-processing step.

LINT

npx web-ext lint --source-dir=dist-firefox reports 0 errors, 0 notices and 21
warnings, unchanged from 1.19.1 (innerHTML warnings from React's compiled
output; sidePanel.open, which is guarded and never reached in Firefox, where
browser.sidebarAction is used instead).

MANIFEST / PERMISSION DELTA vs THE CURRENTLY PUBLISHED VERSION (1.19.1)

- version: 1.19.1 -> 1.19.2

Nothing else. No permission, host permission or content script change.

WHAT CHANGED IN THIS RELEASE

Layout only. The sidebar page now fills the sidebar instead of the popup's
fixed 380x600 size. To tell the two apart it calls
browser.extension.getViews({ type: 'popup' }), which needs no permission. The
"open in sidebar" button is hidden when already in the sidebar. No new network
calls, no new stored data.

No private keys are handled by this extension; all signing is delegated to
the Hive Keychain extension via window.hive_keychain.
```

## Chrome Web Store

Upload `hivepulse-1.19.2-chrome.zip`. Paste Box 1 into "What's new" if asked. Privacy
practices are unchanged.
