# AGENTS.md

## Project

NoPodcast is a dependency-free MV3 WebExtension for Chrome/Firefox that hides
podcasts and non-music audio on `music.youtube.com`. Plain JS, no framework.
`README.md` and `src/` describe the current behavior.

## Commands

- `npm test` — runs the classifier tests (`node --test tests/*.test.mjs`).
- `node --test tests/classifier.test.mjs` — one test file; add
  `--test-name-pattern "..."` for one case.
- `npm run build` — cleans `dist/` and generates `dist/chrome` + `dist/firefox`.
- `npm run package` — build plus `dist/nopodcast-chrome.zip` and
  `dist/nopodcast-firefox.xpi`.
- `node --check src/*.js` — quick syntax check; there is no lint/typecheck.
- Node >= 20. No runtime dependencies; keep the build dependency-free (the ZIP
  writer is in `scripts/build.mjs`).

## Architecture

- `src/classifier.js` — UMD, DOM-free. Parses `YTMUSIC_INITIAL_DATA`/browse JSON
  and builds ID sets. Tests `require()` it; keep the Node export.
- `src/content.js` — isolated-world DOM filter. Hides with `.nopodcast-hidden` /
  `data-nopodcast-hidden` (never removes nodes), uses `MutationObserver` +
  `requestAnimationFrame`, prunes empty shelves, hides the podcast chip/guide
  entry.
- `src/page.js` — MAIN-world bridge. Reads `window.ytcfg` / `ytInitialData`,
  passively patches `fetch` for `youtubei/v1/(browse|next|search|guide)`, and
  sends `nopodcast:data` string events to `content.js`. No service
  worker/background by design.
- `src/styles.css` — early `:has(a[href^="podcast/"])` rules.
- `scripts/build.mjs` — merges `manifest.base.json` with the browser manifest,
  injects the `package.json` version, copies files, writes ZIP/XPI.

## Non-obvious constraints

- **Firefox globals**: in content scripts `window` is the page window and
  `globalThis` is the script sandbox. `classifier.js` assigns to `globalThis`;
  `content.js` must read `globalThis.NoPodcastClassifier` first (fallback
  `window`). Chrome hides this difference.
- **Never edit `dist/`**; it is generated and gitignored. Edit `src/` and
  rebuild.
- **Version lives only in `package.json`**; the build injects it into both
  manifests. Do not hand-edit manifest versions.
- **Manifests are split**: base + per-browser. `page.js` must stay
  `world: "MAIN"`. Chrome needs 111+; Firefox 140+ for
  `data_collection_permissions`. The Firefox ID is
  `nopodcast@ephrain-91.github.io`; do not change it after publishing.
- **Classification is metadata-first**: `podcast/` links, `MPSP...`/`MPED...`
  browse IDs, `MUSIC_PAGE_TYPE_*` and `MUSIC_VIDEO_TYPE_*`. Preserve `OMV`,
  `UGC`, `ATV`. Visible labels are only fallback; never hide a song because its
  title contains "podcast"/"entrevista".
- **UI-label rules**: the "Episodes for later" guide entry is identified by its
  `VLSE`/`SE` endpoint and its title is read from the page data; the hardcoded
  labels are only a fallback. The podcast chip is the one remaining exact-label
  rule: its DOM node exposes no endpoint, so a translated label leaves the chip
  visible.
- **Shelf rules**: a shelf is hidden only when all its items are hidden; there
  is no title-based shelf rule. Hide `ytmusic-carousel-shelf-renderer`, not the
  parent `ytmusic-section-list-renderer` (it contains all shelves).
- **Dynamic data has two paths**: the `page.js` fetch/event bridge and
  `content.js` parsing the initial-data `<script>` as fallback. Keep both.
- **Firefox reload order**: after `npm run build` and reloading the temporary
  add-on, reload the YouTube Music tab (`Ctrl+Shift+R`); content scripts are not
  injected into already-open tabs.
- **Tests are classifier-only**: `npm test` does not exercise `content.js`/DOM
  filtering. Validate with `tests/fixtures/ytmusic-home.html` (sanitized, ~2 MB)
  or live YouTube Music. The raw capture `youtubeMusicStartpage.html` is
  gitignored; regenerate the fixture with
  `node scripts/sanitize-fixture.mjs`.
- **Icons**: `src/icons/icon.svg` is the source; the PNGs are committed and
  copied by the build. Regenerate them with `rsvg-convert` if the SVG changes.

## Release

- `.github/workflows/release.yml` runs tests on PR/push and packages both
  artifacts on `v*` tags, then creates a GitHub release.
- Initial store publishing is manual; build artifacts are in `dist/`.
- Privacy: no analytics, cookies, remote code, or network exfiltration;
  filtering is local.
