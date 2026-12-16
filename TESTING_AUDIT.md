# Testing Audit

**Repository:** `miscionicfirebaseapp` · **Branch:** `app-angular-upgrade` · **Date:** 2026-12-16
Read-only audit. Finding types: **Defect**, **Architecture**, **Risk**, **Optional**.

## Evidence

- Unit tests were executed with `ng test --watch=false --browsers=ChromeHeadless` using Node 24.15.0, fetched through `npx -p node@24.15.0` without touching the repo. The machine's default Node 24.11.1 is rejected by the Angular CLI (minimum 22.22.3 or 24.15.0).
- **Result: 22 tests, 15 passed, 7 failed.** CODE_REVIEW.md recorded 18 tests with 7 failing. The four extra tests are the `CategoryDetailPage loading states` suite, which all pass.
- Also run: `ng lint` (passes), `ng build --configuration production` (passes, with two stylesheet-budget warnings).
- Not possible here: Android instrumented tests and E2E (no JDK, Android SDK or emulator).

---

## 1. Unit-test configuration review

| Item | Current state | Assessment |
|---|---|---|
| Builder | `@angular/build:karma` ([angular.json:99-122](./angular.json)) with `main: src/test.ts`, `polyfills: src/polyfills.ts` | Works on Angular 22 |
| Runner | Karma 6.4.4, jasmine-core 5.1, karma-jasmine 5.1 | Karma is deprecated upstream. See TEST-04 |
| Browser | `browsers: ['Chrome']`, `singleRun: false`, `autoWatch: true` ([karma.conf.js:37-41](./karma.conf.js)) | Needs a headless, `--no-sandbox` launcher for CI |
| Reporters | `['progress', 'kjhtml']`; the `coverageReporter` block exists but `coverage` is not in `reporters` | Coverage is only produced when `--code-coverage` is passed. No thresholds |
| Test script | `"test": "ng test"` ([package.json:14](./package.json)) | Defaults to watch mode; the `ci` configuration only disables progress and watch |
| Node | `engines` requires `^22.22.3 || ^24.15.0 || >=26` | No `.nvmrc` or Volta pin. Developer machines can be below the minimum (as here) |
| Zone/test env | `test.ts` initialises `BrowserTestingModule`; `polyfills.ts` imports `zone.js` | Fine |
| `tsconfig.spec.json` | `types: ["jasmine"]`, includes `src/**/*.spec.ts` | Fine |
| Unused dev dependency | `istanbul-lib-instrument` is not referenced | Remove (ARCHITECTURE_AUDIT.md DEAD-03) |

---

## 2. Every failing test, with root cause

All seven failures share **one root cause (TEST-01)**: tests use `spyOn(Plugin, 'method')` on Capacitor plugin proxies, and the spies are never reached.

`registerPlugin` returns `new Proxy({}, { get(_, prop) {...} })` with **only a `get` trap** (`node_modules/@capacitor/core/dist/index.js:157-174`). Jasmine's `spyOn` assigns the spy onto the proxy's empty target, but every read still goes through the `get` trap and returns the real generated wrapper. The tests therefore call the real web implementation, which for these plugins is either "not implemented" (rejects) or a default (resolves granted). Evidence in the output: *"Expected a spy, but got Function"* and spy "never called".

| # | Test | Spec location | Failure message | Why it fails | Fix |
|---|---|---|---|---|---|
| 1 | `CategoryDetailPage selection › leaves selection intact when the folder picker is cancelled` | [category-detail.page.spec.ts:79-87](./src/app/category-detail/category-detail.page.spec.ts) (fails at 85) | `Expected spy AlertController.create not to have been called.` | `spyOn(SafFileOps,'pickRoot')` has no effect. The real `pickRoot` rejects with a web "unimplemented" error, so `errorText(error) !== 'Picker cancelled'` and the page opens an error alert | Inject a fake `SafFileOpsGateway` (ARCH-02) |
| 2 | `... passes the confirmed collision identity to the native operation` | spec:63-77 (fails at 73) | `Expected spy transferMedia to have been called with ... but it was never called.` | Same: the real `pickRoot` rejects before `transferMedia` is reached | Same |
| 3 | `... stops a bulk delete on failure and reports completed files` | spec:89-100 (fails at 95) | `Expected a spy, but got Function.` | `SafFileOps.deleteMedia` still returns the real wrapper, not the spy | Same |
| 4 | `StoragePermissionService › fails closed when a permission check throws` | [storage-permission.service.spec.ts:20-26](./src/app/core/services/storage-permission.service.spec.ts) (fails at 25) | `Expected a promise to be resolved to false but it was resolved to true.` | `spyOn(Filesystem,'checkPermissions')` is bypassed. The real web implementation resolves `publicStorage: 'granted'` | Fake the gateway, or delete the service (it is dead code, DEAD-02) |
| 5 | `... fails closed when a permission request throws` | spec:28-34 (fails at 33) | same | same | same |
| 6 | `FilesystemService › returns an empty list when the native query has no files` | [filesystem.service.spec.ts:11-16](./src/app/core/services/filesystem.service.spec.ts) (fails at 15) | `Expected a promise to be resolved to [] but it was rejected with StorageAccessError: Unable to check storage permission.` | The real `StorageStats.checkStoragePermission` rejects on web (no web implementation), and the service maps that to `query-failed` | Fake `StorageStatsGateway` |
| 7 | `... reports denied storage access without querying files` | spec:18-27 (fails at 23) | `Expected ... rejected with objectContaining({code:'permission-denied'}) but it was rejected with StorageAccessError: Unable to check storage permission.` | same as 6 | same |

Passing but weak or vacuous (TEST-02):
- `FilesystemService › reports native query failures instead of returning mock files` (spec:29-42) passes because the *permission check* fails, not the query. It asserts `code === 'query-failed'`, which both paths share.
- `CategoryDetailPage › does not rename multiple selections or rename after cancellation` (spec:41-49) and `... does not replace files when confirmation is cancelled` (spec:51-61) pass because the spies are not wired, and the real call fails before reaching the code under test. They would also pass if the guarded behaviour regressed.

The suites that work reliably use injected fakes: `category-detail-loading.page.spec.ts` (TestBed with a faked `FilesystemService`), `local-files.service.spec.ts`, `theme-toggle.component.spec.ts`.

---

## 3. Findings

### TEST-01 · Plugin-proxy spying makes 7 tests fail and undermines the suite · **High** · Defect
- **Where:** specs listed above; root cause in the pages' direct plugin imports ([category-detail.page.ts:38-39](./src/app/category-detail/category-detail.page.ts)).
- **Impact:** 32 percent of the suite is red, so the suite cannot gate releases, and the behaviours at greatest risk (rename, move, delete, partial failure) are not verified.
- **Recommendation:** introduce injectable gateways (ARCHITECTURE_AUDIT.md ARCH-02). Tests provide a hand-written fake or `jasmine.createSpyObj` through the `InjectionToken`. Do **not** work around it by mocking `Proxy` internals or by patching `Capacitor`.
- **Dependencies/Risks:** ARCH-02 refactor first; low risk.
- **Verification:** `ng test` shows 0 failures with the same test names and assertions.

### TEST-02 · Vacuous tests give false confidence · **Medium** · Defect
- **Where:** the three tests above.
- **Recommendation:** after TEST-01, strengthen them: assert that the fake `renameMedia` *was* called with the trimmed new name for a single selection, that no alert opens for a user cancel, and that a native query failure yields `code: 'query-failed'` while a permission failure yields `permission-denied`. Add a mutation-style sanity check by temporarily breaking the guard and confirming the test fails.
- **Verification:** each test fails when the guarded branch is removed.

### TEST-03 · CI does not gate on tests · **High** · Defect
- **Where:** [build-firebase-apk.yml:82](./.github/workflows/build-firebase-apk.yml) `... --code-coverage || true`; [build-and-distribute.yml](./.github/workflows/build-and-distribute.yml) has no lint or test step at all and builds and distributes on every push.
- **Impact:** red tests (today 7) never block anything. The two workflows disagree on Node versions (18 vs 22).
- **Recommendation:** a CI job running install, lint, headless tests with coverage thresholds, production build and `npm audit`. Make it a required status check on PRs. Remove `|| true`.
- **Verification:** a deliberately failing test fails the PR check.

### TEST-04 · Test infrastructure and runner · **Medium** · Architecture
- **Findings:**
  - No `ChromeHeadless`/`--no-sandbox` custom launcher. CI must pass `--browsers=ChromeHeadless` and typically needs `--no-sandbox` on hosted runners.
  - Coverage reporting is configured but not enabled by default. There are no thresholds.
  - Karma is deprecated upstream, and `karma-jasmine-html-reporter` has an unfixable `npm audit` finding (SECURITY_AUDIT.md SEC-04). Evaluate Angular's current default unit-test builder (Vitest-based `@angular/build:unit-test`) against the Angular 22 documentation. It also removes the Karma dependency chain.
  - Node version drift (see section 1): add `.nvmrc` or Volta pins and a CI `node-version-file`.
  - Console noise: specs inherit the app's verbose logging (PERF-04), which floods test output.
- **Recommendation:** add the CI launcher, thresholds (start at current coverage plus a ratchet), `.nvmrc`, and consider the runner migration as a separate, optional step after TEST-01.

### TEST-05 · No native integration tests · **High** · Architecture
- **Current state:**
  - The Android template tests are the only tests: [ExampleUnitTest.java:16](./android/app/src/test/java/com/getcapacitor/myapp/ExampleUnitTest.java) (`2 + 2`) and [ExampleInstrumentedTest.java:24](./android/app/src/androidTest/java/com/getcapacitor/myapp/ExampleInstrumentedTest.java) (asserts package `com.getcapacitor.app`, but the app id is `com.miscioni.filemanager`, so it would fail if run).
  - `saf-file-ops` has no tests, although its `verify:android` script runs `gradlew test`.
  - There are no tests for `MediaFileOperations` (validation, transfer, collision, rollback), `StorageStatsPlugin` (queries, permission, limits) or `SafFileOpsPlugin` (SAF operations, persisted roots).
- **Impact:** the riskiest code (destructive file operations, scoped-storage behaviour, threading) is verified only by manual use. The TS interfaces and the native JSON can drift silently (NAT-10).
- **Recommendation:** see the strategy in section 4. Priority cases:
  1. Name and URI validation (`../x`, separators, NUL, wrong authority).
  2. `transfer`: collision with and without `existingUri`, source changed mid-copy, destination provider that cannot rename, temp-file cleanup, backup restore.
  3. Delete and rename, with the media-scan timeout (NAT-05).
  4. Permission matrix by API level.
  5. Persisted-grant limits (NAT-07).
  6. Query errors propagate instead of returning empty (NAT-02).
  7. A large file does not block other plugin calls (NAT-03).
- **Verification:** `./gradlew testDebugUnitTest connectedDebugAndroidTest` in CI on Gradle Managed Devices.

### TEST-06 · No E2E coverage · **Medium** · Architecture
- **Current state:** no E2E tool, config or folder exists (no Cypress, Playwright, WebdriverIO, Appium or Maestro). `ionic.config.json`/`angular.json` define no e2e target.
- **Impact:** the full path JS to bridge to native to MediaStore is never exercised automatically. Permission flows, the system pickers and the share sheet are untested.
- **Recommendation:** see section 4 (layers 4 and 5).

### TEST-07 · Wrong template tests present · **Low** · Defect
- See TEST-05. Either replace them with real tests or delete them. The mismatched package `com.getcapacitor.myapp` would also not match the real `namespace` (`com.miscioni.filemanager`).

### TEST-08 · Coverage gaps in the existing TS code · **Medium** · Defect
| Area | Tests today | Gap |
|---|---|---|
| `DashboardPage` | 1 (haptics ordering, built with `{} as` casts) | Loading, permission, error, stale-response, duplicate-load and widget rendering (would have caught UI-01) |
| `CategoryDetailPage` | 4 selection tests (broken) plus 4 rendering tests | Sort, selection across layouts, rename success and failure, delete partial failure, transfer conflicts, share and open errors, retry, route validation |
| `ThemeService` | 0 | Persistence, `auto` start-up, invalid stored value, system change (UI-06) |
| `FilesystemService` | 3 (2 failing, 1 vacuous) | Category mapping, `detectType`, permission and query errors |
| `LocalFilesService` | 3 | Picker re-entrancy, `goBack`, `openFolderByPath` (only relevant if the explorer is kept) |
| NgRx reducer, effects, selectors | 0 | Only if kept (ARCH-04) |
| `AppComponent` | "should create" | Back-button behaviour, exit confirmation, selection-mode back handling (UI-07) |
| `StorageCard`, `CircularProgress` | 0 | Inputs and a11y attributes |
| Formatting utilities | 0 (duplicated three times) | Edge cases (ARCH-06) |

### TEST-09 · Test construction style is brittle · **Low** · Architecture
- Page classes are built by hand with `{} as ActivatedRoute` and similar casts ([category-detail.page.spec.ts:23](./src/app/category-detail/category-detail.page.spec.ts), [dashboard.page.spec.ts:7](./src/app/dashboard/dashboard.page.spec.ts)). This couples tests to constructor argument order. Prefer `TestBed` with `provide:` overrides.

---

## 4. Proposed reliable test strategy

| Layer | Tooling | Scope | Gate |
|---|---|---|---|
| **1. Unit (TS)** | Jasmine/Karma now (headless), optionally Angular's Vitest builder later | Pure functions and pipes, stores, services against fake gateways, reducers and effects (if kept) | Required on every PR. Coverage ratchet starting from the current level |
| **2. Component** | `TestBed` with `provideIonicAngular()`, fake gateways, `axe-core` | Each state (loading, permission, error, empty, ready) of both pages. Selection, sort and operation flows. Rendering of the dashboard widgets | Required |
| **3. Contract** | Shared JSON fixtures: the native unit tests (JUnit and Robolectric) serialise real responses, the TS tests parse them into the TS interfaces | Keys and types for `getStatistics`, `getFilesByCategory`, `getLargestFiles`, `listFolder`, `getPersistedRoot` and error codes | Required. Prevents NAT-10 drift |
| **4. Native** | JUnit and Robolectric for validators. AndroidX Test instrumented tests on Gradle Managed Devices (API 29, 30, 34, 36) | MediaStore fixtures inserted by the test. Rename, move, delete and transfer rollback. SAF via Espresso-Intents stubs for `ACTION_OPEN_DOCUMENT_TREE` and a fake `DocumentsProvider`. Permission matrix. Persisted-grant bounds | Required for the plugin module. Instrumented on PR for changed native code, nightly for the full matrix |
| **5. E2E (device)** | Maestro (YAML, WebView-friendly) or WebdriverIO and Appium | Grant all-files access, browse a category, select, rename, copy to a folder, delete, share sheet opens, theme persistence, back-button in selection mode, rotation, process death and resume | Nightly and before release. Seed 20 000 media rows for the performance run |
| **6. Web smoke** | Playwright against `ng serve` with web gateway fakes | Visual states and accessibility checks without a device | Optional, cheap |
| **7. Performance** | Macrobenchmark or a scripted run with `adb shell dumpsys gfxinfo` | Cold start, first paint of a 20 000-item category, scroll jank, peak memory | Before release; track trend |

Rules to keep the suite reliable:
- Native boundaries are always behind injectable gateways. No test touches a real plugin proxy.
- No `setTimeout`-based waits. Use `fakeAsync` or Jasmine clock, and `fixture.whenStable()`.
- One behaviour per test. Each destructive-operation test asserts both the native call arguments and the resulting UI state.
- Fail the build on `console.error` in tests (`spyOn(console, 'error')` and assert none).
- Pin Node and Chrome (headless) versions in CI.

## 5. Suggested order

1. TEST-03 (CI gate: lint, tests, no `|| true`) is cheap and makes the rest enforceable.
2. ARCH-02 gateways, then TEST-01 and TEST-02 (all green, no vacuous tests).
3. TEST-08 coverage for the dashboard and the category store, which would also catch UI-01.
4. TEST-05 native validators first (pure JVM), then instrumented transfer tests.
5. TEST-06 Maestro smoke flow, then the nightly device matrix.
