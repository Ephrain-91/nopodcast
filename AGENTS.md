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
- `for f in src/*.js; do node --check "$f"; done` — quick syntax check; there
  is no lint/typecheck. `node --check src/*.js` is a trap: Node checks only the
  first file and silently ignores the rest.
- Node >= 20. No runtime dependencies; keep the build dependency-free (the ZIP
  writer is in `scripts/build.mjs`).

## Architecture

- `src/classifier.js` — UMD, DOM-free. Parses `YTMUSIC_INITIAL_DATA`/browse JSON,
  builds ID sets, and classifies component renderer data (podcast chip params,
  `VLSE`/`SE` guide entry). Tests `require()` it; keep the Node export.
- `src/settings.js` — UMD, DOM-free. Defaults, `normalize()`, and `load()`/
  `save()` over `storage.local`. Shared by the content script and the options
  page.
- `src/debug.js` — UMD, DOM-free logger. Disabled by default; `start()`,
  `count()`, `sample()`, and `summary()` aggregate timings. `summary` mode only
  emits spans over 50 ms; `verbose` emits every span.
- `src/tree.js` — UMD, DOM-free tree helper. `pickRoots()` keeps only the nodes
  not contained by another element of the same batch, in O(n * depth) instead of
  comparing every pair with `contains()`. Tested with plain node objects.
- `src/content.js` — isolated-world DOM filter. Hides with `.nopodcast-hidden` /
  `data-nopodcast-hidden` (never removes nodes), uses `MutationObserver` +
  `requestAnimationFrame`, prunes empty shelves, and hides chips/guide entries
  only when `page.js` marked them with `data-nopodcast-component`. It is the
  only settings reader and broadcasts `nopodcast:settings` to the MAIN world.
  Pending nodes are reduced with `Tree.pickRoots()` before processing.
- `src/page.js` — MAIN-world bridge. Reads `window.ytcfg` / `ytInitialData`,
  passively patches `fetch` for `youtubei/v1/(browse|next|search|guide)`, sends
  `nopodcast:data` string events to `content.js`, and reads component
  `element.data` to mark non-music chips/guide entries. No service
  worker/background by design.
- `src/options.html/css/js` — dependency-free options page. It edits the shared
  settings object and localizes its labels with `chrome.i18n` / `browser.i18n`.
- `src/_locales/{en,es}` — UI strings. `default_locale` is `en`.
- `src/styles.css` — early `:has(a[href^="podcast/"])` rules.
- `scripts/build.mjs` — merges `manifest.base.json` with the browser manifest,
  injects the `package.json` version, copies files (including `_locales`),
  writes ZIP/XPI.

## Conventions

- Source code and comments are written in English, including log and error
  messages.
- UI strings live in `src/_locales/{en,es}/messages.json`; `default_locale` is
  `en`. Keep both locales in sync; `tests/locales.test.mjs` enforces it.
- User-facing docs (`README.md`, `PRIVACY.md`, `tests/fixtures/README.md`) and
  commit messages stay in Spanish.
- Test descriptions and test data may stay in Spanish when they check that the
  classifier is language-independent.

## Non-obvious constraints

- **Firefox globals**: in isolated content scripts `window` is the page window
  and `globalThis` is the script sandbox. `classifier.js` assigns to
  `globalThis`; `content.js` and `page.js` must read
  `globalThis.NoPodcastClassifier` first (fallback `window`). Chrome hides this
  difference. `classifier.js` is loaded before `page.js` in the `MAIN` world so
  the component classifiers are available there.
- **Never edit `dist/`**; it is generated and gitignored. Edit `src/` and
  rebuild.
- **Version lives only in `package.json`**; the build injects it into both
  manifests. Do not hand-edit manifest versions.
- **Manifests are split**: base + per-browser. The `MAIN` entry must load
  `classifier.js` before `page.js` and stay `world: "MAIN"`. The isolated entry
  loads `settings.js`, `debug.js`, and `tree.js` before `content.js`; the `MAIN`
  entry loads `debug.js` before `page.js`. `default_locale` must exist under
  `_locales` and the build must copy that folder. Chrome needs 111+; Firefox
  140+ for `data_collection_permissions`. The Firefox ID is
  `nopodcast@ephrain-91.github.io`; do not change it after publishing.
- **Classification is metadata-only**: `podcast/` links, `MPSP...`/`MPED...`
  browse IDs, `MUSIC_PAGE_TYPE_*`, `MUSIC_VIDEO_TYPE_*`, the podcast chip
  protobuf signature, and the `VLSE`/`SE` guide endpoint. Preserve `OMV`, `UGC`,
  `ATV`. Never read visible text, titles, subtitles, or labels; a card with no
  recognizable metadata stays visible.
- **Component rules**: the podcast chip is recognized from
  `element.data.navigationEndpoint.browseEndpoint` (`FEmusic_podcasts`, or
  `FEmusic_home` with the protobuf record `{1: 12, 2: 3}`). The "Episodes for
  later" guide entry is recognized by `VLSE`/`SE`. Both are marked by `page.js`
  in the `MAIN` world with `data-nopodcast-component`; `content.js` only reads
  that marker. Unknown or malformed data fails open.
- **Shelf rules**: a shelf is hidden only when all its items are hidden; there
  is no title-based shelf rule. Hide `ytmusic-carousel-shelf-renderer`, not the
  parent `ytmusic-section-list-renderer` (it contains all shelves).
- **Dynamic data has two paths**: the `page.js` fetch/event bridge and
  `content.js` parsing the initial-data `<script>` as fallback. Keep both.
- **Settings cross worlds through events**: `page.js` runs in `MAIN` and cannot
  use `chrome.storage`. `content.js` is the only reader; it broadcasts
  `nopodcast:settings` as a JSON string and `page.js` configures `debug.js`
  from it. Keep the defaults in `settings.js` in sync with the schema.
- **Debug is opt-in and zero-cost when off**: `debug.js` starts disabled and
  every instrumentation site checks `on()`. `summary` only logs spans over
  50 ms (`SLOW_MS`). Never log titles, visible text, comment bodies, or IDs;
  the options page is the only way to enable it.
- **Firefox reload order**: after `npm run build` and reloading the temporary
  add-on, reload the YouTube Music tab (`Ctrl+Shift+R`); content scripts are not
  injected into already-open tabs.
- **Tests cover the pure modules**: `npm test` exercises the JSON classifiers,
  `settings.js`, `debug.js`, `tree.js`, and locale parity, but does not run
  `content.js`, `page.js`, the options page, or DOM filtering. Validate with
  `tests/fixtures/ytmusic-home.html` (sanitized, ~2 MB) or live YouTube Music.
  The raw capture `youtubeMusicStartpage.html` is gitignored; regenerate the
  fixture with `node scripts/sanitize-fixture.mjs`.
- **Icons**: `src/icons/icon.svg` is the source; the PNGs are committed and
  copied by the build. Regenerate them with `rsvg-convert` if the SVG changes.

## Release

- `.github/workflows/release.yml` runs tests on PR/push and packages both
  artifacts on `v*` tags, then creates a GitHub release.
- Initial store publishing is manual; build artifacts are in `dist/`. Publishing
  automation is deferred to a later phase.
- The Firefox manifest declares no data collection
  (`data_collection_permissions.required: ["none"]`).
- Privacy: no analytics, cookies, remote code, or network exfiltration;
  filtering is local.
