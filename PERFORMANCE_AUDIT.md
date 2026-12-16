# Performance Audit

**Repository:** `miscionicfirebaseapp` · **Branch:** `app-angular-upgrade` · **Date:** 2026-12-16
Read-only audit. Finding types: **Defect** (confirmed by code, build or test output), **Architecture**, **Risk** (needs runtime or device measurement), **Optional**.

Measured facts used below (production build, Angular 22.3.3):
- Initial total 1.01 MB raw / 211 kB transfer. `main` is 924 kB raw / 194 kB transfer.
- `dashboard.page.scss` is 15.07 kB and `category-detail.page.scss` is 13.01 kB against an 8 kB warning budget, so both build warnings still fire.
- Lazy chunks: dashboard 52 kB, category-detail 45 kB.
- Not measured: runtime performance on a device (no Android SDK here). Memory and frame-rate claims are marked Risk unless they follow directly from code.

---

## PERF-01 · Unpaged load of up to 10 000 files, all rendered at once · **Critical** · Defect

- **Where:**
  - [filesystem.service.ts:148](./src/app/core/services/filesystem.service.ts): `limit: 10000`.
  - [StorageStatsPlugin.java:373-406, 428-540](./android/app/src/main/java/io/ionic/starter/StorageStatsPlugin.java): builds one `JSONArray` of every row.
  - [category-detail.page.html:150-189](./src/app/category-detail/category-detail.page.html): `*ngFor` over all of `filteredFiles()` with no virtualisation.
- **Current implementation:** the native side serialises the whole collection into one bridge message. JS maps it all, sorts a copy, and renders every row as `ion-item-sliding`, `ion-item` and `ion-img`.
- **Problem:** cost is linear in library size in five places: native cursor and JSON, bridge transfer and parse, `processedFiles` mapping, sort, and DOM nodes (~10-15 elements per row).
- **Impact:** a library of 10 000 photos gives multi-second loads, a large bridge payload (hundreds of kB to MB), thousands of Ionic web components and janky scrolling. Libraries over 10 000 are silently truncated; the page never says so. Low-end devices are at risk of an ANR on the main thread during parse and render.
- **Recommendation:**
  1. Native paging: `getFilesByCategory({category, offset, limit: 100-200, sort, direction, query})`. Sorting happens in MediaStore (`ORDER BY`) so JS never sorts.
  2. Use virtualisation: Angular CDK `cdk-virtual-scroll-viewport` (new dependency `@angular/cdk`) with fixed-height rows (the list rows are a fixed 72 px, `category-detail.page.scss:458`). `ion-infinite-scroll` is a smaller first step but does not bound DOM size.
  3. Return `hasMore` and a total count (a cheap `COUNT` query).
  4. Show "showing N of M" so truncation is never silent.
- **Dependencies/Risks:** the native contract changes (version it with the TS interface, ARCH-05). Selection of "all" must work over a paged data set (select by query or id set).
- **Verification:** seed 20 000 media rows on an emulator. Targets: first paint under 500 ms, scroll at 60 fps (Android Studio profiler or `adb shell dumpsys gfxinfo`), DOM node count under about 300 (Chrome DevTools remote inspection).

## PERF-02 · Entrance-animation delay scales with list index; rows past ~100 stay invisible for seconds · **High** · Defect

- **Where:** [category-detail.page.html:152](./src/app/category-detail/category-detail.page.html) `[style.animation-delay.s]="i * 0.03"`; [category-detail.page.scss:450-453](./src/app/category-detail/category-detail.page.scss) `animation-fill-mode: both` with `slideInLeft` starting at `opacity: 0` (lines ~594-602).
- **Current implementation:** every row is delayed `index × 30 ms`, and `fill-mode: both` keeps rows at `opacity: 0` until their delay passes.
- **Problem:** row 1 000 appears 30 s after render; row 10 000 after 5 minutes. Each row also keeps a running or pending CSS animation.
- **Impact:** the user scrolls and sees blank space. Newly rendered items after sort or reload re-trigger the whole cascade. Also a UI/UX issue (UI-04).
- **Recommendation:** remove the per-index delay, or cap it (for example `min(i, 12) * 30ms`) and animate only the first screenful. With virtual scrolling, drop the per-row animation entirely. Respect `prefers-reduced-motion` (UI-05).
- **Verification:** with 500 items the last visible row is visible immediately. A visual regression test.

## PERF-03 · "Thumbnails" are full-size originals; no cache or size control · **High** · Defect (decode cost = Risk until profiled)

- **Where:**
  - [StorageStatsPlugin.java:503-507](./android/app/src/main/java/io/ionic/starter/StorageStatsPlugin.java): `thumbnailUri` is just the item's own content URI.
  - [category-detail.page.ts:239-248](./src/app/category-detail/category-detail.page.ts): converted with `Capacitor.convertFileSrc`.
  - [category-detail.page.html:155, 184](./src/app/category-detail/category-detail.page.html): `ion-img`.
- **Current implementation:** the WebView downloads and decodes the original image (often 3-12 MP, 2-8 MB) for each 40-56 px thumbnail. Videos get no thumbnail (the URI is deleted at line 244).
- **Problem:**
  - No downscaling, no explicit cache policy and no concurrency limit.
  - `ion-img` lazy-loads via IntersectionObserver, which helps, but the decoded bitmaps of a fast scroll still add up.
  - Videos show an icon only.
- **Impact:** high memory and CPU and battery drain while scrolling image folders. Possible WebView out-of-memory or renderer restarts on low-RAM devices (Risk, needs device profiling).
- **Recommendation:**
  - Generate real thumbnails natively: `ContentResolver.loadThumbnail(uri, Size(192,192), null)` on API 29+, `MediaStore.Images.Thumbnails` or `ThumbnailUtils` below.
  - Serve them through a small bounded LRU disk and memory cache, and expose them as `thumbnailUri` (cache-dir files via `convertFileSrc`).
  - Use the same API for video frames, and request thumbnails lazily for visible rows only.
- **Dependencies/Risks:** a native work queue (bounded thread pool, not the single plugin thread, NAT-03). Cache invalidation on rename and delete.
- **Verification:** a heap profile while scrolling a 5 000-image folder: peak WebView memory and GC count before and after.

## PERF-04 · Verbose logging of full payloads on hot paths · **Medium** · Defect

- **Where:**
  - [filesystem.service.ts:131-150](./src/app/core/services/filesystem.service.ts): `console.log('Native plugin result:', result)` logs the entire 10 000-item result.
  - [category-detail.page.ts:217-269](./src/app/category-detail/category-detail.page.ts): first/last file and totals.
  - [filesystem.service.ts:107-109](./src/app/core/services/filesystem.service.ts): the folder listing.
  - [theme.service.ts:25, 100-135](./src/app/core/services/theme.service.ts): ~8 logs per theme apply.
  - [explorer.effects.ts:51-87](./src/app/file-explorer/store/explorer.effects.ts); [app.component.ts:69](./src/app/app.component.ts).
  - Native: `StorageStatsPlugin.java:377, 391-393, 431`; `SafFileOpsPlugin.kt:244, 248, 277, 292`.
- **Problem:** Capacitor forwards `console.*` to logcat. Serialising a 10 000-element array to a string per call is expensive. Logs also expose file names and paths (SEC-06).
- **Impact:** extra load time (milliseconds to seconds on large sets), noisy logs, and a privacy exposure.
- **Recommendation:** a `LoggerService` with levels, a no-op below `warn` in production (`environment.production`), and no payload dumps. Strip `console.log` in release (the esbuild `drop` option via a custom builder, or an ESLint `no-console` rule enforced in CI). The RELEASE_CHECKLIST already says "No `console.log()`". Remove native `Log.d` of paths and URIs or gate them on `BuildConfig.DEBUG`.
- **Verification:** `adb logcat` shows no file names during a normal session. Lint fails on `console.log`.

## PERF-05 · Dashboard loads stats twice at start and has uncancelled timers · **Medium** · Defect

- **Where:** [dashboard.page.ts:109-125, 131-148, 150-197, 209-221](./src/app/dashboard/dashboard.page.ts).
- **Current implementation:**
  - `ngOnInit` calls `loadStats()` (line 111) and `ionViewDidEnter` calls it again (line 124), so the first visit issues two full MediaStore scans plus two `getLargestFiles` queries.
  - `App.addListener('appStateChange')` also reloads on every resume (140-144).
  - A 5-second safety `setTimeout` (114-120) is never cleared.
  - `setTimeout(..., 100)` (177) and `(..., 500)` (215) are fire-and-forget.
  - Overlapping calls are not serialised or cancelled, so a slow earlier response can overwrite a newer one.
  - The listener is assigned after an async `addListener` resolves (145-147). If the page is destroyed first, the handle is never removed (leak).
- **Impact:** double native work on every cold start. The 5-second timeout can show an error while a legitimate, slower scan is still running. A stale response can overwrite fresh state. The same observation is in CODE_REVIEW section 4.
- **Recommendation:**
  - One `refresh()` guarded by an in-flight token (`latest-wins`). If the data was loaded less than N seconds ago, skip it.
  - Skip the duplicate first load (`ionViewDidEnter` only after the first).
  - Clear timers in `ngOnDestroy`, or use `AbortController`/RxJS `switchMap`.
  - Make listener registration race-safe (store the promise and remove after it resolves).
  - Drop the 5 s timeout, or make it a "taking longer than usual" hint.
- **Verification:** a unit test asserts one native call per visit. Fake timers prove no pending timers after destroy.

## PERF-06 · Native statistics repeat full MediaStore scans on the plugin thread · **Medium** · Architecture

- **Where:** [StorageStatsPlugin.java:44-114](./android/app/src/main/java/io/ionic/starter/StorageStatsPlugin.java); [StorageStatsPlugin.java:132-191](./android/app/src/main/java/io/ionic/starter/StorageStatsPlugin.java).
- **Current implementation:** `getStatistics` iterates every row of four collections (images, videos, audio, downloads) to sum `SIZE` and count. `getLargestFiles` then runs four more sorted queries (capped at 50 rows each, then merged). The dashboard issues them back-to-back.
- **Problem:** the aggregation happens row by row in Java. `MediaStore` does not support `SUM` aggregation through `ContentResolver.query`, so a full cursor pass is the only exact way to get the size. The count can use `cursor.getCount()` without iterating. The result is not cached.
- **Impact:** hundreds of ms to seconds on large libraries, and the serial plugin thread (NAT-03) is blocked meanwhile.
- **Recommendation:**
  - Cache stats in memory with a short TTL, and invalidate on a MediaStore `ContentObserver` event or after a mutation.
  - Run the four collections in parallel on a worker pool.
  - Measure first; if acceptable, leave as is.
- **Verification:** a trace of `getStatistics` duration on a 20 000-item library (log timestamps).

## PERF-07 · Sorting, mapping and formatting on the full list in JS · **Medium** · Architecture

- **Where:** [category-detail.page.ts:114-136, 239-258](./src/app/category-detail/category-detail.page.ts).
- **Current implementation:**
  - `filteredFiles` copies and re-sorts the entire array on every sort change and every `files` update. `localeCompare` on 10 000 names is relatively slow.
  - `selectedFiles` re-filters the whole array whenever selection changes (109-111).
  - `totalSize` reduces the whole array.
  - The map step mutates server objects, adding `formattedSize/Date/Duration` and `iconName` strings for every row.
- **Impact:** a tap on a checkbox in a 10 000-item list recomputes `selectedFiles` in O(n). Sorting by name costs about n log n locale comparisons per change.
- **Recommendation:** resolved by PERF-01 (sorting and paging native-side). Until then, use an `Intl.Collator` instance (much faster than `localeCompare`) and a `Map<id, file>` for selection lookup. Format via pipes (ARCH-06) so only visible rows are formatted.
- **Verification:** a micro-benchmark with 10 000 items. A selection toggle takes under 5 ms.

## PERF-08 · No request cancellation or ordering for page loads and refreshes · **Medium** · Defect

- **Where:** [category-detail.page.ts:212-277, 279-293](./src/app/category-detail/category-detail.page.ts); [dashboard.page.ts:150-231](./src/app/dashboard/dashboard.page.ts).
- **Problem:** `loadFiles()` can be triggered by the retry button, pull-to-refresh, the post-operation reload and the permission callback. There is no in-flight guard, so out-of-order completions can overwrite newer data. Navigating away does not cancel anything (native calls cannot be cancelled today, NAT-03). `handleRefresh` completes the refresher only after the work finishes, but `event.target.complete()` is skipped if `loadFiles` throws before `finally` (it does not throw today, because the method catches everything).
- **Recommendation:** a `latest-wins` loader (a monotonically increasing request id, or RxJS `switchMap`). Add native `cancelOperation` for long-running calls (NAT-03). Cancel on destroy.
- **Verification:** a test with two overlapping loads asserts that the second result wins.

## PERF-09 · Bundle and style weight · **Medium** · Defect (measured)

- **Evidence:** `main` is 924 kB raw. Component styles exceed the 8 kB warning budget: dashboard 15.07 kB and category-detail 13.01 kB. Both pages declare several large `@keyframes` blocks, repeated shimmer blocks and per-state animations.
- **Cause:**
  - All Ionic components are imported through the `@ionic/angular` barrel. Commit `6bdd7c3` reverted the earlier `@ionic/angular/standalone` imports, so the whole Ionic component set is bundled into `main`, along with the NgRx store, effects and devtools that no route uses (ARCH-04).
  - Duplicated skeleton and animation CSS between the two pages.
- **Recommendation:**
  - Re-evaluate the standalone imports (`@ionic/angular/standalone`). CODE_REVIEW suggests measuring the impact first, so compare bundle sizes. Overlay controllers then must also come from the standalone entry (see the repository's recorded convention), and icons must be registered explicitly (already done in `icons.ts`).
  - Remove the dormant NgRx providers.
  - Move shared skeleton, shimmer and state styles into a global partial.
  - Stop the infinite shimmer and float animations when `prefers-reduced-motion` is set.
- **Verification:** `ng build` budgets with no warnings. Compare the `main` size before and after.

## PERF-10 · Change detection and zone settings · **Optional**

- **Where:** every component uses `ChangeDetectionStrategy.Eager`; [main.ts:21](./src/main.ts) uses `provideZoneChangeDetection()`; the lint rule `prefer-on-push-component-change-detection` is off ([eslint.config.js](./eslint.config.js)).
- **Observation:** the pages are already signal-driven. `OnPush` is therefore low-risk. Zoneless operation (Angular 22) would remove the zone.js and polyfill weight (polyfills chunk is 34 kB raw). Zone-dependent code includes Ionic overlays, `setTimeout` usage and Capacitor promises. Do this only after PERF-01 and ARCH-02, and verify with the test suite.
- **Verification:** the build size drops. All tests pass with `provideZonelessChangeDetection`.

## PERF-11 · Lists with repeated `*ngFor` over derived arrays and string-concatenated icon names · **Low** · Defect

- **Where:** [dashboard.page.html:121-154](./src/app/dashboard/dashboard.page.html): three `*ngFor` loops over `categories()`. `categories()` and `recommendations()` rebuild gradients and objects on each stats change (cheap). The `getCategoryPercentage` method is called per template pass.
- **Recommendation:** make a per-category view-model computed signal once. Low priority, because the lists have four items.

## Memory and async risk summary

| Risk | Source | Priority |
|---|---|---|
| Unbounded `JSONArray` and JS array for 10 000 files | PERF-01 | Critical |
| Full-size image decode for thumbnails | PERF-03 | High (verify) |
| Native copy buffers: 64 KB, streamed | `copyAndDigest`; fine | n/a |
| `copyTo` in `copyDocument` streams with the default 8 KB buffer; fine | `SafFileOpsPlugin.kt:355-359` | n/a |
| Leaked `appStateChange` listener if destroyed early | PERF-05 | Low |
| No cancellation of in-flight native work | PERF-08, NAT-03 | Medium |

## Cache and duplicate request summary

- Permission is checked on every `getFilesByCategory` ([filesystem.service.ts:135](./src/app/core/services/filesystem.service.ts)) and again in the page (`category-detail.page.ts:179`) and in `loadFiles` paths. That is two native round trips before the actual query. Centralise in `StorageAccessService` (ARCH-08).
- Stats and largest-file lists are not cached across navigation. Returning from a category page re-runs both because of `ionViewDidEnter` (PERF-05).
- Sorting is recomputed on every change, not memoised per key (PERF-07).
