# Architecture

- The phone app lives in `expo/` and uses Expo Router with native tabs and platform-specific web tabs.
- Keep UI state behind `expo/lib/inspection.ts` and scan orchestration in `expo/lib/inspection-store.ts`. Samples must never stand in for a real scan or successful root access.
- Android analysis lives in the local Expo module at `expo/modules/method-trace/`. Keep native evidence read-only and distinct from example source. No MP Manager code is included.
- Run the checks documented in README.md when changing the native interface or report format.
