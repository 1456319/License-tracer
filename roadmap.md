# Method Trace verification

- [x] Recover the Expo screens, native Android module and dependency lock from the archive’s matching source revision.
- [x] Connect the system file chooser and searchable installed-app list to the same scan controller.
- [x] Show the actual engine, device and optional root diagnostic state in the UI.
- [x] Separate examples from APK reports and test filtering, retention, cancellation and storage errors.
- [x] Add an Android build check and synthetic emulator workflow.
- [ ] Validate on a physical Pixel 10 Pro with a known local APK, a split package and a document provider. Test cancellation during a long scan and verify that the previous report remains selected.
- [ ] Check the optional root permission prompt on a device with a root manager. Verify denial never prevents an ordinary scan.

Runtime tracing, Java decompilation, MP Manager and Shizuku are outside this build. Direct API references alone cannot establish why an app exited.
