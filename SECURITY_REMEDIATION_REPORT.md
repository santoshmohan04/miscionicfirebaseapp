# Security Remediation Report

**Repository:** `miscionicfirebaseapp`  
**Branch:** `app-angular-upgrade`  
**Date:** 2026-12-16  
**Scope:** Dependency security remediation; no application behavior changes

## Summary

The critical production Capacitor vulnerability is remediated and verified:

- `@capacitor/android`, `@capacitor/core`, and `@capacitor/cli` are now **8.7.1**.
- The root production dependency audit reports **0 vulnerabilities**.
- The complete `saf-file-ops` audit reports **0 vulnerabilities**.
- Capacitor Android sync and the `saf-file-ops` TypeScript/Rollup build pass.
- The root development audit still reports **7 moderate findings**, all in the Karma test-tooling dependency chain. They have no safe in-major fix in the current Angular 22 toolchain. No `npm audit fix --force` was run.

This resolves the critical production finding, but does **not** make the entire dependency audit clean. Unit tests also remain at their previously reported result of 15 passing and 7 failing.

## Dependency versions

| Package | Before | After |
|---|---:|---:|
| Root `@capacitor/android` | 8.5.0 | 8.7.1 |
| Root `@capacitor/core` | 8.5.0 | 8.7.1 |
| Root `@capacitor/cli` | 8.5.0 | 8.7.1 |
| `saf-file-ops` Android/core build dependencies | 8.0.0 | 8.7.1 |
| Root `typescript-eslint` | 8.72.2 | 8.76.0 |
| Plugin `@typescript-eslint/eslint-plugin` / `parser` | 8.72.2 | 8.76.0 |
| Plugin `rimraf` | 5.0.10 | 6.1.5 |
| Plugin `rollup` | 4.54.0 | 4.71.1 |
| Plugin `prettier-plugin-java` | 2.7.7 | 2.12.0 |

Other vulnerable transitive dependencies were updated by non-forced audit fixes, including `cross-spawn` 7.0.6 → 7.1.2, root `rollup` 4.22.4 → 4.71.1, `postcss` 8.4.41 → 8.5.35, `tar` 7.5.22 → 8.1.9, `@xmldom/xmldom` 0.9.11 → 0.9.12, and `fast-uri` 3.1.5 → 3.1.9. Plugin Java-parser-related vulnerable dependencies were removed from its resolved tree by the plugin tooling updates.

Angular, Ionic, NgRx, and their major versions were not downgraded or changed. The lockfiles were regenerated and clean `npm ci` installs completed for both packages.

## Capacitor and plugin compatibility

The Capacitor-scoped `npm ls` checks pass with exit code 0:

- Root `@capacitor/android`, `@capacitor/core`, and `@capacitor/cli` resolve to 8.7.1.
- `@capacitor/android@8.7.1` requires `@capacitor/core@^8.7.0`, satisfied by 8.7.1.
- Installed official plugins (`app`, `filesystem`, `haptics`, `keyboard`, `preferences`, and `status-bar`) declare core peers of `>=8.0.0`; they resolve against the single deduplicated core 8.7.1.
- `saf-file-ops` retains its `@capacitor/core@^8.0.0` peer range, which accepts 8.7.1. Its Android/core development dependencies now use `^8.7.1`, and its build passes against those versions.

`npx cap sync android` completed successfully and detected all seven Android plugins, including `saf-file-ops`.

The unrestricted `npm ls --all` still exits nonzero due to non-Capacitor tree problems (extraneous local-plugin tooling and invalid/missing TypeScript/native alias-related entries). The focused Capacitor listings show no duplicate or incompatible Capacitor versions. This broader tree hygiene was not changed as part of this dependency-security scope.

## Vulnerability results

| Audit | Before remediation | After remediation |
|---|---|---|
| Root full audit | 26 findings: 2 critical, 6 high, 18 moderate | 7 moderate; 0 critical/high |
| Root production (`--omit=dev`) | 1 critical | **0** |
| `saf-file-ops` full audit | 21 findings: 2 critical, 11 high, 8 moderate | **0** |

The corporate npm registry’s audit endpoint returned HTTP 400. Audits were therefore run against `https://registry.npmjs.org`.

### Remaining root development findings

The remaining moderate findings are confined to the Karma test-runner chain: `@angular/build` → `karma` → `glob`/`rimraf`/`minimatch`, plus `karma-jasmine` and `karma-jasmine-html-reporter`.

The public audit metadata reports no fix for parts of this chain. Its suggested `@angular/build@19.1.9` resolution would downgrade the project from Angular 22, and the suggested `karma-jasmine@0.3.8` is a major-version change in the wrong direction. Neither is compatible with the stated constraints. These findings are documented rather than suppressed; replacing or upgrading the test runner requires a separate compatibility change.

## Commands executed and results

Node 24.15.0 was invoked from the npm cache because the system Node 24.11.1 does not meet the repository’s declared engine range.

| Command/check | Result |
|---|---|
| Root and plugin `npm audit --json` against configured corporate registry | Failed: Nexus audit endpoint returned HTTP 400 |
| Root and plugin `npm audit --json --registry=https://registry.npmjs.org` (before and after) | Used successfully; counts are summarized above |
| `npm audit fix --registry=https://registry.npmjs.org` (root and plugin) | Applied compatible fixes; no `--force` |
| `npm --prefix saf-file-ops install --save-dev rimraf@^6.1.5 --registry=https://registry.npmjs.org` | Updated plugin cleanup CLI; plugin audit became clean |
| `npm ci --registry=https://registry.npmjs.org` (root and plugin) | Both clean installs completed |
| Capacitor-scoped `npm ls --all` (root and plugin) | Exit 0; one Capacitor core version, no incompatible Capacitor packages |
| Full `npm ls --all` | Still reports unrelated local-plugin/TypeScript tree problems; see compatibility note |
| `npm --prefix saf-file-ops run build` | Pass |
| `npm run lint` | Pass |
| `npm run build:prod` | Pass; two existing component stylesheet budget warnings |
| `npm test -- --watch=false --browsers=ChromeHeadless` | **15 passed, 7 failed** |
| `npm exec -- cap sync android` | Pass |
| `git diff --check` | Pass |

The 7 test failures match the known failing suite recorded in `PRODUCTION_READINESS_REPORT.md`; they concern plugin-web test doubles/spies and permission/query behavior, not dependency installation. No unit-test fixes were included in this dependency-only change.

## Outstanding risks and verification limits

1. **Development audit:** 7 moderate Karma-chain findings remain; root `npm audit` therefore exits nonzero. Root production audit and all plugin audit results are clean.
2. **Unit tests:** 7 of 22 continue to fail as previously documented.
3. **Full `npm ls --all`:** unrelated invalid/extraneous/missing entries remain even though Capacitor-scoped listings are clean.
4. **Native Gradle build:** not run because no JDK or Android SDK was available. Capacitor Android sync passed, but `assembleDebug`/release build compatibility is not established by this report.
5. **Production Angular build:** succeeds with pre-existing component stylesheet budget warnings for the dashboard and category-detail pages.

## Files changed

- `package.json` and `package-lock.json`
- `saf-file-ops/package.json` and `saf-file-ops/package-lock.json`
- This report
