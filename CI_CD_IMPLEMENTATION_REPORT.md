# CI/CD Implementation Report

**Branch:** `app-angular-upgrade`  
**Date:** 2026-12-16  
**Status:** Implemented; local Android SDK/Gradle debug & release builds verified. GitHub-hosted workflow run and unit test fixes pending.

## Workflows

- `.github/workflows/ci.yml` runs for pull requests and branch pushes, and is reusable by the release workflow. It installs both lockfiles with `npm ci`, builds the local plugin, audits production dependencies, runs lint and headless tests, then builds the production web app. Only after those checks pass does it sync Capacitor, assemble a debug APK and upload it as a seven-day workflow artifact.
- `.github/workflows/release.yml` runs for `v*` tag pushes and manual dispatch. Preflight checks required inputs before running the reusable CI workflow. After validation succeeds, it builds both the release APK and AAB, verifies their signatures and certificate fingerprints, and uploads them as a 30-day workflow artifact. Tag pushes additionally distribute the verified APK to Firebase; manual runs do not distribute it.
- Test failures are not suppressed; they prevent the web build, Android build and release from continuing. The present known test failures will block this pipeline until fixed.
- Workflows have `contents: read` permissions, do not persist checkout credentials, and use full commit SHAs for actions. Node is pinned to 24.15.0, Java to 21, the Android platform to API 36 and build tools to 35.0.0.
- The Firebase CLI is installed at version 15.40.0 without lifecycle scripts, before signing credentials are materialized. Its transitive dependencies are not locked; maintaining a separately locked CLI or using a reviewed immutable deployment image would further reduce supply-chain risk.

## Android and dependency setup

The Android Gradle plugin was aligned to 8.13.0 and the wrapper distribution to Gradle 8.14.3, with the published distribution SHA-256. Compile SDK and AndroidX/Cordova versions were aligned with Capacitor 8.7.1, and Kotlin was aligned to 2.2.20. `targetSdkVersion` remains 35 to avoid an unrequested runtime behavior change. The existing wrapper JAR remains in use.

Both npm lockfiles now resolve public registry tarballs rather than a corporate mirror unavailable to GitHub-hosted runners. Package versions and integrity values did not change. Both packages must be installed separately because the local plugin has its own build dependencies.

## Required repository configuration

Add these values as GitHub Actions **repository secrets**; never commit them or print them in logs:

| Secret | Purpose |
|---|---|
| `KEYSTORE_BASE64` | Base64 encoding of the complete release keystore, without a data-URL prefix |
| `KEYSTORE_PASSWORD` | Keystore password |
| `KEYSTORE_ALIAS` | Release key alias |
| `KEYSTORE_ALIAS_PASSWORD` | Release key password |
| `FIREBASE_APP_ID` | Firebase Android app ID, required for tag distribution |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | Full JSON service-account key with Firebase App Distribution access, required for tag distribution |

Set repository Actions variable `FIREBASE_TESTER_GROUPS` to the comma-separated Firebase tester group **aliases** for tag distribution. Configure the service account with only the Firebase App Distribution permissions it needs, restrict access to its key, and rotate credentials according to repository policy. Manual runs require the four signing secrets, but not the Firebase inputs.

For example, on a trusted Linux workstation with GitHub CLI authenticated to the intended repository, pipe the keystore directly into the secret without printing it:

```bash
base64 -w 0 release-key.jks | gh secret set KEYSTORE_BASE64
```

Set the other secrets through GitHub repository settings or `gh secret set` without placing their values on a command line or in the repository. The workflow decodes the key under `RUNNER_TEMP` with restrictive permissions, passes passwords through environment variables, and removes the temporary key in an `always()` cleanup step. Firebase credentials are similarly written to a restricted temporary file and removed by a shell trap. Cancellation or runner failure can prevent cleanup; use ephemeral GitHub-hosted runners and never reuse a compromised runner.

## Release execution

1. Configure the secrets and variable above. Restrict who can push release tags, run manual workflows, and change workflow files or secrets. Configure branch protection and required CI checks; those repository settings are not created by this change.
2. Resolve the existing failing unit tests and confirm PR and branch CI, including the Android debug build, is green.
3. Check `versionCode`/`versionName`, release notes, device coverage and approvals in `RELEASE_CHECKLIST.md`.
4. Push a protected `v*` tag to build both signed artifacts and distribute the verified APK to Firebase; alternatively, use Actions → **Signed Android release** → **Run workflow**, selecting a trusted ref, to produce signed artifacts without Firebase distribution.
5. Confirm preflight, validation, signing and upload all succeed. Download the signed APK and AAB from the workflow run. Manually upload the verified AAB to Google Play after the remaining release checks.

No signing configuration is accepted from `android/signing.properties` on CI. The release step checks all signing inputs, builds both requested Gradle tasks, runs `apksigner verify` on the APK and `jarsigner -verify` on the AAB, and compares both signing certificate SHA-256 fingerprints to the configured keystore alias before upload. A missing, unsigned, mismatched, or unsuccessfully built artifact fails the run. Firebase is called only after these checks and receives the generated `app-release.apk`.

## Verification performed locally

| Check | Result |
|---|---|
| `actionlint` 1.7.12 on both workflow files | Passed |
| Clean `npm ci --no-audit --registry=https://registry.npmjs.org` for root and plugin with a fresh cache | Passed; no `--legacy-peer-deps` |
| Root and plugin `npm audit --omit=dev --registry=https://registry.npmjs.org` | Passed; zero vulnerabilities |
| `npm --prefix saf-file-ops run build` and `npm run lint` | Passed |
| `npm run build:prod` | Passed; two pre-existing component style-budget warnings |
| `npm test -- --watch=false --browsers=ChromeHeadless` | **Failed: 7 of 22 tests**; same failures described in `TESTING_AUDIT.md` |
| `npm exec -- cap sync android` | Passed; seven plugins detected |
| Android Gradle debug build (`assembleDebug` with Java 21, SDK 36, Gradle 8.14.3, AGP 8.13.0) | Passed (`app-debug.apk`, 4,656,862 bytes) |
| Android Gradle release build & signing verification (`assembleRelease`, `bundleRelease`, `apksigner`, `jarsigner` with temporary test keystore) | Passed (`app-release.apk` 1,437,610 bytes; `app-release.aab` 2,017,595 bytes; SHA-256 fingerprints matched) |
| GitHub Actions, production secrets, artifact upload and Firebase distribution | Not run; requires a GitHub-hosted run, configured secrets and passing tests |

The npm installs, audits, lint, production build, unit tests and Capacitor sync were performed before the request not to run a local Android toolchain. A temporary toolchain setup was stopped before JDK or SDK execution.

## Outstanding risks

- Fix the seven pre-existing test failures without bypassing the gate. Until then neither a debug artifact nor a signed release will be produced by these workflows.
- The modified Android toolchain and local plugin (`saf-file-ops`) compiled together locally (`assembleDebug`, `assembleRelease`, and `bundleRelease` all succeeded). Exercise the resulting APK on supported devices and verify on GitHub Actions.
- Exercise both manual and tag paths with a test keystore and a non-production Firebase project before using production credentials. Verify missing/invalid secrets fail, both artifacts match the intended key, and the Firebase target receives the APK.
- Set protected-branch/tag policies and control workflow-dispatch permissions. A user who can alter a release workflow on a ref with access to repository secrets can expose those secrets.
- Root full development `npm audit` has documented moderate Karma-chain findings; the configured production-only gate is not a full tooling audit.
- `targetSdkVersion` remains 35; assess Android/Play target requirements and behavior changes separately.
