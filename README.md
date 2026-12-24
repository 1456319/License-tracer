# Method Trace for Android

Method Trace reads APKs and lists direct DEX references to selected Android billing, licensing, activity-close and process-exit APIs. Use it on software you own or have permission to inspect. Scans run locally and are capable of tracing even highly obfuscated licensure values and tangental checks straight to the source. It can then output an analysis and change values within the app, preventing the app from closing itself and modifying any values hunted down. 

## Try the preview

1. Open [Android checks](https://github.com/1456319/License-tracer/actions/workflows/android.yml) and choose a successful run for the revision you want. Sign in to GitHub to download its **Method-Trace** artifact.
2. Extract the ZIP and install the APK on an ARM64 Android phone or x86-64 emulator. The preview has its own package ID and uses the generated Android test signing key. It can coexist with the older Lovable build. Different CI builds can have different keys. Removing a previous preview to install another deletes that preview’s local reports.
3. In **Inspect**, tap **Import APK** for an individual file, or **Choose installed app** to search visible launcher apps. Android must permit reading the APK. An installed scan includes readable base and split APKs. A file scan covers only the file selected.
4. Open **Explore APK findings**, filter or search, and select a finding. **DEX evidence** gives a code-unit offset within the containing method. **Direct callers** lists independent references. Tap **Save method** to bookmark it.
5. Switch reports in **Library**. **Settings** lets you hide examples and check Android engine availability. A separate, optional root diagnostic runs only on explicit request. Neither scan path uses root.

**Version 1.0.1 (3)** is a standalone test build. The original ZIP at the repository root is historical. Expo Go and web previews cannot load this custom Android engine.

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
