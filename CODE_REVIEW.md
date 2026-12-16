# Ionic App Review

**Review date:** 2026-12-16  
**Scope:** Static review of the Ionic/Angular application, Android configuration, and local `saf-file-ops` plugin. No source code changes were made as part of the review.

## Executive summary

The app has a solid foundation: standalone/lazy-loaded routes, Angular signals, Ionic UI components, and native SAF file operations. The highest-priority concerns are:

1. Production build scripts do not reliably build the local native plugin before bundling the app.
2. Angular 18 is unsupported, and the Android project configuration lags the Capacitor 8 requirements.
3. Category query failures can be shown as an empty category instead of an error.
4. Large categories can request and render up to 10,000 files at once.
5. Storage permissions and native file operations need a deliberate Android scoped-storage strategy.

## 1. Areas of improvement

### Build reliability — high priority

`build:prod` invokes Angular directly, while the local `saf-file-ops` package must first be built to generate its `dist` entry points. The Android build scripts call `build:prod`, so a clean build can fail with `Could not resolve "saf-file-ops"`.

Running `npm run prepare:plugins` before `npm run build:prod` allowed the production web build to succeed. The `prebuild:prod` lifecycle script now prepares the plugin automatically before production and Android builds. Install the root and `saf-file-ops` dependencies before building.

References: [package.json](./package.json)

### Permission and native storage strategy — high priority

The Android manifest declares `MANAGE_EXTERNAL_STORAGE`, and the native plugin opens the all-files access settings screen on Android 11+. This may be appropriate for a file manager, but it should be an explicit product and distribution-policy decision. Prefer SAF-granted access for operations that can work with user-selected folders, and use broad access only where core features require it.

The native operations also rely on `MediaStore.MediaColumns.DATA` and filesystem paths. These are brittle under scoped storage. Review the use of `ContentResolver` and persisted SAF URIs for file operations, and test permission behavior across supported Android versions.

References: [AndroidManifest.xml](./android/app/src/main/AndroidManifest.xml), [StorageStatsPlugin.java](./android/app/src/main/java/io/ionic/starter/StorageStatsPlugin.java), [MediaFileOperations.kt](./saf-file-ops/android/src/main/java/com/mycompany/saffileops/MediaFileOperations.kt)

### Error and empty states — high priority

When a category query fails, `loadFiles()` clears the files array and sets an error message. The template does not display that message; with permission still granted, the empty-state condition can instead show “No [category]”. Distinguish query errors from a successful empty result and provide a retry action.

**Follow-up:** The category page now displays query errors with a retry action and reserves the empty state for successful queries with no files.

References: [category-detail.page.ts](./src/app/category-detail/category-detail.page.ts), [category-detail.page.html](./src/app/category-detail/category-detail.page.html)

### Large-library performance — high priority

The category service requests up to 10,000 files, and the page sorts and renders the returned list. Large libraries can make loading, scrolling, and selection slow, especially when thumbnails are present. Consider paging or virtualization, lazy thumbnail loading, and native-side sorting/pagination.

Native statistics also iterate over MediaStore results. Avoid repeating full scans unnecessarily, and ensure query failures are not presented as valid zero-sized categories.

References: [filesystem.service.ts](./src/app/core/services/filesystem.service.ts), [category-detail.page.ts](./src/app/category-detail/category-detail.page.ts), [StorageStatsPlugin.java](./android/app/src/main/java/io/ionic/starter/StorageStatsPlugin.java)

## 2. Updates and upgrades

- **Angular:** Installed Angular is 18.2.x, with NgRx 18 and TypeScript 5.4. Angular 18 is unsupported according to the [Angular release support schedule](https://angular.dev/reference/releases). Plan a staged migration to a currently supported Angular major, aligning Angular CLI/build packages, NgRx, TypeScript, and lint dependencies at each step.
- **Ionic and Capacitor:** Ionic 8 and Capacitor 8 are already in use; the priority is completing the current Capacitor 8 native migration and keeping supported patches current.
- **Android toolchain:** The app currently has compile/target SDK 35, AGP 8.6.1, Gradle 8.7, and Kotlin 2.0.21. Capacitor's [v8 upgrade guide](https://capacitorjs.com/docs/updating/8-0) calls for SDK 36, AGP 8.13.0, Gradle 8.14.3, and Kotlin 2.2.20. Min SDK 24 and Java 21 are already aligned. Upgrade and validate the Android toolchain before relying on native release builds.
- **Platform scope:** The local SAF plugin implementation is Android-only. If iOS is in scope, plan an iOS implementation or make unsupported operations explicit in the app.

References: [package.json](./package.json), [variables.gradle](./android/variables.gradle), [android/build.gradle](./android/build.gradle), [gradle-wrapper.properties](./android/gradle/wrapper/gradle-wrapper.properties)

## 3. Removal or consolidation opportunities

- `AppComponent` contains a permission flow that appears unused; permission handling is also implemented on the dashboard/category pages. Remove or consolidate it after confirming no callers depend on it.
- `FilesystemService.loadRecentMedia()` is a stub returning an empty list. Implement it or remove it and any actions/selectors that only support it.
- The NgRx explorer state/effects are registered, but current routes expose only dashboard and category pages. Confirm whether the explorer is planned; otherwise remove the dormant state/effect paths. Avoid maintaining two file-browsing flows without a clear product need.
- Remove duplicate derived state such as `totalFilesInStorage` where `files().length` already provides the value.
- Once native flows are stable, replace verbose diagnostic `console.log` statements with appropriate structured logging or remove them.
- Consider explicit standalone Ionic component imports instead of broad `IonicModule` imports, measuring bundle impact before and after.

References: [app.component.ts](./src/app/app.component.ts), [filesystem.service.ts](./src/app/core/services/filesystem.service.ts), [app.routes.ts](./src/app/app.routes.ts), [main.ts](./src/main.ts)

## 4. Code optimization

- Dashboard statistics load from both `ngOnInit()` and `ionViewDidEnter()`, causing duplicate initial requests. Preserve refresh-on-return behavior while avoiding the duplicate first load and guarding against overlapping/stale results.
- The dashboard timeout and delayed callbacks are not cancelled when the page is destroyed or a newer request begins. Use cancellable timers/request state or equivalent safeguards.
- Category sorting copies and sorts the full array. This is acceptable for small collections, but should be revisited alongside pagination/virtualization for large collections.
- Native category-size helpers catch query exceptions and can return zero-sized results. Surface query failures instead of presenting incomplete values as successful statistics.
- Production build reports component stylesheet budget warnings: dashboard CSS is 15.07 KB and category-detail CSS is 13.01 KB, above the 8 KB warning budget. Reduce duplicated animation/skeleton rules and share repeated styles.

References: [dashboard.page.ts](./src/app/dashboard/dashboard.page.ts), [category-detail.page.ts](./src/app/category-detail/category-detail.page.ts), [StorageStatsPlugin.java](./android/app/src/main/java/io/ionic/starter/StorageStatsPlugin.java), [dashboard.page.scss](./src/app/dashboard/dashboard.page.scss), [category-detail.page.scss](./src/app/category-detail/category-detail.page.scss)

## 5. UI and user experience

- Present permission denied, loading, query error, and successful empty results as distinct states, with a relevant next action for each.
- Add search and useful filters for large categories. Make sort direction explicit and consider a compact bulk-action toolbar that works on narrow screens.
- Respect `prefers-reduced-motion`; both primary screens use multiple entrance, hover, and shimmer animations.
- Review global selectors that assign colors to every `div`, `span`, and paragraph. Prefer Ionic theme variables and scoped styles to avoid unintended overrides.
- Test accessibility: color contrast, screen-reader announcements during loading and operations, focus behavior, and touch target sizes.
- Avoid haptics on every successful stats load; retain them for deliberate user actions where they add feedback.

References: [global.scss](./src/global.scss), [dashboard.page.scss](./src/app/dashboard/dashboard.page.scss), [category-detail.page.scss](./src/app/category-detail/category-detail.page.scss)

## 6. Other recommendations

- Validate unknown category route values and show a useful not-found/redirect state instead of attempting a native query with an invalid category.
- Use a consistent native operation error model so partial bulk-operation results are clear and recoverable.
- Add Android device/emulator coverage for permissions, MediaStore access, SAF folder persistence, cancellation, and partial copy/move/delete failures.
- Keep the dashboard storage breakdown clear about which data is included; media/download categories may not account for all used storage.

## Validation performed

- `npm run lint` — passed.
- `npm test -- --watch=false` — did not start: Angular CLI could not find the configured `@angular/build:karma` builder. Align the test builder with the installed Angular builder package.
- `npm run build:prod` — initially failed because `saf-file-ops` had not been built. After `npm run prepare:plugins`, the production web build succeeded with the stylesheet budget warnings noted above.
- Android builds were not run.

At the time of this original review, `package-lock.json` already contained user changes. The upgrade follow-up extended it for the new dependency graph rather than reverting those changes.

## Upgrade follow-up — Angular 22

The review above records the original baseline. The framework/tooling upgrade has since been applied:

- Angular 22.3.3, Angular CLI/build 22.3.1, NgRx 22.0.1, Ionic 9.1.0, and Capacitor 8 are installed.
- Angular 22's compiler requires TypeScript `>=6.0 <6.1`, so the workspace uses TypeScript 6.0.2 as the `typescript` API package and TypeScript 7.0.2 as the standalone compiler (`@typescript/native`). Keep both aliases unless the Angular compiler peer range changes.
- Angular 22 requires Node `^22.22.3 || ^24.15.0 || >=26.0.0`. The machine's default Node 24.11.1 is too old; validation used Node 24.15.0.
- ESLint 10 and angular-eslint 22 use a flat config. The old `.eslintrc.json` was replaced with [eslint.config.js](./eslint.config.js), preserving the existing Angular rules. Root import/jsdoc plugins with ESLint 9-only peer ranges were removed; the local plugin's TypeScript-ESLint tools are pinned to 8.72.2 to avoid pulling in a prerelease TypeScript 7.1 peer.
- The unused, deprecated `@angular/animations` and the test-only `@angular/platform-browser-dynamic` dependency were removed. Test setup now uses `@angular/platform-browser/testing`; Karma/Jasmine dependencies and the Angular 22 `polyfills` array format were added.
- The Browserslist targets and TypeScript `paths` mapping were updated for Angular 22. The old browser targets blocked production compilation.

### Remaining compatibility concerns

- Install a supported Node version before running the Angular CLI; the system's Node 24.11.1 fails the CLI version check.
- The Android SDK/AGP/Gradle/Kotlin upgrades listed above remain outstanding, and no Android native build was run. Those platform versions may still block Capacitor 8 Android builds.
- The Karma suite now starts and executes 18 tests, but 7 fail: three `CategoryDetailPage` tests, two `StoragePermissionService` tests, and two `FilesystemService` tests. Their spies do not intercept Capacitor-registered native plugin methods in the browser test runtime. The original test command could not start, so these failures were not measurable at baseline.
- Production build still reports the existing stylesheet budget warnings for dashboard and category-detail styles.

### Upgrade validation

- Root and `saf-file-ops` clean installs — passed with lockfiles.
- `npm run build` — passed, including the local plugin build and production Angular build.
- `ng build --configuration development` — passed.
- `npm run lint` and `npm --prefix ./saf-file-ops run eslint` — passed.
- TypeScript 7.0.2 `tsc --noEmit` for app and specs — passed.
- `npm test -- --watch=false --browsers=ChromeHeadless` — 11 passed, 7 failed as described above.
