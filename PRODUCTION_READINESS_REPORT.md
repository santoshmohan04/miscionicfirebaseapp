# Production Readiness Report

**Repository:** `miscionicfirebaseapp` · **Branch:** `app-angular-upgrade` · **Date:** 2026-12-16
**Stack audited:** Angular 22.3.3, Ionic 9.1.0, NgRx 22.0.1, Capacitor 8.5.0, TypeScript 6.0.2 API with a TypeScript 7 native compiler, local Kotlin plugin `saf-file-ops`, Java plugin `StorageStats`.
**Detail documents:** [ARCHITECTURE_AUDIT.md](./ARCHITECTURE_AUDIT.md) · [PERFORMANCE_AUDIT.md](./PERFORMANCE_AUDIT.md) · [SECURITY_AUDIT.md](./SECURITY_AUDIT.md) · [UI_UX_AUDIT.md](./UI_UX_AUDIT.md) · [TESTING_AUDIT.md](./TESTING_AUDIT.md)

This audit was read-only. No source file was changed. The only files added are these six documents.

---

## 1. Verdict

**Not production-ready.** The web layer is in good shape after the Angular 22 upgrade: lint passes, the production build passes, and the page-level UX has sensible permission, error and empty states. Blocking the release are:

1. A critical vulnerability in the installed Capacitor Android runtime (SEC-01).
2. A release pipeline that cannot produce a correctly signed artifact (SEC-02).
3. An Android toolchain that has never been built against Capacitor 8 requirements (NAT-01, PROD-01).
4. A list screen that loads and renders up to 10 000 rows unpaged, with an animation delay that hides most of them (PERF-01, PERF-02).
5. A red unit-test suite (7 of 22 fail) and no native or E2E tests for destructive file operations (TEST-01, TEST-05).
6. Unresolved product decisions on the Android storage-access model (NAT-04, SEC-03) and on the dormant second file-management stack (ARCH-01).

## 2. What was verified, and what was not

| Check | Result | How |
|---|---|---|
| `ng lint` | **Pass** | Run with Node 24.15.0 |
| `ng build --configuration production` | **Pass**, 2 style-budget warnings | Initial total 1.01 MB (main 924 kB); dashboard CSS 15.07 kB and category CSS 13.01 kB over the 8 kB budget |
| `ng test` | **15 pass, 7 fail** (22 tests) | Root cause analysed in TESTING_AUDIT.md section 2 |
| `npm audit` (public registry) | Root: 26 findings (2 critical, 6 high, 18 moderate). Plugin: 21 (2 critical, 11 high, 8 moderate). **Production-only: 1 critical** (`@capacitor/android` 8.5.0) | The corporate mirror's audit endpoint returns HTTP 400, so the public registry was used |
| Secrets in git | **None found** | `git ls-files` shows no keystore, `signing.properties` or `google-services.json`; ignore rules present |
| Android build, device or emulator behaviour | **Not verified** | No JDK, Android SDK or emulator on this machine. Every native claim is from source reading, or from Capacitor 8.5.0 sources in `node_modules` |
| Default Node (24.11.1) | **Rejected** by the Angular CLI | Needs >= 24.15.0 or >= 22.22.3 |

## 3. Release-blocking findings (Critical and High)

| ID | Title | Priority | Type | Document |
|---|---|---|---|---|
| SEC-01 | `@capacitor/android` 8.5.0 is in the vulnerable critical range (fixed in 8.5.1) | **Critical** | Defect | SECURITY |
| PERF-01 | Unpaged load and render of up to 10 000 files | **Critical** | Defect | PERFORMANCE |
| SEC-02 | Release signing and CI release pipeline are broken or insecure | High | Defect | SECURITY |
| SEC-03 | All-files access and unused media permissions (Play policy) | High | Risk | SECURITY |
| NAT-01 | Android toolchain does not match Capacitor 8 requirements | High | Defect, build outcome unverified | ARCHITECTURE |
| NAT-02 | Native query failures are returned as empty results | High | Defect | ARCHITECTURE |
| NAT-03 | One serial plugin thread; heavy copy blocks every native call; no progress or cancel | High | Defect | ARCHITECTURE |
| NAT-04 | Scoped-storage design depends on raw `DATA` paths and all-files access | High | Risk | ARCHITECTURE |
| PERF-02 | Per-row animation delay leaves rows invisible for seconds | High | Defect | PERFORMANCE |
| PERF-03 | "Thumbnails" are full-size originals | High | Defect (impact needs profiling) | PERFORMANCE |
| ARCH-01 | Two parallel, incompatible file-management stacks | High | Architecture | ARCHITECTURE |
| ARCH-02 | Pages call native plugins directly | High | Architecture | ARCHITECTURE |
| UI-01 | Dashboard "Largest Files" and "Recommendations" never render | High | Defect | UI/UX |
| UI-02 | Viewport blocks zoom; `color-scheme` forced to light | High | Defect | UI/UX |
| UI-04 | Same root cause as PERF-02 (visible to users) | High | Defect | UI/UX |
| TEST-01 | 7 failing tests: plugin proxies cannot be spied on | High | Defect | TESTING |
| TEST-03 | CI does not gate on tests (the release workflow ignores test failures; the other workflow has no test step) | High | Defect | TESTING |
| TEST-05 | No native integration tests for destructive operations | High | Architecture | TESTING |
| PROD-01 | Android build has never been executed or recorded for this branch | High | Risk | below |

**Totals across all documents (including the PROD items below):** 2 Critical, 17 High, 32 Medium, 23 Low, 2 Optional. Medium and Low items are in the per-area documents. Findings of type *Risk* are explicitly not asserted as bugs: NAT-01 (build result), NAT-04, SEC-03, PERF-03 (memory), UI-06 items 4 and 6, UI-11, SEC-07, SEC-10 item 6 and NAT-11 (double plugin registration).

## 4. Additional production-readiness findings

### PROD-01 · Android build is unverified for this branch · **High** · Risk
- **Where:** [android/variables.gradle](./android/variables.gradle), [android/build.gradle](./android/build.gradle), [gradle-wrapper.properties](./android/gradle/wrapper/gradle-wrapper.properties), [saf-file-ops/android/build.gradle](./saf-file-ops/android/build.gradle). CODE_REVIEW.md states "Android builds were not run" and the follow-up repeats that no native build was run.
- **Problem:** the first full Android build is also the first test of the Capacitor 8 migration, the Kotlin plugin compile, R8 with the keep rules and the signing config.
- **Impact:** unknown failures can appear late in the release cycle.
- **Recommendation:** make a debug and a release build (`assembleDebug`, `assembleRelease`, `bundleRelease`, `lint`) the first step of the roadmap (phase 1), in CI and locally on a machine with JDK 21 and the Android SDK.
- **Verification:** green CI job plus a signed AAB installed on an API 29, 34 and 36 device or emulator.

### PROD-02 · Build reproducibility and environment pinning · **Medium** · Defect
- Node requirement `^22.22.3 || ^24.15.0 || >=26` is enforced by the CLI but not pinned (no `.nvmrc`, Volta or `node-version-file`). The local default was rejected, and the older workflow uses Node 18 ([build-firebase-apk.yml:20](./.github/workflows/build-firebase-apk.yml)).
- `npm run build` relies on `prebuild` to build `saf-file-ops` ([package.json:7-9, 16](./package.json)). Whether root `npm ci` installs that package's dev tools (`rimraf`, `tsc`, `rollup`) should be confirmed in a clean CI run. Neither workflow installs them explicitly (SEC-10 item 6).
- `build-and-distribute.yml` installs with `--legacy-peer-deps`, which masks peer-dependency problems.
- The two TypeScript aliases (`typescript` to `@typescript/typescript6` and `@typescript/native` to TypeScript 7) are intentional per CODE_REVIEW. Document them in the README so they are not "cleaned up".
- **Recommendation:** pin Node, remove `--legacy-peer-deps`, add an explicit `npm ci` for the plugin (or make it an npm workspace), and run everything from one `ci.yml`.

### PROD-03 · Versioning and release metadata · **Low** · Defect
- `versionCode 2` and `versionName "1.1"` ([app/build.gradle:10-11](./android/app/build.gradle)) are hand-edited, while `package.json` is `0.0.1`. There is no CHANGELOG file although RELEASE_CHECKLIST requires one. The launcher label is `miscionicfirestore` ([strings.xml](./android/app/src/main/res/values/strings.xml)) and the HTML title is "Ionic App".
- **Recommendation:** derive `versionCode` and `versionName` from the git tag in CI, add a CHANGELOG, and align app name, title and Capacitor config.

### PROD-04 · No crash or error observability · **Optional**
- No crash reporter, structured logger or analytics. Errors are `console.error` and `printStackTrace`. For a store release consider Firebase Crashlytics (the Firebase project already exists) and a redacting logger (SECURITY_AUDIT.md SEC-06).

### PROD-05 · Web hosting config for a native-only feature set · **Low** · Defect
- [firebase.json](./firebase.json) hosts `www/browser`. The web build cannot work: `StorageStats` and `SafFileOps` have no web implementation (this is why 7 tests fail). If hosting is meant only as a demo, state that. Otherwise remove it.

### Stale project documents
- APP-CONTEXT.md, PROJECT-STRUCTURE.md and TODO.md describe Angular 18, a mock-data fallback and "implemented" features that are not true (ARCHITECTURE_AUDIT.md DEAD-04, UI-01). RELEASE_CHECKLIST.md's own pre-release gates (all tests pass, no `console.log`, no unused code) are currently unmet. Refresh them as part of the roadmap, since they drive release decisions.

## 5. Decisions required from the product owner (they gate the roadmap)

| # | Decision | Options | Drives |
|---|---|---|---|
| D1 | Does the folder-browsing explorer ship? | Ship it (consolidate on the repository and adapter design) or remove Stack B | ARCH-01, ARCH-04, DEAD-01, NAT-06, NAT-07 |
| D2 | Android storage-access model | (a) all-files access with a Play declaration, minSdk 30 or mutations disabled below it; (b) MediaStore write requests plus SAF, no all-files access | NAT-04, NAT-08, SEC-03 |
| D3 | Minimum supported Android version | 24 now. API 29 is the awkward one under scoped storage | NAT-04 |
| D4 | iOS in scope? | The plugin is Android-only and its package metadata still references iOS | NAT-11 |
| D5 | Distribution channel | Play Store (signed AAB, declarations) or Firebase App Distribution only | SEC-02, SEC-03 |

## 6. Prioritised, dependency-aware modernization roadmap

Each phase can ship on its own. Items inside a phase are independent unless a dependency is shown. No phase requires rewriting working functionality: the hardened media-transfer logic, the lazy routes and the signal-based pages are kept.

```
Phase 0 ──► Phase 1 ──► Phase 2 ──► Phase 3 ──► Phase 4 ──► Phase 6
                          │             │            │
                          └─────────────┴──► Phase 5 ┘      Phase 7 (release hardening, parallel from phase 3)
Decisions D1, D2, D3 must be made before Phases 4-6.
```

### Phase 0: Safety net and quick security wins (small, no behaviour change)
| Item | Findings | Depends on |
|---|---|---|
| Upgrade `@capacitor/*` to >= 8.5.1, run `npm audit fix` in both packages, bump `typescript-eslint` to >= 8.76.0 | SEC-01, SEC-04 | none |
| Pin Node (`.nvmrc`), add one `ci.yml`: install (no `--legacy-peer-deps`), lint, headless tests, production build, `npm audit --omit=dev`. Remove `\|\| true`. The 7 failing tests are marked as known failures only until Phase 2, or the gate is turned on at Phase 2 | TEST-03, PROD-02 | none |
| Remove `maximum-scale`/`user-scalable=no`, set `color-scheme: light dark`, fix the title | UI-02 | none |
| Untrack `saf-file-ops/android/.gradle`; remove stale `SafPickerPlugin` config | NAT-11 | none |

**Exit criteria:** `npm audit --omit=dev` is clean, CI runs on PRs.

### Phase 1: Android toolchain and release pipeline (first native build)
| Item | Findings | Depends on |
|---|---|---|
| Apply the Capacitor 8 Android migration: SDK 36, AGP 8.13.0, Gradle 8.14.3, Kotlin 2.2.20; drop androidx and Cordova overrides; remove the plugin's own AGP and Kotlin pins | NAT-01, PROD-01 | Phase 0 CI |
| Fail fast on missing signing inputs. Decode the keystore from a base64 secret. Fix the tag and dispatch release flow. Pin actions by SHA, use a service-account credential, add `permissions` | SEC-02, SEC-10 | Phase 0 |
| First recorded `assembleDebug`/`assembleRelease`/`bundleRelease`/`lint` in CI. Smoke-install on API 29, 34, 36 | PROD-01 | NAT-01 |
| Fix Android 15/16 edge-to-edge handling and sync the status-bar style | UI-06 items 5-6 | NAT-01 |

**Exit criteria:** a signed AAB and APK produced by CI from a tag.

### Phase 2: Testability foundation (refactor under tests)
| Item | Findings | Depends on |
|---|---|---|
| Introduce `StorageStatsGateway` and `SafFileOpsGateway` behind `InjectionToken`s, with typed errors; add `openFile` to the interface | ARCH-02, NAT-10 | none |
| Fix the 7 failing tests and strengthen the 3 vacuous ones against fakes. Turn the CI test gate fully on | TEST-01, TEST-02 | gateways |
| Single `StorageAccessService` (signal state, app-resume refresh); delete `StoragePermissionService` and the dead `AppComponent` flow | ARCH-08, DEAD-02 | gateways |
| One model and category vocabulary; shared formatters or pipes; route validation and a fallback route | ARCH-05, ARCH-06, ARCH-07 | none |

**Exit criteria:** `ng test` is green and gating; `grep` shows plugin imports only in the gateway files.

### Phase 3: Correctness and UX quick wins (small, high value)
| Item | Findings | Depends on |
|---|---|---|
| Fix the dashboard widget conditions and icon names; render or drop `rec.action` | UI-01 | Phase 2 tests |
| Remove or cap the per-row animation delay | PERF-02, UI-04 | none |
| De-duplicate dashboard loads; latest-wins loading; clear timers and listeners | PERF-05, PERF-08 | gateways |
| Separate "permission", "error" and "empty" states on the dashboard and add a shared state-view component | UI-03, UI-10 | none |
| Back button leaves selection mode first; long-press selection; 48 dp targets | UI-07 | none |
| Native query errors propagate with codes; the `scan` timeout no longer fails a completed operation | NAT-02, NAT-05 | gateway typed errors |
| `prefers-reduced-motion`, theme fixes (remove the global colour rule, default `auto`, sync before first paint) | UI-05, UI-06 | none |
| Logging cleanup: logger service, no payload logs, `no-console` lint rule, debug-gated native logs | PERF-04, SEC-06 | none |

**Exit criteria:** the dashboard shows all widgets; no blank rows; native failures surface as retryable errors.

### Phase 4: Scale (needs decision D1; native contract v2)
| Item | Findings | Depends on |
|---|---|---|
| Native paging and sorting (`offset`, `limit`, `sort`, `query`, `total`, `hasMore`); input validation and category normalisation | PERF-01, NAT-09 | Phase 2 gateways and contract tests |
| Virtual scrolling in the category list; show "N of M" instead of silent truncation | PERF-01 | paging |
| Native thumbnail generation with a bounded cache; video thumbnails | PERF-03 | paging; bounded native executor |
| `CategoryFilesStore` (signal store) and extracted list, grid and toolbar components | ARCH-03 | Phase 2 |
| Search, sort direction | UI-08 | paging |
| Stats caching and invalidation; measure before optimising | PERF-06, PERF-07 | none |

**Exit criteria:** a 20 000-item category renders under 500 ms with about 300 DOM nodes and smooth scrolling on a mid-range device.

### Phase 5: Native robustness (needs decisions D2, D3)
| Item | Findings | Depends on |
|---|---|---|
| Move heavy operations off the serial plugin thread; operation ids, progress events, cancel; stale temp-file cleanup on launch; verify once instead of three reads | NAT-03 | Phase 1 |
| Implement the chosen storage model (MediaStore write and delete requests, trash on API 30+, SAF for folders), or document and enforce the all-files model with minSdk 30 | NAT-04, SEC-11 | D2, D3 |
| Permission tiers and manifest cleanup; prepare the Play declaration | NAT-08, SEC-03 | D2 |
| Persisted-grant hygiene: no persistence for one-shot picks, `releaseRoot`, validate against `persistedUriPermissions` | NAT-07 | none |
| Shared validation helper across native entry points; extra name rules | SEC-05 | none |
| Native unit tests, then instrumented tests (transfer rollback, scoped-storage matrix) | TEST-05 | each native change |

**Exit criteria:** the instrumented matrix is green on API 29, 30, 34 and 36; a 1 GB copy does not stall other plugin calls.

### Phase 6: Cleanup (after D1; safe removals first)
| Item | Findings | Depends on |
|---|---|---|
| If the explorer is **not** shipping: remove the NgRx store, effects, facade, `LocalFilesService`, `FileDetailsComponent`, the SAF folder methods, then `@ngrx/*`, `@capacitor/filesystem` and `@capacitor/keyboard` | ARCH-01, ARCH-04, DEAD-01, DEAD-03, NAT-06 | D1, Phase 2 |
| If it **is** shipping: implement it on the repository and adapter design, using the hardened operations | ARCH-01, ARCH-10 | D1, Phase 4-5 |
| Remove other confirmed dead code and unused dependencies; refresh or retire stale docs | DEAD-02, DEAD-03, DEAD-04 | none |
| Evaluate `@ionic/angular/standalone` imports and OnPush or zoneless operation; fix the style budgets | PERF-09, PERF-10 | measure first |

### Phase 7: Release hardening (can start in parallel from Phase 3)
| Item | Findings |
|---|---|
| Strict CSP; move `INTERNET` to the debug manifest if no network feature is planned | SEC-09 |
| `allowBackup=false` or data-extraction rules | SEC-08 |
| Remove or narrow the `FileProvider` paths | SEC-07 |
| Accessibility pass (TalkBack, scanner, contrast, labels); responsive checks on small and large devices | UI-09, UI-11 |
| E2E smoke flow (Maestro or Appium) and the nightly device matrix; performance benchmark on a 20 000-item library | TEST-06, PERF-01 |
| Version derivation from tags, CHANGELOG, app name and metadata alignment; optional crash reporting | PROD-03, PROD-04 |
| Final run of RELEASE_CHECKLIST with all gates actually enforced | PROD-02 |

## 7. Suggested minimum bar for a first Play or Firebase production release

1. Phase 0, 1 and 2 complete.
2. From Phase 3: UI-01, PERF-02/UI-04, NAT-02/NAT-05 and the logging cleanup.
3. PERF-01 paging with virtualization (Phase 4), because the unpaged list is the largest user-visible risk.
4. The storage-access decision (D2) implemented and the Play declaration prepared (SEC-03), if distributing through Play.
5. An instrumented smoke test of rename, copy, move, delete and share on API 29, 34 and 36 (TEST-05 minimal).
6. A signed release produced by the tag pipeline and verified with `apksigner`.
