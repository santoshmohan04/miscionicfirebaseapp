# Architecture Audit

**Repository:** `miscionicfirebaseapp` · **Branch:** `app-angular-upgrade` · **Date:** 2026-12-16
**Scope:** read-only static audit of `src/`, `saf-file-ops/`, `android/`, build/CI config. No source was modified.
**Companion documents:** [PERFORMANCE_AUDIT.md](./PERFORMANCE_AUDIT.md) · [SECURITY_AUDIT.md](./SECURITY_AUDIT.md) · [UI_UX_AUDIT.md](./UI_UX_AUDIT.md) · [TESTING_AUDIT.md](./TESTING_AUDIT.md) · [PRODUCTION_READINESS_REPORT.md](./PRODUCTION_READINESS_REPORT.md)

## How to read this document

Every finding has an ID, a **Type** and a **Priority**.

| Type | Meaning |
|---|---|
| **Defect** | Confirmed by code inspection and/or by running tests, lint or build. |
| **Architecture** | Structural improvement. Behaviour works today, but cost or risk grows without it. |
| **Risk** | Plausible problem that needs device or runtime verification. Not asserted as a bug. |
| **Optional** | Nice to have. |

Evidence methods used:
- Static reading of all application, plugin and Android sources.
- `ng test` on Node 24.15.0 (the machine default, 24.11.1, is rejected by the Angular CLI).
- `ng lint`, `ng build --configuration production` and `npm audit`.
- Inspection of Capacitor 8.5.0 sources in `node_modules`.
- **Not performed:** an Android build or device run. This machine has no JDK or Android SDK. Every Android behaviour claim is static unless noted.

---

## 1. Current architecture (as found)

```
Dashboard page ──► StorageStats (Java, MediaStore)         ← getStatistics / getLargestFiles / permission
Category page  ──► FilesystemService ─► StorageStats        ← getFilesByCategory / openFile / shareFiles
               └─► SafFileOps (Kotlin) directly              ← renameMedia / deleteMedia / transferMedia / pickRoot / listFolder

[NOT ROUTED] NgRx explorer store/effects ─► LocalFilesService ─► FilesystemService ─► SafFileOps (SAF tree ops)
```

- **Routes:** only `dashboard` and `category/:type` ([app.routes.ts:3-17](./src/app/app.routes.ts)).
- **Registered but unreachable:** the NgRx explorer store and effects, registered at root in [main.ts:23-30](./src/main.ts).
- **Two native plugins:**
  - `StorageStats` in the app module, Java, MediaStore. Registered in [MainActivity.java:10](./android/app/src/main/java/io/ionic/starter/MainActivity.java).
  - `SafFileOps` in the local package `saf-file-ops`, Kotlin, SAF plus raw-path MediaStore operations.

---

## 2. Findings: file-management architecture

### ARCH-01 · Two parallel, incompatible file-management stacks · **High** · Architecture
- **Where:**
  - Stack A: [category-detail.page.ts:212-569](./src/app/category-detail/category-detail.page.ts), [filesystem.service.ts:127-157](./src/app/core/services/filesystem.service.ts), `MediaFileOperations.kt`.
  - Stack B: [explorer.effects.ts:32-174](./src/app/file-explorer/store/explorer.effects.ts), [local-files.service.ts](./src/app/core/services/local-files.service.ts), [filesystem.service.ts:105-125, 230-257](./src/app/core/services/filesystem.service.ts), `SafFileOpsPlugin.kt:77-183`.
- **Current implementation:**
  - A identifies files by MediaStore `content://media/...` URI plus numeric id. Its operations are hardened: name validation, SHA-256 verification, temp-file and backup swap, source-changed checks (`MediaFileOperations.kt:46-124`).
  - B identifies files by SAF tree/document URI. Its operations (`copyDocument`, `deleteItems`, `moveItems`) have no name validation, no atomic replace and no per-item result.
- **Problem:** two identity models, two safety levels, two sets of models and two UI/state flows. B is unreachable from any route.
- **Impact:** every bug fix or feature must be made twice. B's weaker operations would silently be the "default" if anyone wires the explorer up. The registered NgRx store, effects and devtools add runtime and bundle cost for nothing.
- **Recommendation:** adopt one architecture, described in section 6.
  1. Define a `FileRepository` port with two adapters: `MediaStoreAdapter` (category browsing) and `SafAdapter` (folder browsing, only if the product wants folder browsing).
  2. Route all mutations through the hardened pipeline.
  3. Decide explicitly (product decision) whether the explorer is shipping. If not, delete Stack B (see DEAD-01).
- **Dependencies/Risks:** needs a product decision. Removing Stack B must remove the SAF methods from `definitions.ts` and the Kotlin plugin together, or the plugin keeps carrying dead native surface.
- **Verification:** after consolidation, grep shows a single file model type. Unit tests for the repository run against fake adapters. A device smoke test of rename, copy, move, delete and share per category.

### ARCH-02 · Components call native plugins directly · **High** · Architecture (root cause of 7 failing tests)
- **Where:**
  - [category-detail.page.ts:38-39](./src/app/category-detail/category-detail.page.ts) imports `StorageStats` and `SafFileOps`.
  - Direct calls at lines 179, 198, 386 (`(StorageStats as any).openFile`), 410, 457, 487, 522, 527, 544.
  - [dashboard.page.ts:158, 171, 212, 225](./src/app/dashboard/dashboard.page.ts).
  - [app.component.ts:107, 149, 163](./src/app/app.component.ts).
- **Current implementation:** pages import the Capacitor plugin proxies (`registerPlugin`) and call them inline.
- **Problem:** the proxies cannot be spied on. `spyOn(SafFileOps, 'x')` does not intercept the call (see TEST-01). Pages cannot be unit-tested without a device. Native error strings are interpreted in UI code (`category-detail.page.ts:524` compares to `'Picker cancelled'`).
- **Impact:** 7 of 22 unit tests currently fail. Several that "pass" are vacuous (TEST-02). Behaviour such as file operations cannot be regression-tested.
- **Recommendation:**
  - Create injectable gateways, `StorageStatsGateway` and `SafFileOpsGateway`, behind `InjectionToken`s.
  - Pages depend only on a feature facade (ARCH-03). Gateways are the only code that imports `registerPlugin` results.
  - Translate native errors into typed errors (`PickerCancelled`, `PermissionDenied`, `NotFound`, `Conflict`) at the gateway. `StorageAccessError` already exists at `filesystem.service.ts:11-20` and can be generalised.
  - Add `openFile` to the `StorageStatsPlugin` interface (NAT-12).
- **Dependencies/Risks:** low. Mechanical refactor. Do it before any other change so behaviour is covered by tests first.
- **Verification:** the 7 failing tests pass using fake gateways. `grep -r "from 'saf-file-ops'\|plugins/storage-stats" src/app` returns only gateway files.

### ARCH-03 · `CategoryDetailPage` is a 599-line god component · **Medium** · Architecture
- **Where:** [category-detail.page.ts](./src/app/category-detail/category-detail.page.ts).
- **Current implementation:** one class owns permission flow (177-210), loading and mapping (212-277), sorting (114-132), selection (300-325), formatting (327-372), four mutating operations with dialogs (427-569), and sharing and opening (378-425).
- **Problem:** UI, orchestration and native I/O are interleaved. Each operation repeats the same busy-flag, partial-failure and reload logic (`operationBusy`, `attempted`, `completed`, `finally loadFiles()`).
- **Impact:** hard to test, and hard to add a feature such as search, cancel or progress without more duplication.
- **Recommendation:** extract a `CategoryFilesStore`. Use a plain signal service, or `@ngrx/signals` if a store library is wanted; see ARCH-04. It owns files, selection, sort, busy, the operation runner and typed errors. The page becomes presentational. Extract `FileListItem`, `FileGridItem` and `SelectionToolbar` components.
- **Dependencies/Risks:** requires ARCH-02 first.
- **Verification:** store unit tests cover each operation's partial failure. The page spec only covers rendering.

### ARCH-04 · Unclear split between signals and NgRx · **Medium** · Architecture
- **Where:** [main.ts:23-30](./src/main.ts); pages use only signals (`category-detail.page.ts:96-111`, `dashboard.page.ts:76-80`).
- **Current implementation:** NgRx `provideStore`, `provideEffects` and `provideStoreDevtools` are registered globally for the dormant explorer. All live state uses component signals. `@ngrx/router-store` is installed but never provided.
- **Problem:** two state paradigms in one app, only one of them live. The NgRx pipeline has no consumer (`ExplorerFacade` is never injected). Its effects contain unfinished logic (see DEAD-01 and ARCH-10).
- **Impact:** extra initial-bundle weight and startup work. A false impression that NgRx owns file state.
- **Recommendation:**
  - Rule: signals (service-scoped signal stores) own feature and page state.
  - Keep NgRx only if the explorer ships and genuinely needs cross-page, time-travel or effect orchestration. For an app this size it does not.
  - If NgRx is removed, drop `@ngrx/store`, `@ngrx/effects`, `@ngrx/store-devtools` and `@ngrx/router-store`.
- **Dependencies/Risks:** depends on the ARCH-01 product decision.
- **Verification:** the production build's initial size decreases. The app still starts and navigates.

### ARCH-05 · Duplicate models and four category vocabularies · **Medium** · Defect (inconsistency)
- **Where:**
  - Duplicate file models: `FileItem` in [explorer-model.ts:21](./src/app/file-explorer/models/explorer-model.ts) vs a private `FileItem` in [category-detail.page.ts:41](./src/app/category-detail/category-detail.page.ts) vs `FileInfo` in [storage-stats.ts:3](./src/app/plugins/storage-stats.ts).
  - Duplicate root models: `SafRoot` in [filesystem.service.ts:6](./src/app/core/services/filesystem.service.ts) vs `SafRoot` in `saf-file-ops/src/definitions.ts:15`.
  - `any` leaks: `filesystem.service.ts:111, 127, 164`; `dashboard.page.ts:76-77`; `category-detail.page.ts:279`.
  - Category vocabularies:
    - UI constants: `pictures/audio/video/documents/zip/apps` ([file-categories.ts](./src/app/shared/constants/file-categories.ts), `FileCategory` type).
    - Routes and native: `images/videos/audio/downloads` (`dashboard.page.ts:267-294`, native `getCategoryContentUri`).
    - Per-file native `category`: `image/video/audio/document` (`StorageStatsPlugin.java:150-160`).
    - A mapping table at `filesystem.service.ts:24-36` that maps `zip` and `apps` to `downloads`.
- **Problem:** the same concept has several shapes and spellings. The dashboard fallback route `'/explorer'` (`dashboard.page.ts:422`) does not exist.
- **Impact:** type safety is lost. `zip` and `apps` return the whole Downloads collection, not zip files or apps. Dashboard "Downloads" is fed by `documentsSize` (`dashboard.page.ts:290`).
- **Recommendation:** one `core/models` module with `MediaCategory = 'images'|'videos'|'audio'|'downloads'` (extend only when native supports more), one `StorageFile` type and one `SafRoot` re-exported from the plugin package. Remove the mapping table. Type the stats and largest-file payloads. Rename the native `documents*` stats fields to `downloads*`, or implement a real Documents query.
- **Dependencies/Risks:** native contract change (NAT items) must be versioned together with the TS interface.
- **Verification:** `strict` compile has no `any` in services. A contract test compares TS interfaces to native JSON keys.

### ARCH-06 · Duplicate utilities · **Low** · Architecture
- **Where:**
  - Byte formatting: [category-detail.page.ts:327](./src/app/category-detail/category-detail.page.ts), [dashboard.page.ts:233](./src/app/dashboard/dashboard.page.ts), [filesystem.service.ts:189](./src/app/core/services/filesystem.service.ts).
  - Icon and type detection: `category-detail.page.ts:364`, `filesystem.service.ts:204`, `dashboard.page.ts:398`.
  - Icon registration in two places: [icons.ts](./src/app/icons.ts) and `dashboard.page.ts:89-106`.
- **Recommendation:** shared pure functions (or pipes: `fileSize`, `relativeDate`, `duration`) with unit tests. Pipes also make templates cheaper than the current precomputed-fields hack (PERF-07).
- **Verification:** one implementation. Tests for edge cases: 0 bytes, negative values, > TB, invalid dates.

### ARCH-07 · Route parameter is not validated; no fallback route · **Medium** · Defect
- **Where:** [app.routes.ts:13-16](./src/app/app.routes.ts); [category-detail.page.ts:159-175](./src/app/category-detail/category-detail.page.ts).
- **Current implementation:** `category/:type` accepts any string. An unknown value leaves name and icon empty and still queries native. There is no `**` route.
- **Impact:** a blank header and a generic "Failed to query files" error. This matches the open item in CODE_REVIEW.md section 6.
- **Recommendation:** a `canMatch` guard or resolver validates `type` against the `MediaCategory` list and redirects to the dashboard or a not-found state. Add a `**` redirect.
- **Verification:** router tests for valid, invalid and missing types.

### ARCH-08 · Permission handling is scattered and partly wrong · **Medium** · Defect
- **Where:**
  - [app.component.ts:105-202](./src/app/app.component.ts): a full permission flow that is never invoked.
  - [storage-permission.service.ts](./src/app/core/services/storage-permission.service.ts): never injected; uses `@capacitor/filesystem`, which only manages legacy READ/WRITE_EXTERNAL_STORAGE.
  - [dashboard.page.ts:156-169, 209-221](./src/app/dashboard/dashboard.page.ts), [category-detail.page.ts:177-210](./src/app/category-detail/category-detail.page.ts), [filesystem.service.ts:135-145](./src/app/core/services/filesystem.service.ts): three more independent check/request paths.
- **Problem:** the real source of truth is `StorageStats.checkStoragePermission`, which maps to `isExternalStorageManager()` on Android 11+ (`StorageStatsPlugin.java:240-257`). The Filesystem-based service reports the wrong permission on API 30+. Each page re-implements its own timers (`setTimeout(..., 500)` at `category-detail.page.ts:200`, `dashboard.page.ts:215`) instead of reacting to the app-resume event.
- **Impact:** inconsistent behaviour after returning from Settings. Dead code with misleading semantics.
- **Recommendation:** a single `StorageAccessService` exposing `state: Signal<'unknown'|'granted'|'denied'>`, `request()` and an `App.appStateChange` refresh. Pages read the signal. Delete `StoragePermissionService` and the dead `AppComponent` block.
- **Dependencies/Risks:** NAT-09 (permission model decision) first.
- **Verification:** unit tests with a fake gateway. A device test: deny, grant in Settings, return to the app, and the UI updates without manual refresh.

### ARCH-09 · `FilesystemService` mixes responsibilities · **Low** · Architecture
- **Where:** [filesystem.service.ts](./src/app/core/services/filesystem.service.ts) (258 lines).
- **Current implementation:** plugin facade, root persistence, category mapping, MIME and type detection, size formatting, explorer-model mapping, SAF mutations.
- **Recommendation:** split along ARCH-01 (repository and adapters) and ARCH-06 (formatters). Keep `StorageAccessError` as the error base.

### ARCH-10 · Latent defects in the dormant NgRx pipeline · **Low** · Defect (only matters if explorer is kept)
- **Where:** [explorer.effects.ts](./src/app/file-explorer/store/explorer.effects.ts); [local-files.service.ts:160-181](./src/app/core/services/local-files.service.ts).
- **Details:**
  - `paste$` returns `of()` (`EMPTY`) when the clipboard is empty (line 160). That is fine, but `fileOpSuccess` triggers no reload (reducer line 186), so the list is stale after delete or paste.
  - `openFolderByPath` derives the folder name from the URI with `path.split('/').pop()` (line 174), giving encoded URI fragments as breadcrumbs.
  - Effects catch errors and drop them (`catchError(() => of(loadFolderFailure()))` at lines 39, 91, 106, 131). The user is never told why a load failed.
  - Verbose `console.log` in effects (lines 51-66, 82-87).
- **Recommendation:** if Stack B is kept, fix these as part of ARCH-01. If it is removed, they disappear.

### ARCH-11 · DI and service-lifetime review · **Low** · Architecture
- **Observations:**
  - Services are `providedIn: 'root'`. That is appropriate.
  - Mixed injection styles: constructor injection in pages and `inject()` in effects and facade. The lint rule `prefer-inject` is disabled in [eslint.config.js](./eslint.config.js).
  - `ThemeService` constructs an `effect()` and does async init in its constructor (`theme.service.ts:21-34`). Other services are pure.
  - `LocalFilesService` is a mutable singleton with `isPickerOpen` and `pathStack` (lines 12-14) that can desynchronise from NgRx `currentPath`. This matches the repository's recorded design: LocalFilesService owns the navigation stack.
- **Recommendation:** standardise on `inject()`. Move initialisation to `provideAppInitializer`. Avoid process-global mutable flags.

---

## 3. Findings: native Android and Capacitor

### NAT-01 · Android toolchain does not meet the Capacitor 8 requirements · **High** · Defect (configuration), build outcome = Risk
- **Where:**
  - [variables.gradle:3-4, 6, 8-18](./android/variables.gradle): compile/target SDK 35, Kotlin 2.0.21, androidx activity 1.8.0, appcompat 1.6.1, core 1.12.0, fragment 1.6.2, webkit 1.9.0, Cordova 10.1.1.
  - [android/build.gradle:10-11](./android/build.gradle): AGP 8.6.1.
  - [gradle-wrapper.properties](./android/gradle/wrapper/gradle-wrapper.properties): Gradle 8.7.
  - Contrast: `node_modules/@capacitor/android/capacitor/build.gradle` uses AGP 8.13.0 in its `buildscript`. It defaults to compileSdk and targetSdk 36 and to androidx activity 1.11.0, core 1.17.0, fragment 1.8.9, webkit 1.14.0 and Cordova 14.0.1. The local plugin [build.gradle:9, 15](./saf-file-ops/android/build.gradle) declares Kotlin 2.1.0 and AGP 8.13.0.
- **Problem:**
  - The app pins older versions than Capacitor 8 and its own plugin expect.
  - The `buildscript` AGP versions differ between the app (8.6.1) and the library modules (8.13.0).
  - AGP 8.13 needs Gradle >= 8.13, but the wrapper is 8.7.
  - CODE_REVIEW.md already lists this as outstanding (Capacitor upgrade guide: SDK 36, AGP 8.13.0, Gradle 8.14.3, Kotlin 2.2.20).
- **Impact:** the Android build may fail, or resolve to an unintended AGP/Kotlin. It also leaves the app on stale androidx libraries. Not verified: no JDK or Android SDK is available on this machine, and no Android build has ever been recorded in the repo.
- **Recommendation:**
  - Run `npx cap migrate` (or apply the 8.0 upgrade guide manually).
  - Set compile/target SDK 36, AGP 8.13.0, Gradle 8.14.3, Kotlin 2.2.20.
  - Remove the plugin's own `buildscript` AGP/Kotlin pins (library modules should inherit from the root project).
  - Remove the androidx overrides so Capacitor defaults apply.
- **Dependencies/Risks:** target SDK 36 behaviour changes (edge-to-edge enforcement, predictive back) need UI testing (UI-09).
- **Verification:** `./gradlew assembleDebug assembleRelease bundleRelease lint` in CI. Run on an API 36 emulator.

### NAT-02 · Native query failures are swallowed and reported as empty results · **High** · Defect
- **Where:**
  - [StorageStatsPlugin.java:107-109](./android/app/src/main/java/io/ionic/starter/StorageStatsPlugin.java) (`getCategorySizeAndCount` returns size 0 and count 0).
  - Lines 126-128 (`getCategorySize`).
  - Lines 233-236 (`addFilesFromUri`).
  - Lines 533-536 (`queryMediaFiles` returns an empty array).
  - Per-row errors are skipped silently at 168-170 and 523-527.
- **Impact:** a `SecurityException` or query error shows as "No Images" (empty state) or as a 0-byte category on the dashboard. The UI-level error and retry states added in the last commit are only reachable when the whole plugin call rejects, which this code prevents. CODE_REVIEW.md lists this as still outstanding for native helpers.
- **Recommendation:** let query exceptions propagate to `call.reject(code, message)` with a stable error code. Keep per-row skipping, but count skipped rows and return `skipped` in the payload.
- **Dependencies/Risks:** the UI must handle the new error codes (ARCH-02 typed errors).
- **Verification:** an instrumented test with a revoked permission expects rejection. A UI test shows the retryable error state.

### NAT-03 · All plugin methods run on one serial thread; heavy operations block everything · **High** · Defect (confirmed from Capacitor source; severity depends on file sizes)
- **Where:**
  - `node_modules/@capacitor/android/.../Bridge.java:138, 217, 854, 906`: a single `HandlerThread("CapacitorPlugins")`.
  - [MediaFileOperations.kt:70-71, 98-100](./saf-file-ops/android/src/main/java/com/mycompany/saffileops/MediaFileOperations.kt): a transfer reads the source three times (copy and digest, digest of the temp file, digest of the source again on move).
  - `scan()` blocks for up to 20 s (lines 220-226).
  - `getStatistics` (`StorageStatsPlugin.java:44-91`) scans four whole collections.
  - `SafFileOpsPlugin.kt:107-183` copies on the plugin thread.
- **Impact:** while a multi-GB video is being copied, every other plugin call queues behind it: permission checks, stats, listing, and a second operation's cancellation if one existed. There is no progress, no cancellation and no timeout. If the process is killed mid-transfer, `.file-manager-*.tmp` and `.backup` files are left in the destination.
- **Recommendation:**
  - Run heavy work on a dedicated bounded executor (or a Kotlin coroutine scope on `Dispatchers.IO`).
  - Resolve calls from that scope.
  - Add `startTransfer` returning an operation id.
  - Add progress events via `notifyListeners`, a `cancelOperation(id)` method, and cleanup of stale temp files on the next launch.
  - For very large files, consider a foreground service (Android 14+ requires a declared type).
  - Verify once and re-check by size and mtime rather than three full reads. Offer "fast" and "verified" modes.
- **Dependencies/Risks:** a new async contract on the TS side (PERF-08 cancellation).
- **Verification:** an instrumented test copies a 1 GB file while `checkStoragePermission` still answers within 100 ms. Kill the process mid-copy, restart, and confirm temp-file cleanup.

### NAT-04 · Scoped-storage design depends on raw paths and all-files access · **High** · Risk (requires device verification on API 29/30/33/34/35/36)
- **Where:** [MediaFileOperations.kt:126-151](./saf-file-ops/android/src/main/java/com/mycompany/saffileops/MediaFileOperations.kt), [AndroidManifest.xml:6, 52-58](./android/app/src/main/AndroidManifest.xml), [StorageStatsPlugin.java:199, 466, 548](./android/app/src/main/java/io/ionic/starter/StorageStatsPlugin.java).
- **Current implementation:**
  - Rename, delete and transfer resolve `MediaStore.MediaColumns.DATA` to a `java.io.File` and mutate it directly.
  - Write access is gated on `Environment.isExternalStorageManager()` for Android 11 and above only (line 132).
  - `requestLegacyExternalStorage` is declared, but it only has effect for apps targeting 29 or lower; this app targets 35.
- **Problem:**
  - `DATA` is deprecated and unreliable under scoped storage (null or inaccessible for some providers or volumes).
  - On Android 10 (API 29, minSdk is 24) there is no all-files permission and legacy storage is ignored, so raw-file writes to other apps' media cannot work, and the guard at line 132 does not apply.
  - On API 30+ everything depends on `MANAGE_EXTERNAL_STORAGE`, a restricted Play permission (see SEC-05).
- **Impact:** operations may fail or be impossible on a share of devices. Distribution can be rejected if the all-files declaration is not accepted.
- **Recommendation:** product decision first.
  - Option 1, keep all-files access. Then document it, raise minSdk to 30 (or disable mutations on API 24-29 with a clear message), and keep raw-path operations.
  - Option 2, MediaStore-native mutations. Use `MediaStore.createWriteRequest` and `createDeleteRequest` on API 30+ (system consent dialog), `ContentResolver.update` of `DISPLAY_NAME` for rename, and SAF for arbitrary folders.
  - Option 2 removes the need for `MANAGE_EXTERNAL_STORAGE` for media files. It does not replace all-files access if free folder browsing is a feature.
- **Dependencies/Risks:** option 2 changes the UX (consent dialogs) and the native contract.
- **Verification:** a device matrix of emulators for API 29, 30, 33, 34, 35 and 36. Test rename, move, delete and share with the permission granted and denied.

### NAT-05 · Operation reported as failed after it succeeded (`scan` timeout) · **Medium** · Defect
- **Where:** [MediaFileOperations.kt:37, 43, 106, 220-226](./saf-file-ops/android/src/main/java/com/mycompany/saffileops/MediaFileOperations.kt).
- **Current implementation:** after `Files.move` or `delete`, `scan()` waits on a latch up to 20 s and throws if it times out.
- **Impact:** the file was already renamed, moved or deleted, but JS receives a rejection. In `deleteSelected` and `transferSelected` this stops the bulk loop ("Delete stopped", `category-detail.page.ts:497-501`) with the remaining files untouched. The scanner callback can also be delayed.
- **Recommendation:** treat the scan as best-effort. Log a warning and resolve success with `mediaRefreshPending: true`. Prefer `ContentResolver.delete` or `update` for MediaStore consistency where possible (NAT-04).
- **Verification:** a unit test with a scanner that never calls back expects success.

### NAT-06 · SAF folder operations lack validation and per-item results · **Medium** · Architecture (applies only if Stack B stays)
- **Where:** [SafFileOpsPlugin.kt:77-183, 342-375](./saf-file-ops/android/src/main/java/com/mycompany/saffileops/SafFileOpsPlugin.kt).
- **Problems:**
  - `name` is not validated (the Media path calls `validateName`; this path does not).
  - URIs are not checked for scheme, authority or tree-grant membership; `deleteItems` calls `delete()` on any document URI the app can access.
  - There is no per-item result. A failure at item N leaves items 1..N-1 processed and a generic rejection.
  - The provider silently renames duplicates (for example `a (1).jpg`).
  - `moveItems` deletes the source after a length-only comparison.
  - `listFolder` calls `DocumentFile.fromTreeUri` on child URIs, which should be verified on a device (the persisted-root URI is a tree URI; child document URIs are not).
- **Recommendation:** remove with Stack B, or reuse `validateName`, return `{ succeeded[], failed[] }`, and pre-check collisions.
- **Verification:** an instrumented test against `ExternalStorageProvider` or a fake `DocumentsProvider`.

### NAT-07 · Persistable URI grants accumulate and persisted-root storage can go stale · **Medium** · Defect (confirmed by inspection)
- **Where:** [SafFileOpsPlugin.kt:303-337 (pickRootResult), 241-298 (prefs)](./saf-file-ops/android/src/main/java/com/mycompany/saffileops/SafFileOpsPlugin.kt), [category-detail.page.ts:522](./src/app/category-detail/category-detail.page.ts).
- **Current implementation:** every `pickRoot` takes a persistable read and write grant (line 319) and never releases it. The category page calls `pickRoot` for every copy or move destination. Roots are stored in `SharedPreferences` (`saf_prefs`), independently of the actual grants.
- **Impact:** Android caps persisted grants (128, or 512 on newer releases) and silently evicts the oldest. `getPersistedRoot` can return a URI whose grant was revoked or evicted, and nothing validates it.
- **Recommendation:**
  - Do not persist one-shot destination picks. Add a `persist: boolean` option to `pickRoot` and default it to false.
  - Add `releaseRoot(uri)`.
  - Validate stored roots against `contentResolver.persistedUriPermissions` in `getPersistedRoot`.
- **Verification:** an instrumented test picks N destinations and asserts `persistedUriPermissions.size` stays bounded.

### NAT-08 · Permission model: unused, mismatched and policy-sensitive declarations · **Medium** · Architecture
- **Where:** [AndroidManifest.xml:47-58](./android/app/src/main/AndroidManifest.xml), [StorageStatsPlugin.java:31-38, 240-297](./android/app/src/main/java/io/ionic/starter/StorageStatsPlugin.java).
- **Observations:**
  - `READ_MEDIA_AUDIO/VIDEO/IMAGES` are declared but never requested at runtime. The only runtime permission for API 33+ is `MANAGE_EXTERNAL_STORAGE` via Settings.
  - For API <=29, only the `storage` alias (READ+WRITE_EXTERNAL_STORAGE) is requested.
  - `checkStoragePermission` returns `granted=true` on API 30-32 only if all-files access is granted, and on API <=29 only if READ is granted. WRITE is not checked.
  - No handling of Android 14 partial photo access (`READ_MEDIA_VISUAL_USER_SELECTED`).
- **Impact:** the app cannot be used in read-only mode without all-files access, although media-only reading would be possible with READ_MEDIA_*. Declared-but-unused permissions can trigger Play review questions.
- **Recommendation:** decide the tiers:
  - read-only browsing: READ_MEDIA_* (or READ_EXTERNAL_STORAGE <=32);
  - mutations: MediaStore write/delete requests (NAT-04);
  - folder browsing: SAF.
  
  Request each at the point of need. Remove unused declarations.
- **Verification:** a device matrix with permissions toggled in Settings. A manifest lint check in CI.

### NAT-09 · Input handling in `StorageStats` · **Low** · Defect
- **Where:** [StorageStatsPlugin.java:373-406, 409, 439, 477-480](./android/app/src/main/java/io/ionic/starter/StorageStatsPlugin.java).
- **Problems:**
  - `limit` is not validated. A zero or negative value reaches `QUERY_ARG_LIMIT` or the `"LIMIT n"` sort suffix.
  - The category switch lower-cases (line 409) but the later comparisons use case-sensitive `equals` (439, 477, 480, 503, 555, 559), so `"Images"` is accepted but loses width, height and thumbnails.
  - The default limit is 10 000 (line 374).
  - `mimeType` passed to `openFile` and `shareFiles` is caller-supplied.
- **Recommendation:** normalise the category once, clamp `limit` to a range, add paging (`offset`, `limit`) (PERF-01).

### NAT-10 · Native contract typing gaps · **Low** · Defect
- **Where:** [storage-stats.ts:26-45](./src/app/plugins/storage-stats.ts), [category-detail.page.ts:386](./src/app/category-detail/category-detail.page.ts).
- **Problem:** `openFile` exists natively (`StorageStatsPlugin.java:299-331`) but not in the TS interface, so the page uses `(StorageStats as any).openFile`. `getPersistedRoot` resolves `{}` (via `call.resolve()` at `SafFileOpsPlugin.kt:257`) while the TS type promises `SafRoot | null`.
- **Recommendation:** add `openFile` to the interface, return an explicit `{ root: null }`, and add a typed contract test.

### NAT-11 · Plugin package hygiene · **Low** · Defect
- **Where:**
  - 10 Gradle cache files are tracked: `git ls-files saf-file-ops/android/.gradle`.
  - [saf-file-ops/package.json:8-17, 33-37](./saf-file-ops/package.json): `files` and `verify:ios`/`lint` reference `ios/`, `Package.swift` and a podspec that do not exist.
  - [saf-file-ops/android/build.gradle:35, 39-41](./saf-file-ops/android/build.gradle): `abortOnError = false`, deprecated `lintOptions`.
  - [capacitor.config.ts:7-11](./capacitor.config.ts): config for `SafPickerPlugin`, which does not exist.
  - [MainActivity.java:9-10](./android/app/src/main/java/io/ionic/starter/MainActivity.java): manual `registerPlugin` for a plugin that `cap sync` already lists in `capacitor.build.gradle`. This may register the plugin twice (Risk; verify in logcat).
- **Recommendation:** untrack `.gradle`, prune the iOS references (or add an iOS implementation if iOS is in scope), remove the stale config, and keep one registration mechanism.

### NAT-12 · Android project metadata inconsistencies · **Low** · Defect
- **Where:**
  - [strings.xml](./android/app/src/main/res/values/strings.xml): `app_name` is `miscionicfirestore`, while [capacitor.config.ts:5](./capacitor.config.ts) says `Miscioni File Manager` (the launcher label shows the former).
  - [AndroidManifest.xml:3](./android/app/src/main/AndroidManifest.xml): the `package` attribute alongside `namespace` in `app/build.gradle:4` is deprecated.
  - The sample tests (see TEST-07) target another package.
  - [src/index.html:6](./src/index.html): `<title>Ionic App</title>`.
- **Recommendation:** align the names. Remove the manifest `package` attribute.

---

## 4. Findings: unnecessary code (confirmed dead vs potentially planned)

Method: for each symbol, grep of `src/`, `android/`, `saf-file-ops/` and specs.

### DEAD-01 · Explorer feature is registered but unreachable · **Medium** · *Potentially planned*
- `ExplorerFacade` ([explorer.facade.ts](./src/app/file-explorer/store/explorer.facade.ts)) is never injected anywhere.
- `FileDetailsComponent` ([file-details.component.ts](./src/app/file-explorer/components/file-details/file-details.component.ts)) is never referenced.
- Because the facade is the only dispatcher, every action is unreachable at runtime. `playMedia` and `markItemAccessed` have no reducer or effect at all. `loadFilesSuccess`, `loadFilesFailure` and `clearSelection` ([explorer.actions.ts:26, 31, 52](./src/app/file-explorer/store/explorer.actions.ts)) have no handlers or dispatchers.
- TODO.md and CODE_REVIEW.md both describe the explorer as an incomplete or planned feature. Treat it as potentially planned: decide, do not silently delete (ARCH-01).
- **Dependent code that goes with it:** `LocalFilesService`, `FilesystemService` lines 38-125 and 159-178 and 225-257, `CATEGORY_ITEMS`, `STORAGE_ROOTS`, the SAF methods `deleteItems`, `copyItems`, `moveItems`, `persistRoot`, `getPersistedRoot` and `listFolder` (the last is also used by the category transfer flow; keep it or replace it).

### DEAD-02 · Confirmed dead code (safe to remove independent of the explorer decision) · **Low**
| Item | Location | Evidence |
|---|---|---|
| `AppComponent` permission flow (`checkAndRequestPermissions` plus 5 helpers) and the `Filesystem` and `StorageStats` imports | [app.component.ts:105-202](./src/app/app.component.ts) | No callers; line 45 comment says the flow moved to the dashboard |
| `StoragePermissionService` and its spec | [storage-permission.service.ts](./src/app/core/services/storage-permission.service.ts) | Only referenced by its own spec |
| `StorageStatsPlugin.getCategorySize` | [StorageStatsPlugin.java:116-130](./android/app/src/main/java/io/ionic/starter/StorageStatsPlugin.java) | Private, no callers |
| `FilesystemService.loadRecentMedia` | [filesystem.service.ts:225-228](./src/app/core/services/filesystem.service.ts) | Stub returning `[]`, no callers |
| `LocalFilesService.resetPickerState` | [local-files.service.ts:84-87](./src/app/core/services/local-files.service.ts) | Debug helper, no callers |
| `totalFilesInStorage` signal (duplicates `files().length`) | [category-detail.page.ts:104, 262](./src/app/category-detail/category-detail.page.ts) | Set but never read (CODE_REVIEW already flagged it) |
| `categoryConfig[*].color` | [category-detail.page.ts:138-150](./src/app/category-detail/category-detail.page.ts) | Never read |
| Native sample tests | `android/app/src/test/...ExampleUnitTest.java`, `androidTest/...ExampleInstrumentedTest.java` | Template code (see TEST-07) |

### DEAD-03 · Unused or misplaced dependencies · **Low**
| Dependency | Evidence | Recommendation |
|---|---|---|
| `@ngrx/router-store` | No `provideRouterStore` anywhere | Remove |
| `@capacitor/keyboard` | No import in `src/` and no config; still synced into Android (`capacitor.build.gradle`) | Remove, or use it intentionally (keyboard resize mode) |
| `@capacitor/filesystem` | Used only by dead code (DEAD-02) | Remove with the dead code; it also adds a legacy permission surface |
| `istanbul-lib-instrument` | Not referenced; `karma-coverage` brings its own | Remove |
| `@ngrx/store`, `/effects`, `/store-devtools` | Only the dormant explorer uses them | Keep or remove per ARCH-04 |
| `@angular/forms` | No direct use, but it is a peer dependency of `@ionic/angular` | **Keep** |
| `@capacitor/preferences`, `/app`, `/haptics`, `/status-bar` | Used (`theme.service.ts`, `dashboard.page.ts`, `app.component.ts`) | Keep |

Also: the `saf-file-ops` devDependencies pull in the `prettier-plugin-java` and `swiftlint` toolchains that the repo does not otherwise use (they account for most of the plugin's high-severity `npm audit` entries, see SEC-04).

### DEAD-04 · Stale documentation · **Low**
[APP-CONTEXT.md:10, 97, 129, 145, 161-162](./APP-CONTEXT.md) and [PROJECT-STRUCTURE.md:147](./PROJECT-STRUCTURE.md) state Angular 18 / Ionic 8.7.15, and TODO.md describes a mock-data fallback that no longer exists. Update or retire these files so future work does not follow stale information.

---

## 5. Items that are already reasonable (do not rewrite)

- The hardened `MediaFileOperations.transfer` logic (temp file, verification, backup and swap, source-changed checks) is thoughtful. Keep the design; fix threading and the scan behaviour (NAT-03, NAT-05).
- Lazy routes with `loadComponent`, standalone components, signal-based page state and `computed` for derived lists.
- `StorageAccessError` with typed codes, and the distinct permission, error and empty states in the category page.

---

## 6. Recommended target architecture (single, scalable)

```
core/
  native/                       ← the ONLY code that imports registerPlugin results
    storage-stats.gateway.ts    (token: STORAGE_STATS)
    saf-file-ops.gateway.ts     (token: SAF_FILE_OPS)
    native-error.ts             (PickerCancelled | PermissionDenied | NotFound | Conflict | Unknown)
  models/                       (MediaCategory, StorageFile, SafRoot, OperationResult)
  access/storage-access.service.ts   (signal state + app-resume refresh)  ← ARCH-08
  files/
    file-repository.ts          (port: list(category,page) | rename | delete | transfer | share | open)
    media-store.adapter.ts      (uses StorageStats + SafFileOps media ops)
    saf.adapter.ts              (OPTIONAL, only if folder browsing ships)
features/
  dashboard/  (DashboardStore: signals; pages are presentational)
  category/   (CategoryFilesStore: signals, operation runner, selection; paged list)
shared/ui/    (file-list-item, selection-toolbar, state-views: loading/empty/error/permission)
shared/format/(pipes: fileSize, relativeDate, duration)
```

Principles:
1. Native access only through gateways. Errors are typed at the boundary.
2. One file model and one category vocabulary.
3. Signals for feature state. NgRx only if an explicit need appears.
4. Long operations return an operation id with progress and cancel (NAT-03).
5. Each layer is unit-testable with fakes. Native behaviour is covered by instrumented tests (TESTING_AUDIT.md).

Incremental order and dependencies are in [PRODUCTION_READINESS_REPORT.md](./PRODUCTION_READINESS_REPORT.md), section 6.
