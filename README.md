# Method Trace for Android

Method Trace inspects local Android packages for direct DEX references to selected billing, licensing, activity-close and process-exit APIs. Use it on apps you own or have permission to inspect. Reports show where a reference occurs and which methods directly call the containing method. Static references alone cannot establish why an app exited or whether a licensing decision succeeded. This preview has no runtime tracing or value editing engine.

## Try the preview

1. Download [Method-Trace.apk](https://github.com/1456319/License-tracer/releases/latest/download/Method-Trace.apk) from the [latest GitHub release](https://github.com/1456319/License-tracer/releases/latest). The release also includes the APK checksum and signing certificate fingerprint.
2. Install the APK on an ARM64 Android phone or x86-64 emulator. The preview has its own package ID and uses the generated Android test signing key. It can coexist with the older Lovable build. Different CI builds can have different keys. Removing a previous preview to install another deletes that preview’s local reports.
3. In **Inspect**, tap **Import APK** for an individual file, or **Choose installed app** to search visible launcher apps. Android must permit reading the APK. An installed scan includes readable base and split APKs. A file scan covers only the file selected.
4. Open **Explore APK findings**, filter or search, and select a finding. **DEX evidence** gives a code-unit offset within the containing method. **Direct callers** lists independent references. Tap **Save method** to bookmark it.
5. Switch reports in **Library**. **Settings** lets you hide examples and check Android engine availability. A separate, optional root diagnostic runs only on explicit request. Neither scan path uses root.

New installations start with no APK selected. To try sample data, tap **Open sample workspace**. If saved reports cannot be loaded, tap **Retry loading reports** or **Continue without saving**. Temporary scans and bookmarks disappear when the app closes. Reopen the app to load the original workspace. If only some reports load, Method Trace shows how many it recovered. **Replace saved copy with recovered reports** discards the unreadable entries and their bookmarks. **Continue without saving** keeps the original copy intact.

**Version 1.0.4 (6)** is a standalone test build. The original ZIP at the repository root is historical. Expo Go and web previews cannot load this custom Android engine.

## Use from MP Manager

1. Install the Method Trace preview alongside a version of MP Manager that supports [third-party file actions](https://github.com/AbdurazaaqMohammed/MP-Manager/blob/main/docs/THIRD_PARTY_PLUGINS.md).
2. In MP Manager, go to **Tools → Plugins**, find **Inspect with Method Trace**, and enable it after verifying the signing certificate. A preview signed with a different key needs a fresh trust decision. The standalone launcher still works.
3. Select **one .apk file** in MP Manager's file menu, choose **Inspect with Method Trace**, then confirm **Scan APK**. Method Trace opens its usual report. No extra file picker or root check is required.
4. Open **Explore APK findings** to view the report. Use **Library** for earlier scans. The action uses the selected file only, even if the package has other splits. Archives such as APKS and XAPK are unsupported.

If the action is hidden, check **Tools → Plugins**, the file extension and the file-menu visibility settings. The file needs a temporary Android read grant. Copying a large APK needs free cache space. A failed import keeps the previous report selected. If the shared file is still pending, tap **Retry shared APK**. File copying has its own 90-second deadline. If a file provider stalls, cancel and try a local copy.

## Automatic APK releases

A successful Android workflow on `main` or `release/android` publishes a new GitHub release after the emulator checks pass. Each release has its own tag and the same asset name, `Method-Trace.apk`. The download link above follows the latest release. A failed check leaves the previous release available. Pull request builds and local Gradle builds do not publish. You can also run **Method Trace Android** manually on either release branch.

## Build and verify

Use Node 24, Bun, JDK 17 and the Android SDK. From the repository root run the following commands.

```sh
cd expo
bun install --frozen-lockfile
bun run test
bun run typecheck
bunx expo prebuild --platform android --no-install
cd android
NODE_ENV=production ./gradlew :app:assembleRelease -PreactNativeArchitectures=arm64-v8a,x86_64
```

The APK is under `expo/android/app/build/outputs/apk/release/`. For development with a connected Android device, run `bun run android` from `expo/`. For the storage and scan-controller tests alone, Node 24 can run `node --test tests/*.test.mjs` there without installing app dependencies.

The [workflow](.github/workflows/android.yml) checks version metadata, native module discovery, packaged scanner classes and APK signing. Its emulator test uses a generated launcher APK with one known close reference. See the [functional audit](ANALYSIS.md) for scope, checks and remaining limits.
