# UI/UX Audit

**Repository:** `miscionicfirebaseapp` · **Branch:** `app-angular-upgrade` · **Date:** 2026-12-16
Read-only audit. Finding types: **Defect** (confirmed from templates, styles or code), **Architecture**, **Risk** (needs device or visual verification), **Optional**.

**Method and limits:** static review of templates, styles and services, plus unit and build output. The app was **not** run on a device or emulator (no Android SDK here), and no screenshots were taken. Visual and gesture claims are therefore either directly derivable from code or marked Risk.

## Screen inventory

| Screen | Route | Files |
|---|---|---|
| Dashboard (storage overview, categories, largest files, recommendations, theme popover) | `/dashboard` (default) | [dashboard.page.html](./src/app/dashboard/dashboard.page.html), `.ts`, `.scss` |
| Category detail (list/grid, sort, selection, rename/copy/move/delete/share/open) | `/category/:type` | [category-detail.page.html](./src/app/category-detail/category-detail.page.html), `.ts`, `.scss` |
| Theme popover | modal from dashboard | [theme-toggle.component](./src/app/shared/components/theme-toggle/theme-toggle.component.ts) |
| Exit-confirmation alert | hardware back on the dashboard | [app.component.ts:64-103](./src/app/app.component.ts) |
| File details modal | **not reachable** | [file-details.component.ts](./src/app/file-explorer/components/file-details/file-details.component.ts) |
| Explorer, recent view, paste UI | **not routed** | see ARCHITECTURE_AUDIT.md DEAD-01 |

---

## UI-01 · Dashboard "Largest Files" and "Recommendations" widgets can never render · **High** · Defect

- **Where:** [dashboard.page.html:160](./src/app/dashboard/dashboard.page.html) `*ngIf="largestFiles.length > 0"`; [dashboard.page.html:190](./src/app/dashboard/dashboard.page.html) `*ngIf="recommendations.length > 0"`; signals declared at [dashboard.page.ts:77, 329](./src/app/dashboard/dashboard.page.ts).
- **Current implementation:** `largestFiles` and `recommendations` are signals (functions). The template reads `.length` of the function (always 0) instead of `largestFiles().length`. `strictTemplates` does not flag it because functions have a `length` property.
- **Problem:** the condition is always false. The feature is fetched (`StorageStats.getLargestFiles`, `dashboard.page.ts:225`) and computed, but never shown. TODO.md lists the largest-file list as implemented.
- **Impact:** a dashboard feature is invisible to users, and its native query runs for nothing on every load.
- **Recommendation:** call the signals (`largestFiles().length > 0`). Then fix the secondary defects that would surface:
  1. `getCategoryIcon()` returns an ionicons data-URI (`dashboard.page.ts:398-403`) and the template appends `'-outline'` (line 176). Likewise `rec.icon + '-outline'` (line 203). Both produce invalid icon names. Bind `[name]` to a registered icon name, or `[icon]` to the imported SVG.
  2. `<div [routerLink]>` (line 172) is not keyboard-focusable. Use `<a>` or `ion-item button`.
  3. `rec.action` ("Review Large Files" etc.) is computed (`dashboard.page.ts:338-392`) but never rendered, and has no handler. Either render a real action or remove the field.
  4. Largest-file taps navigate to the category list, not to the file. Consider opening or highlighting the file.
- **Dependencies/Risks:** none; the widgets will appear for the first time, so run a visual pass (UI-05, UI-09).
- **Verification:** a component test with stats and largest files asserts the widgets render. A device check.

## UI-02 · Viewport disables pinch-zoom and forces a light colour scheme · **High** · Defect

- **Where:** [index.html:10-11](./src/index.html): `<meta name="color-scheme" content="light">`, and `viewport ... maximum-scale=1.0, user-scalable=no`.
- **Problem:** `user-scalable=no` and `maximum-scale=1` prevent zoom (WCAG 2.x SC 1.4.4 Resize Text). Android WebView honours it. `color-scheme: light` conflicts with the dark theme: native form controls, scrollbars and the WebView default background stay light until the class-based theme applies.
- **Impact:** accessibility failure for low-vision users, and a possible white flash or mismatch in dark mode.
- **Recommendation:** remove `maximum-scale` and `user-scalable`. Use `<meta name="color-scheme" content="light dark">`. Set a meaningful `<title>` (currently "Ionic App").
- **Verification:** Android accessibility scanner. Pinch-zoom works. Launch in dark mode with no white flash.

## UI-03 · Dashboard conflates "permission needed" with every other failure · **Medium** · Defect

- **Where:** [dashboard.page.ts:79, 114-120, 160, 166, 192-193](./src/app/dashboard/dashboard.page.ts); [dashboard.page.html:59-73](./src/app/dashboard/dashboard.page.html).
- **Current implementation:** one boolean `error` is set for denied permission, a permission-check exception, a stats failure and the 5 s timeout. The only error UI says "Storage Access Required" with a "Grant Permission" button.
- **Problem:** a native query failure, or a slow load beyond 5 s, tells the user to grant a permission they have already granted. The category page, by contrast, distinguishes permission, query-error (with Retry) and empty (commit `1024983`).
- **Impact:** inconsistent patterns, and misleading guidance and no retry for real errors. This is the dashboard counterpart of CODE_REVIEW section 5, "distinct states".
- **Recommendation:** a `state` signal: `'loading' | 'ready' | 'permission' | 'error'`, with Retry on `error` and the native error text. Reuse one shared state-view component on both pages (UI-10).
- **Verification:** component tests per state. A device test with permission revoked, and with a forced query failure.

## UI-04 · Row entrance animation delays hide most of long lists · **High** · Defect (same root cause as PERF-02)

- **Where:** [category-detail.page.html:152](./src/app/category-detail/category-detail.page.html), [category-detail.page.scss:450-453, 594-602](./src/app/category-detail/category-detail.page.scss).
- **Impact:** row *i* stays transparent for `i × 30 ms` (row 1 000 = 30 s). Users scrolling a large category see empty space and think the list is broken. See PERF-02 for the fix.

## UI-05 · No reduced-motion support; many infinite animations · **Medium** · Defect

- **Where:** no `prefers-reduced-motion` rule exists in the repository. Infinite animations: `shimmer` (5 uses in each page), `float`, `sparkle`, `bounce`, `pulse` ([category-detail.page.scss:149-370](./src/app/category-detail/category-detail.page.scss), [dashboard.page.scss:63-273, 729](./src/app/dashboard/dashboard.page.scss)). Entrance animations (`fadeIn`, `slideUp`, `scaleIn`, `slideInLeft`, `rotateIn`, `expandWidth`) run on every load. Circular progress animates over 1 s ([circular-progress.component.ts:69](./src/app/shared/components/circular-progress/circular-progress.component.ts)).
- **Impact:** vestibular and motion-sensitivity users have no way to reduce motion. Low-end devices spend GPU time on decorative animation. CODE_REVIEW section 5 also asks for this.
- **Recommendation:** a global `@media (prefers-reduced-motion: reduce)` block that sets `animation: none !important; transition: none !important` for decorative classes, and stops the infinite loops. Keep skeletons static. Android's "Remove animations" setting is surfaced to WebView via this media query.
- **Verification:** enable "Remove animations" in Android developer options and confirm no motion.

## UI-06 · Theme implementation: inconsistencies and startup behaviour · **Medium** · Defect and Risk

- **Where:** [global.scss:36-88](./src/global.scss), [theme.service.ts:28-135](./src/app/core/services/theme.service.ts), [theme-toggle.component.scss:121](./src/app/shared/components/theme-toggle/theme-toggle.component.scss), [app.component.ts:50-58](./src/app/app.component.ts).
- **Findings:**
  1. *(Defect)* `global.scss:75-81` forces `color: var(--ion-text-color)` on every `div`, `span`, `p` and heading. This overrides component colours (for example text on gradient cards, coloured badges, buttons' inner spans) and works against Ionic theming. CODE_REVIEW section 5 flags it. `ion-back-button` is forced visible with `!important` (84-88).
  2. *(Defect)* The theme toggle popover uses `@media (prefers-color-scheme: dark)` (`theme-toggle.component.scss:121`), so it follows the OS, while the app follows the user's saved choice. With OS=dark and app=light the popover renders dark-on-light.
  3. *(Defect)* The default is `'light'` ("Default to light instead of auto", `theme.service.ts:33`), so a first launch ignores the system theme, and a stored invalid value is cast without validation.
  4. *(Risk)* Startup order: the theme is applied only after an async preference read, so the first paint is light (flash) for dark users. Also `applyTheme('auto')` can run before `setupSystemThemeListener()` assigns `darkModeMediaQuery` (lines 28-50, 119-125), and setting `'auto'` when it is already `'auto'` does not re-trigger the effect. So *auto* might start light on a dark system. Needs a device check.
  5. *(Defect)* The status bar style is never synced with the theme ([app.component.ts:50-58](./src/app/app.component.ts) only sets `overlay: false`), so status-bar icons can be unreadable in the opposite theme.
  6. *(Risk)* With `targetSdk 35`, Android 15 enforces edge-to-edge, and `setOverlaysWebView({overlay:false})` may no longer apply. Content may draw under the status or navigation bar. `viewport-fit=cover` is set. Verify safe-area handling on an Android 15/16 emulator (relates to NAT-01).
  7. Theme transitions animate `background-color` on `ion-item` and others (`global.scss:66-72`), which is wasteful on long lists.
- **Recommendation:**
  - Remove the blanket colour rule and rely on Ionic variables.
  - Drive all components from `.ion-palette-dark` or the app class, never the OS media query once the user has chosen.
  - Default to `auto`. Apply the stored theme synchronously from `localStorage` in `index.html` or `provideAppInitializer` before first paint.
  - Sync `StatusBar.setStyle` on each change. Handle insets with `--ion-safe-area-*`.
- **Verification:** on a device matrix of OS light, OS dark and each app setting, record first-frame colours and the status bar.

## UI-07 · Android touch and navigation behaviour · **Medium** · Defect (back) and Architecture (gestures)

- **Where:** [category-detail.page.html:15-32, 68-76](./src/app/category-detail/category-detail.page.html); [app.component.ts:64-83](./src/app/app.component.ts).
- **Findings:**
  1. *(Defect)* Selection mode can only be entered through the overflow popover ("Select files", line 27). There is no long-press to select, which is the standard Android file-manager gesture.
  2. *(Defect)* In selection mode the hardware or gesture **Back** leaves the page (the global handler only treats the dashboard specially) instead of first clearing the selection. Users lose their selection and context.
  3. *(Architecture)* The action bar shows five text buttons (Rename, Copy, Move, Delete, Share) inside the sort bar. They wrap on narrow screens (`.file-controls { flex-wrap: wrap }`, `category-detail.page.scss:383-388`), and Delete is the same weight as Share. A bottom action bar (or contextual toolbar replacing the title) with icons, a count and a danger-coloured Delete would be clearer.
  4. *(Defect)* Several tap targets are below 44-48 dp: the 36 px `min-height` (scss:105) and 40 px (scss:388). The dashboard buttons use 44 px.
  5. *(Optional)* The slide-to-reveal gesture only offers Share. It is hidden in selection mode and is hard to discover.
  6. After any operation `loadFiles()` clears the selection (`category-detail.page.ts:261`), so after a partial failure the user cannot retry the remaining files without reselecting.
- **Recommendation:** add long-press selection, a Back handler that exits selection mode (`Platform.backButton` at higher priority, registered while the page is active), a contextual action bar, 48 dp targets, and preserve the failed items in the selection.
- **Verification:** a device test with gesture navigation and three-button navigation.

## UI-08 · Sort affordance is misleading; no search or filter · **Medium** · Defect and Optional

- **Where:** [category-detail.page.html:54-66](./src/app/category-detail/category-detail.page.html); [category-detail.page.ts:114-132](./src/app/category-detail/category-detail.page.ts).
- **Problem:** the active sort always shows a down-arrow, but Name sorts ascending (A-Z) and Size and Date sort descending. There is no way to reverse the order. There is no search or filter, which CODE_REVIEW section 5 recommends for large categories.
- **Recommendation:** an explicit direction toggle that matches the icon, plus a search field (native-side filtering after PERF-01).

## UI-09 · Accessibility gaps · **Medium** · Defect

- **Where and what:**
  - Images: `ion-img` has no `alt` ([category-detail.page.html:155, 184](./src/app/category-detail/category-detail.page.html)). Decorative thumbnails should have `alt=""`. Otherwise use the file name.
  - Progress visuals: [circular-progress.component.ts:14-38](./src/app/shared/components/circular-progress/circular-progress.component.ts) is an SVG with no `role="img"` or `aria-label`/`aria-valuenow`. The breakdown bar uses `title` only ([dashboard.page.html:119-128](./src/app/dashboard/dashboard.page.html)). The storage-card bar has no semantics.
  - Loading and result announcements: skeleton blocks have no `aria-busy` or live region. Operation results use blocking alerts, which TalkBack does announce. The inline "Working..." has `role="status"` (good, line 70).
  - Keyboard and switch access: `div[routerLink]` (UI-01) and the clickable `.file-item-animated` rows depend on `ion-item button`, which is fine.
  - Contrast: category colours and gradients (for example `#fee140` on `#fa709a`) were not measured, and the forced global text colour (UI-06) overrides intended colours (Risk).
  - Zoom is disabled (UI-02).
- **Recommendation:** add roles and labels, a live region for loading and results, and run the Accessibility Scanner and TalkBack on both pages. Add `axe-core` checks to component tests.
- **Verification:** TalkBack walkthrough of every screen. Scanner report with 0 errors.

## UI-10 · Inconsistent loading, empty, error and permission patterns · **Medium** · Architecture

| State | Dashboard | Category |
|---|---|---|
| Loading | Skeleton | Skeleton (different markup and duplicated CSS) |
| Permission denied | Shared "error" block (also used for failures, UI-03) | Dedicated state |
| Query error + Retry | **Missing** | Present |
| Empty | **None** (zero-size categories show nothing special) | Present, but the copy "Files you download or create will appear here" is wrong for Images, Videos and Audio |
| Truncation (10 000 cap) | n/a | **Not communicated** |
| Operation progress | n/a | Disabled buttons and "Working..." text only. No progress or cancel |
| Operation result | n/a | Blocking `ion-alert` even for success. A toast would be lighter |

- **Recommendation:** one reusable state-view component (`loading | empty | error | permission`) with consistent copy and actions. Use toasts for success, alerts for destructive confirmations and partial failures, and a progress sheet for long operations (after NAT-03). Tailor empty-state copy per category.

## UI-11 · Responsive and layout behaviour · **Low** · Risk (static review only)

- **Observations:** the only media query in the app is `prefers-color-scheme` (in the theme toggle). The dashboard uses fixed three-column grids for quick stats ([dashboard.page.scss:78, 313](./src/app/dashboard/dashboard.page.scss)) with long values such as "119.24 GB", which may truncate or wrap at 320-360 dp. The category grid uses `repeat(auto-fill, minmax(130px, 1fr))` (good). Tablets, foldables and landscape have no max-width container or multi-pane layout. The manifest handles orientation changes itself (`configChanges`), so no recreation occurs.
- **Recommendation:** test 320, 360, 412 dp, landscape and a tablet emulator. Add breakpoints for the quick-stats grid. Consider a max content width on tablets.

## UI-12 · Navigation and naming consistency · **Low** · Defect

- The dashboard card says "Downloads", but the underlying stats field is `documentsSize` (ARCH-05). Native `zip` and `apps` categories exist in constants but not in the UI.
- The launcher label is `miscionicfirestore` ([strings.xml](./android/app/src/main/res/values/strings.xml)) while the Capacitor app name is "Miscioni File Manager" ([capacitor.config.ts:5](./capacitor.config.ts)).
- The exit confirmation compares `router.url` to `/dashboard` exactly ([app.component.ts:75](./src/app/app.component.ts)), so a query string or fragment would skip the dialog.
- The haptic tap fires on every successful stats load ([dashboard.page.ts:181-186](./src/app/dashboard/dashboard.page.ts)), including automatic reloads on app resume. Haptics should be for user-initiated actions (also CODE_REVIEW section 5).
- The dashboard's `getCategoryRoute` fallback is `/explorer`, which does not exist (`dashboard.page.ts:422`).

## UI-13 · Destructive-action confirmation copy · **Low** · Optional

- Delete says "Permanently delete N selected files?" without a size summary or file names; it is acceptable. Combining it with a trash option on Android 11+ (SEC-11) would reduce risk. Replace dialogs ("Replace existing files?") do list conflicting names; good.

---

## What works well

- The category page has distinct permission, error-with-retry, empty and loading states, and recent unit tests cover them.
- Operations disable controls while busy (`operationBusy`) and prevent double submission.
- Theme options include Light, Dark and Auto, persisted via Capacitor Preferences, with a popover UI.
- Pull-to-refresh and the Android exit-confirmation pattern are present.
