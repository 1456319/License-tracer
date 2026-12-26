# Method Trace for Android

Method Trace inspects local Android packages for direct DEX references to selected billing, licensing, activity-close and process-exit APIs. Use it on apps you own or have permission to inspect. Reports show where a reference occurs and which methods directly call the containing method; static references alone cannot establish why an app exited or whether a licensing decision succeeded. On top of that read-only index, **Method Trace can actually change the values it finds**: from a finding's DEX evidence you can re-value a constant (including const-string text), remove an API call, or invert a conditional comparison — then build a patched APK that is signed with the built-in test key and re-verified by a fresh scan before it is reported. There is still no runtime tracing or execution of inspected code.

## Try the preview

1. Open [Android checks](https://github.com/1456319/License-tracer/actions/workflows/android.yml) and choose a successful run for the revision you want. Sign in to GitHub to download its **Method-Trace** artifact.
2. Extract the ZIP and install the APK on an ARM64 Android phone or x86-64 emulator. The preview has its own package ID and uses the generated Android test signing key. It can coexist with the older Lovable build. Different CI builds can have different keys. Removing a previous preview to install another deletes that preview’s local reports.
3. In **Inspect**, tap **Import APK** for an individual file, or **Choose installed app** to search visible launcher apps. Android must permit reading the APK. An installed scan includes readable base and split APKs. A file scan covers only the file selected.
4. Open **Explore APK findings**, filter or search, and select a finding. **DEX evidence** lists the containing method's instructions with their offsets; rows marked **EDIT** accept one of three size-preserving changes: **Set to…** a new constant value or replacement text, **Remove call** (the invoke becomes nops), or **Invert comparison** (the branch condition is flipped). Plan one or more edits, tap **Patch APK**, and Method Trace rebuilds the DEX, rewrites the APK, signs it with its test key and re-scans the result — the **Patched APK verified** card shows exactly what changed, and the re-scan report appears in **Library** as "… (patched)". Every other code-unit offset stays valid because edits never change instruction sizes; values that do not fit an instruction are rejected up front. A patched copy installs as a separate app and never replaces the original. Split packages cannot be patched yet.
5. **Direct callers** lists independent references. Tap **Save method** to bookmark it.
6. Switch reports in **Library**. **Settings** lets you hide examples and check Android engine availability. A separate, optional root diagnostic runs only on explicit request. Neither scan path uses root.

**Version 1.1.0 (5)** is a standalone test build. The original ZIP at the repository root is historical. Expo Go and web previews cannot load this custom Android engine.
New installations start with no APK selected. To try sample data, tap **Open sample workspace**. If saved reports cannot be loaded, tap **Retry loading reports** or **Continue without saving**. Temporary scans and bookmarks disappear when the app closes. Reopen the app to load the original workspace.

## Build and verify

Use Node 24, Bun, JDK 17 and the Android SDK. From the repository root run the following commands.

```sh
cd expo
bun install --frozen-lockfile
bun run test
bun run typecheck
bunx expo prebuild --platform android --no-install
cd android
./gradlew :method-trace:testReleaseUnitTest
NODE_ENV=production ./gradlew :app:assembleRelease -PreactNativeArchitectures=arm64-v8a,x86_64
```

The APK is under `expo/android/app/build/outputs/apk/release/`. For development with a connected Android device, run `bun run android` from `expo/`. For the storage and scan-controller tests alone, Node 24 can run `node --test tests/*.test.mjs` there without installing app dependencies. `:method-trace:testReleaseUnitTest` builds a DEX in memory and exercises the patch engine end to end: value edits, call removal, branch inversion, error codes, signature stripping, `resources.arsc` alignment and a signed artifact verified by `apksig`'s verifier.

The [workflow](.github/workflows/android.yml) checks version metadata, native module discovery, packaged scanner and patcher classes, runs the patch engine unit tests and checks APK signing. Its emulator test uses a generated launcher APK with one known close reference and one known constant: the test plans a value edit, builds the patched APK on device and confirms the re-scanned report shows the new value. See the [functional audit](ANALYSIS.md) for scope, checks and remaining limits.
