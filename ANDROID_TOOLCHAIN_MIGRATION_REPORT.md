# Android Toolchain Migration Report

**Repository:** `miscionicfirebaseapp`  
**Branch:** `app-angular-upgrade`  
**Date:** 2026-12-18  
**Scope:** Capacitor 8 Android toolchain alignment (AGP, Gradle, Kotlin, SDK 36, JDK 21); no file-operation behavior changes.

## Version Changes

| Component | Audit Baseline | Target Baseline | Final State | Location |
|---|---:|---:|---:|---|
| `compileSdkVersion` | 35 | 36 | **36** | `android/variables.gradle` |
| `targetSdkVersion` | 35 | 36 | **36** | `android/variables.gradle` |
| `minSdkVersion` | 24 | 24 | **24** | `android/variables.gradle` |
| Android Gradle Plugin (AGP) | 8.6.1 | 8.13.0 | **8.13.0** | `android/build.gradle` |
| Gradle Wrapper | 8.7 | 8.14.3 | **8.14.3** | `android/gradle/wrapper/gradle-wrapper.properties` |
| Kotlin | 2.0.21 | 2.2.20 | **2.2.20** | `android/build.gradle`, `android/variables.gradle` |
| Java Toolchain / Compatibility | 21 | 21 | **21** | `android/app/build.gradle`, `saf-file-ops/android/build.gradle` |
| Capacitor Android / Core / CLI | 8.5.0 | 8.5.x+ | **8.7.1** | `package.json`, `package-lock.json` |

## Gradle & Module Review

1. **Capacitor 8.7.1 Android baseline:** Inspected `node_modules/@capacitor/android/capacitor/build.gradle`: requires `compileSdk = 36`, `targetSdkVersion = 36`, `minSdkVersion = 24`, AGP `8.13.0`, and `JavaVersion.VERSION_21`.
2. **Root & module alignment:**
   - `android/build.gradle`: declares `ext.kotlin_version = '2.2.20'`, `com.android.tools.build:gradle:8.13.0`, and `org.jetbrains.kotlin:kotlin-gradle-plugin:2.2.20` alongside `com.google.gms:google-services:4.4.0`.
   - `android/variables.gradle`: `targetSdkVersion` updated from `35` to `36`. AndroidX and Cordova versions (`androidxActivityVersion = '1.11.0'`, `androidxAppCompatVersion = '1.7.1'`, `androidxCoordinatorLayoutVersion = '1.3.0'`, `androidxCoreVersion = '1.17.0'`, `androidxFragmentVersion = '1.8.9'`, `androidxWebkitVersion = '1.14.0'`, `cordovaAndroidVersion = '14.0.1'`, `junitVersion = '4.13.2'`, `androidxJunitVersion = '1.3.0'`, `androidxEspressoCoreVersion = '3.7.0'`) match Capacitor 8.7.1 defaults; `coreSplashScreenVersion = '1.2.0'` is retained for `android/app/build.gradle`.
   - `android/app/build.gradle`: targets `JavaVersion.VERSION_21` with `JavaLanguageVersion.of(21)`.
3. **Custom `saf-file-ops/android/build.gradle`:**
   - Scoped `buildscript` with `if (project == rootProject)` so it does not pin conflicting plugin-level AGP/Kotlin classpaths when included as a subproject of `android/`, while still working if built standalone.
   - Inherits `kotlin_version` from `rootProject.ext` when present (fallback `2.2.20`).
   - Removed deprecated `targetSdkVersion` from the library `defaultConfig`.
   - Added `kotlinOptions { jvmTarget = '21' }` to align Kotlin bytecode target with `JavaVersion.VERSION_21`.
4. **ProGuard / R8 & build type separation:**
   - `debug` (`minifyEnabled false`) and `release` (`minifyEnabled true`, `shrinkResources true`, `signingConfig signingConfigs.release`) remain separate in `android/app/build.gradle`.
   - `android/app/proguard-rules.pro` preserves `com.getcapacitor.**`, `@CapacitorPlugin` classes/methods, `io.ionic.starter.**`, `com.mycompany.saffileops.**`, and reflection attributes (`*Annotation*`, `Signature`, `Exceptions`).

## Android 15 / 16 Runtime Implications (`targetSdkVersion = 36`)

- **Edge-to-edge enforcement (API 35+ / 36):** Apps targeting API 36 are edge-to-edge by default (`windowOptOutEdgeToEdgeEnforcement` is ignored on Android 16). Verify on an Android 15/16 device or emulator that Ionic headers/toolbars (`ion-header`, `--ion-safe-area-top`) and bottom bars respect system bar insets and do not overlap the status/navigation bars.
- **Predictive back (API 36):** Predictive back is enabled by default for apps targeting API 36 unless opted out. `AndroidManifest.xml` does not disable it (`enableOnBackInvokedCallback` is unset), and `androidx.activity:activity` 1.11.0 + Capacitor 8 `BridgeActivity` handle back navigation via `OnBackPressedCallback`. Verify back-gesture behavior on Android 15/16 devices.
- **Large-screen / orientation:** `MainActivity` does not lock `screenOrientation`, which is compliant with Android 16 large-screen resizability requirements.
- **Pre-existing manifest lint note:** `android/app/src/main/AndroidManifest.xml` still contains `package="com.miscioni.filemanager"` alongside `namespace "com.miscioni.filemanager"` in `android/app/build.gradle` (AGP logs a recommendation to remove the manifest `package` attribute).

## GitHub Actions Configuration

- `.github/workflows/ci.yml` and `.github/workflows/release.yml` use `actions/setup-java` with `temurin` Java `21`, `android-actions/setup-android`, and `sdkmanager "platforms;android-36" "build-tools;35.0.0"`.
- `ci.yml` runs `assembleDebug` after web validation passes; `release.yml` runs `assembleRelease` and `bundleRelease` with CI signing secrets and verifies signatures with `apksigner` and `jarsigner`.

## Validation Results (Local JDK 21.0.9 + Android SDK 36)

Executed in `android/` with `gradlew.bat --no-daemon assembleDebug lint assembleRelease bundleRelease` (using a temporary test keystore in scratch for release signing; deleted afterwards):

| Check | Result | Output / Notes |
|---|---|---|
| `./gradlew assembleDebug` | **Passed** | `android/app/build/outputs/apk/debug/app-debug.apk` (4,656,858 bytes) |
| `./gradlew lint` | **Passed** | All modules (`:app`, `:saf-file-ops`, `:capacitor-*`) passed |
| `./gradlew assembleRelease` | **Passed** | `android/app/build/outputs/apk/release/app-release.apk` (1,437,606 bytes), R8 minification + resource shrinking |
| `./gradlew bundleRelease` | **Passed** | `android/app/build/outputs/bundle/release/app-release.aab` (2,017,608 bytes), signed |
| Full Gradle run (`829` tasks) | **BUILD SUCCESSFUL** | Duration: `5m 46s` |
