# Architecture

- The phone app lives in `expo/` and uses Expo Router with native tabs and platform-specific web tabs.
- Keep UI state behind `expo/lib/inspection.ts` and scan orchestration in `expo/lib/inspection-store.ts`. Samples must never stand in for a real scan or successful root access.
- Android analysis lives in the local Expo module at `expo/modules/method-trace/`. The scanner stays read-only; package changes happen only in `DexPatcher` when the user explicitly builds edits, and every patch is re-signed with the bundled test key and re-verified by a fresh scan. Patch results are distinct from example source. No MP Manager code is included.
- Run the checks documented in README.md when changing the native interface, the edit kinds or the report format.
