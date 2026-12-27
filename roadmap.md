# Method Trace verification

- [x] Recover the Expo screens, native Android module and dependency lock from the archive’s matching source revision.
- [x] Connect the system file chooser and searchable installed-app list to the same scan controller.
- [x] Show the actual engine, device and optional root diagnostic state in the UI.
- [x] Separate examples from APK reports and test filtering, retention, cancellation and storage errors.
- [x] Add an Android build check and synthetic emulator workflow.
- [x] Add a value-editing engine: constant re-valuing (including const-string text), call removal and branch inversion at reported offsets, with an on-device patched-APK build, test-key signing and a re-scan verification report.
- [ ] Validate on a physical Pixel 10 Pro with a known local APK, a split package and a document provider. Test cancellation during a long scan and verify that the previous report remains selected.
- [ ] Check the optional root permission prompt on a device with a root manager. Verify denial never prevents an ordinary scan.
- [ ] Patch a split package by merging its archives without entry-name collisions, and export the patched APK through a share sheet.
- [ ] Compare the locating logic with Lucky Patcher, Morphe and MP Manager and document where pattern-based smali rules could replace manual offsets. (See docs/patching-landscape.md.)

- [x] Register the MP Manager file-menu action and connect it to the scan controller.
- [ ] Verify discovery and certificate confirmation in the installed MP Manager release on a physical Pixel 10 Pro XL. Try cancel, one APK, a repeat scan while Method Trace is running, and a multi-file selection. Only confirmed single-file requests should add reports.

Runtime tracing, Java decompilation and Shizuku are outside this build. Direct API references alone cannot establish why an app exited.
