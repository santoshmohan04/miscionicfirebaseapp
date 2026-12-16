# Security Audit

**Repository:** `miscionicfirebaseapp` · **Branch:** `app-angular-upgrade` · **Date:** 2026-12-16
Read-only audit. Finding types: **Defect** (confirmed), **Architecture**, **Risk** (needs runtime or policy verification), **Optional**.

Evidence:
- `npm audit` against the public registry (the repo's default registry mirror returned HTTP 400 for the audit endpoint). Run for the root package and for `saf-file-ops`.
- Static reading of the manifest, Gradle files, native plugins and both GitHub workflows.
- Installed versions confirmed from `node_modules`: `@capacitor/android`, `@capacitor/core` and `@capacitor/cli` are 8.5.0.
- No secrets were found in tracked files. `git ls-files` shows no keystore, `signing.properties` or `google-services.json`. `.gitignore:81-84` covers `google-services.json`, `signing.properties`, `*.keystore` and `*.jks`.

---

## SEC-01 · Installed Capacitor Android 8.5.0 is in a critical vulnerable range · **Critical** · Defect

- **Where:** [package.json:37, 39, 61](./package.json) (`^8.0.0` ranges), installed `node_modules/@capacitor/android` = 8.5.0; `saf-file-ops/package.json:49-50`.
- **Current implementation:** `npm audit --omit=dev` reports one production vulnerability, severity critical: *"Capacitor Android and iOS: remote content can be loaded at the app origin via the internal HTTP proxy path"*. The affected range is `>=8.5.0 <8.5.1`, which matches the installed version. `@capacitor/cli` 8.5.0 also matches a moderate advisory (transitive `xcode`/`uuid`).
- **Problem:** the app's WebView origin is the trust boundary for every native plugin, including `deleteMedia` and `transferMedia`. A way to load remote content at the app origin would let that content call those plugins.
- **Impact:** a path to arbitrary file operations if any attacker-controlled content can be reached through the proxy path. Exploitability here is reduced because the app has no network code, but the issue sits in the shipped native runtime.
- **Recommendation:** upgrade to `@capacitor/*` >= 8.5.1 (`npm update @capacitor/android @capacitor/core @capacitor/cli`, then `npx cap sync android`). Commit the lockfile. Rebuild and re-run the smoke tests.
- **Dependencies/Risks:** patch-level change; low regression risk. Combine with NAT-01 (toolchain) so the Android build is validated once.
- **Verification:** `npm audit --omit=dev` reports 0 vulnerabilities, and `npm ls @capacitor/android` shows >= 8.5.1.

## SEC-02 · Release signing and the release pipeline are not reliable or secure end to end · **High** · Defect

- **Where:**
  - [android/app/build.gradle:21-51](./android/app/build.gradle).
  - [.github/workflows/build-firebase-apk.yml:56-125](./.github/workflows/build-firebase-apk.yml).
- **Current implementation and problems:**
  1. `buildTypes.release` always sets `signingConfig signingConfigs.release` (line 50). If neither `signing.properties` nor the `KEYSTORE_*` variables exist, the config is empty. The build then fails or produces an unusable result (verify), rather than failing with a clear message.
  2. The workflow writes `signing.properties` only on tag pushes (line 66), with `storeFile=${{ secrets.KEYSTORE_PATH }}`. A keystore path secret points at nothing on a fresh runner, and no step decodes a base64 keystore secret into a file.
  3. The "Build release APK" step runs only for `workflow_dispatch` (line 98), but `signing.properties` is created only for tag pushes, and the `KEYSTORE_*` env vars are passed only to the *bundle* step (lines 106-110). So a manually dispatched release APK has no signing configuration.
  4. Tag pushes build only an AAB (line 105), but the Firebase upload step expects `app-release.apk` (line 135), so tag releases will fail at upload.
  5. `echo "${{ secrets.GOOGLE_SERVICES_JSON }}" > ...` (line 59) interpolates a secret into shell source. Quotes or `$` in the JSON break or inject. Write secrets via an environment variable and `printf '%s'`, as the other workflow does (build-and-distribute.yml:68-72).
  6. `FIREBASE_TOKEN` (line 130) is the deprecated login-token method. Use a service-account credential.
  7. There is no explicit `permissions:` block in this workflow, so the default token scope applies. The other workflow sets `contents: read`.
- **Impact:** the production release cannot be produced reliably from CI. The risk to confidentiality is mostly secret-handling hygiene, not a leak today.
- **Recommendation:**
  - Fail fast when signing inputs are missing (Gradle `GradleException` for the release task).
  - Decode a base64 keystore secret to `$RUNNER_TEMP`, and pass `KEYSTORE_PATH`, `KEYSTORE_PASSWORD`, `KEYSTORE_ALIAS` and `KEYSTORE_ALIAS_PASSWORD` to all release steps through `env:`.
  - Produce one signed AAB for Play and one signed APK for Firebase.
  - Use Play App Signing and keep the upload key separate.
  - Add `permissions: contents: read`.
  - Use a service-account credential for Firebase App Distribution.
- **Dependencies/Risks:** needs the maintainer's secrets and Play Console decisions.
- **Verification:** a tag push produces a signed AAB and APK. `apksigner verify --print-certs` shows the release certificate (the current `jarsigner -verify` step only verifies the JAR signature scheme v1). Remove all debug-only fallbacks from the release path.

## SEC-03 · All-files access (`MANAGE_EXTERNAL_STORAGE`) and unused media permissions · **High** · Risk (policy)

- **Where:** [AndroidManifest.xml:47-58](./android/app/src/main/AndroidManifest.xml); [StorageStatsPlugin.java:240-297](./android/app/src/main/java/io/ionic/starter/StorageStatsPlugin.java).
- **Current implementation:** the app declares `MANAGE_EXTERNAL_STORAGE`, `READ_MEDIA_AUDIO/VIDEO/IMAGES` and legacy READ/WRITE_EXTERNAL_STORAGE (`maxSdkVersion=32`). Only all-files access is ever requested at runtime on API 30+. The `READ_MEDIA_*` entries are declared but never requested.
- **Problem:** Google Play restricts `MANAGE_EXTERNAL_STORAGE` to apps whose core function requires it (a file manager qualifies) and requires a Permissions Declaration. Declaring unused photo and video permissions invites review questions.
- **Impact:** possible Play rejection or delay. Broad data access increases the damage of any other bug (SEC-01, SEC-05).
- **Recommendation:** make the tiers explicit (NAT-08, NAT-04): least-privilege reads, system-mediated writes, SAF for folders. Keep all-files access only if free folder browsing is a core feature, and then prepare the declaration video and text. Remove unused permission declarations.
- **Verification:** the manifest-merger report (`app/build/outputs/logs/manifest-merger-release-report.txt`) lists exactly the intended permissions.

## SEC-04 · Vulnerable dev and build dependencies; no automated dependency scanning · **Medium** · Defect

- **Evidence:** root `npm audit`: 26 findings (2 critical, 6 high, 18 moderate). `saf-file-ops`: 21 findings (2 critical, 11 high, 8 moderate). Excluding the production Capacitor issue (SEC-01), all are in tooling.
- **Notable packages:**

| Package | Severity | Origin |
|---|---|---|
| `cross-spawn` (7.0.0-7.1.0) | critical | transitive dev tooling, both projects |
| `rollup` 4.22.4 (4.0.0-4.58.0: arbitrary file write via path traversal) | high | `saf-file-ops` build and Angular build |
| `postcss` <=8.5.22 (XSS in stringify output) | high | Angular build |
| `tar`, `@xmldom/xmldom`, `fast-uri`, `brace-expansion` | high | transitive |
| `lodash`/`lodash-es`, `chevrotain`, `java-parser` | high | `prettier-plugin-java` (plugin only) |
| `karma` chain (`glob`, `minimatch`, `rimraf`) | moderate | test runner |
| `typescript-eslint` 8.72.2 | moderate | lint (fix: 8.76.0, non-major) |

- **Problem:** these run on developer and CI machines, not on the device. The rollup path-traversal advisory is relevant because CI builds the plugin from source.
- **Recommendation:**
  - Run `npm audit fix` (non-breaking) in both packages, and bump `typescript-eslint` to >= 8.76.0.
  - Remove the plugin's unused Java/Swift lint toolchain (`prettier-plugin-java`, `swiftlint`; see DEAD-03) to cut ~11 high findings.
  - Add `npm audit --omit=dev --audit-level=high` as a blocking CI step and Dependabot (npm, Gradle, GitHub Actions).
  - Document that `karma-jasmine-html-reporter` has no fix available (`fixAvailable: false`). Evaluate replacing the reporter or the runner (TESTING_AUDIT.md).
- **Verification:** the audit shows no high or critical findings, or a documented exception list.

## SEC-05 · File-operation validation: strong on the media path, weak on the SAF path · **Medium** · Architecture

- **Good:**
  - [MediaFileOperations.kt:126-158](./saf-file-ops/android/src/main/java/com/mycompany/saffileops/MediaFileOperations.kt) enforces URI scheme and authority (`content` and `media`), rejects names containing `/`, `\`, NUL, `.` or `..`, and compares the display name to the expected name.
  - It resolves `canonicalFile` and checks `isFile`, `canRead` and `canWrite`.
  - Transfers verify SHA-256, detect source changes, replace via backup, and clean up.
- **Gaps:**
  - New names are not length-limited (255 bytes), and characters that are invalid on FAT/exFAT SD cards (`: * ? " < > |`) are not rejected until the filesystem fails.
  - Renaming to or from `.nomedia` or changing the extension is not warned about.
  - The canonical path is not checked to be inside an allowed storage root, so any path stored in a MediaStore `DATA` row is trusted.
  - `SafFileOpsPlugin.kt:77-183` has no `validateName`, URI scheme check or grant check (NAT-06).
  - `limit`, category and MIME inputs in `StorageStats` are unvalidated (NAT-09).
- **Recommendation:** share one validation helper across all native entry points (reject on any path-like or reserved input), add length and reserved-character rules, and check roots. Reject unknown JSON fields. Return typed error codes.
- **Verification:** native unit tests (JUnit and Robolectric) with hostile inputs: `../x`, `a/b`, 300-char names, NUL, `content://other.authority/...`.

## SEC-06 · Logging of file names, paths and URIs · **Medium** · Defect

- **Where:** see PERF-04 for locations. Examples: [filesystem.service.ts:96, 107-109, 149](./src/app/core/services/filesystem.service.ts), [category-detail.page.ts:232-233](./src/app/category-detail/category-detail.page.ts), [SafFileOpsPlugin.kt:244, 248, 277, 331](./saf-file-ops/android/src/main/java/com/mycompany/saffileops/SafFileOpsPlugin.kt), [StorageStatsPlugin.java:377, 391](./android/app/src/main/java/io/ionic/starter/StorageStatsPlugin.java). Native errors go through `printStackTrace()` (for example lines 108, 127, 169, 235, 526, 535).
- **Impact:** the user's file names, folder structure and SAF tree URIs reach `logcat`, which is readable through `adb`, bug reports and crash tooling. The repository's own RELEASE_CHECKLIST says "No `console.log()` statements in production code" but `src/` still has 64 `console.log` calls, and the two native plugins contain 31 `Log.*` or `printStackTrace` calls.
- **Recommendation:** a `LoggerService` (no payloads, no paths; `warn` and `error` only in production) and `BuildConfig.DEBUG`-gated native logging. Add `no-console` to ESLint with CI enforcement. Optionally strip `android.util.Log.d/v` in R8 for release (`-assumenosideeffects`).
- **Verification:** release-build `adb logcat -d` after a full session contains no file names or URIs.

## SEC-07 · `FileProvider` exposes broad paths, and appears unused · **Low** · Risk

- **Where:** [AndroidManifest.xml:29-37](./android/app/src/main/AndroidManifest.xml); [file_paths.xml](./android/app/src/main/res/xml/file_paths.xml) (`<external-path name="my_images" path="." />`, `<cache-path path="." />`).
- **Current implementation:** the provider is `exported=false` with `grantUriPermissions=true`, mapping the whole external storage root and the whole cache dir. The app's own code shares MediaStore URIs directly (`shareFiles`) and never calls `FileProvider.getUriForFile`.
- **Problem:** if any code or plugin ever calls `getUriForFile` for an arbitrary path, the entire external storage becomes grantable. It is the standard Capacitor template and not exploitable today.
- **Recommendation:** remove the provider if nothing needs it (verify no plugin does, for example Capacitor Share is not installed), or restrict the paths to a dedicated subfolder.
- **Verification:** the merged manifest and a share and open smoke test still work.

## SEC-08 · `allowBackup="true"` and backup of SAF/root metadata · **Low** · Defect

- **Where:** [AndroidManifest.xml:7](./android/app/src/main/AndroidManifest.xml); SAF roots in `SharedPreferences` (`SafFileOpsPlugin.kt:22-23, 286-291`); theme in Capacitor Preferences.
- **Impact:** persisted root URIs and names are backed up, but the grants are not, so restored data points to invalid grants (also NAT-07). Folder names leave the device through backup. No `dataExtractionRules` for Android 12+.
- **Recommendation:** `android:allowBackup="false"`, or add `android:dataExtractionRules` and `fullBackupContent` that exclude `saf_prefs`.

## SEC-09 · WebView hardening: no CSP; unneeded `INTERNET`; direct bridge exposure · **Low** · Architecture

- **Where:** [index.html](./src/index.html) has no Content-Security-Policy; [AndroidManifest.xml:42-43](./android/app/src/main/AndroidManifest.xml) declares `INTERNET` "for Firebase services", but no Firebase client library or network call exists in `src/` or `package.json` (Firebase is used only for distribution and hosting, see `firebase.json`).
- **Impact:** with no CSP, any injected script (for example from a future dependency or XSS in a rendered file name) could call destructive plugin methods. `INTERNET` widens the attack surface of SEC-01.
- **Recommendation:** add a strict CSP (`default-src 'self'; img-src 'self' data: blob: http://localhost:*; style-src 'self' 'unsafe-inline'; script-src 'self'`). Verify thumbnails (`_capacitor_content_` URLs) still load. Move `INTERNET` to the debug manifest (live reload only) if no network feature is planned. File names are rendered through Angular interpolation, which is escaped (no `innerHTML` use was found).
- **Verification:** a release APK with no `INTERNET` and a CSP still loads the UI and thumbnails. DevTools shows no CSP violations.

## SEC-10 · CI/CD supply-chain and gating · **Medium** · Defect

- **Where:** [build-and-distribute.yml](./.github/workflows/build-and-distribute.yml), [build-firebase-apk.yml](./.github/workflows/build-firebase-apk.yml).
- **Findings:**
  1. `build-and-distribute.yml:4` runs on **every push to any branch** and uploads a debug APK to testers using repository secrets. There is no lint or test step, so broken builds can be distributed.
  2. Third-party actions use mutable tags (`wzieba/Firebase-Distribution-Github-Action@v1`, `android-actions/setup-android@v3`, `actions/*@v4`) and are not pinned to commit SHAs.
  3. `build-firebase-apk.yml:20` uses **Node 18**, but the repository requires `^22.22.3 || ^24.15.0 || >=26` ([package.json:28](./package.json)), and `build-and-distribute.yml:29` uses `'22'` (resolves to the latest 22.x, acceptable).
  4. `build-firebase-apk.yml:82` runs tests with `|| true`, so a red test suite never blocks a release.
  5. `build-and-distribute.yml:44` uses `npm ci --legacy-peer-deps`, which can hide peer-dependency conflicts that matter after the Angular 22 upgrade.
  6. Neither workflow installs the `saf-file-ops` dependencies before `npm run build`, whose `prebuild` hook runs `npm --prefix ./saf-file-ops run build` (needs `rimraf`, `tsc`, `rollup`). Whether `npm ci` at the root installs a `file:` package's devDependencies should be verified; the CODE_REVIEW tells readers to install both manually (Risk).
  7. The SDK step installs platforms 33 and 34 (lines 50-54) while the app compiles against 35 (36 after NAT-01), and installs an NDK that no module uses.
  8. No concurrency control, no dependency review, no `npm audit`, and no caching of Gradle.
- **Recommendation:** a single `ci.yml` (PR and push: install, lint, unit tests headless, production build, `npm audit`, `gradlew lint assembleDebug`) and a separate `release.yml` (tags only, protected environment with required reviewers, signed AAB). Pin actions by SHA. Use Node 24.15+ read from `.nvmrc` or `engines`. Remove `|| true`.
- **Verification:** a PR with a failing test fails CI. The release workflow cannot run from a non-protected branch.

## SEC-11 · Destructive operations have no undo or trash · **Low** · Optional

- **Where:** [category-detail.page.ts:470-506](./src/app/category-detail/category-detail.page.ts), [MediaFileOperations.kt:40-44](./saf-file-ops/android/src/main/java/com/mycompany/saffileops/MediaFileOperations.kt).
- **Observation:** delete is permanent (`File.delete()`), guarded by one confirmation. Android 11+ offers `MediaStore.createTrashRequest` (recoverable for about 30 days).
- **Recommendation:** use the trash on API 30+ (also NAT-04). Optional but a significant safety improvement for a file manager.

---

## Positive controls observed (keep)

- Release build enables R8 and `shrinkResources` ([build.gradle:47-48](./android/app/build.gradle)). ProGuard keep rules are present for Capacitor, the app and the plugin.
- `FileProvider` is not exported. The activity `exported="true"` is only for the launcher intent filter.
- Cleartext traffic is not enabled, and there is no `usesCleartextTraffic`.
- `google-services.json`, `signing.properties` and keystore patterns are gitignored. The signing config reads environment variables or an untracked file, not committed secrets.
- Names rendered through Angular templates are escaped. No `innerHTML`, `bypassSecurityTrust*` or `eval` were found.
