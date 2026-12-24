# Functional audit of Method Trace

## What shipped

The historical [repository snapshot](https://github.com/1456319/License-tracer/tree/7ee57f9a3402438dd71bc9ed378167e2999eaf7e) contains a ZIP with one compiled APK and two Markdown files. The APK identifies itself as Method Trace 1.0.0, Android version code 2. Its SHA-256 is `7b9653a2eae7ce0a69ff0775f9bca2154a97df01009847485479bacfbbcf5dd4`.

The prior report searched for vehicle and OCR features. This project inspects Android API references. The matching Lovable project has source revision `7b3abb3e01d3f624e168efe8ebd1dcb9187290d4`, the same prefix as the archive name, and the same Expo identity as the APK. The restored source includes the Expo UI and local Kotlin/Java module. The launcher image comes from the original APK’s 432-pixel PNG resource. Editor-only wrappers, unused template screens and store materials are excluded.

Run `python3 expo/tests/android/verify-apk.py License-Logic-Tracer-7b3abb3.zip` from the root. In the original archive, the first DEX contains MethodTrace, installedApps, pickApk and requestRoot. The second contains both scanner stage strings. The Hermes bundle contains the import button and report view, but lacks the installed-app and root-check buttons. These markers establish packaging. The old APK’s behavior on a phone remains unverified.

## Findings and repairs

| Priority | Observed in the recovered source | Repair and regression check |
| --- | --- | --- |
| High | Only the file picker was reachable. The installed-app API had no screen. | [Scan actions](expo/components/analysis-actions.tsx) open the system chooser or [installed app search](expo/app/installed.tsx). Both run through the [same controller](expo/lib/inspection-store.ts). The emulator fixture has a known method and caller. |
| High | Library called all packages examples, hid reports when examples were hidden and claimed there were no imports. | [Library](expo/app/(tabs)/library/index.tsx) separates reports from samples. Test hiding samples, switching reports, reloading and evicting old bookmarks. |
| High | A listener setup exception could leave scanning locked. A late native result could replace the workspace after cancellation. | Listener setup is inside the cleanup boundary. Cancellation wins over late completion. Validate source kind, package name, IDs, DEX membership, offsets, caller shapes and size before accepting a report. |
| Medium | Settings, About and Connection always reported a demo. | Read engine availability, device information and version metadata at runtime. Root status starts unchecked and is session-only. No scan invokes the diagnostic. |
| Medium | Independent caller sites looked like an ordered execution path. No-caller and truncation cases were silent. | [Method details](expo/app/method/%5Bid%5D.tsx) label static DEX evidence and list separate direct callers. No synthetic source lines or runtime paths are generated for scans. |
| Medium | Previously there was no repeatable Android build in GitHub. | [Android CI](.github/workflows/android.yml) installs locked dependencies, runs tests and both type checks, verifies Expo module registration, builds a separate preview, checks packaged content and tests a generated APK on an emulator. |

## Limits to keep in view

- The [scanner](expo/modules/method-trace/android/src/main/java/app/methodtrace/DexScanner.java) counts matching instructions, not unique methods. Calls to billing APIs can be routine purchases. Closing an activity can be normal navigation. Missing matches cannot rule out licensing or exit logic.
- Coverage is limited to selected direct DEX references and one level of exact-signature callers. Reflection, dynamic loading, native libraries, virtual dispatch and server-side decisions can hide behavior. This build does not perform cryptographic analysis, patch APKs or execute inspected code.
- Scans cap each APK at 200 MiB, each DEX at 32 MiB, aggregate DEX content at 96 MiB, and findings at 1,000. Analysis has a 90-second cooperative time limit, excluding file selection and copying. A finding shows at most 100 caller sites.
- The device keeps up to three reports within a combined 480,000-character budget. Oversized reports are rejected. Eviction also removes associated bookmarks. An Android storage failure leaves changes in memory with a visible warning.
- The [test suite](expo/tests/inspection.test.mjs) exercises scan state and persistence with synthetic inputs. The [emulator test](expo/tests/android/smoke.py) exercises the packaged UI. See the workflow for the result at a specific commit. Physical-device and root-manager checks remain in the [roadmap](roadmap.md).
