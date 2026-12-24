# Architecture
- The phone app lives in `expo/` and uses Expo Router with native tabs and platform-specific web tabs; the project targets a native mobile app, not a website.
- Keep sample analysis and persisted local preferences behind `expo/lib/inspection.ts`; sample evidence must never be presented as a real APK scan or successful root access.
- Native APK analysis and MP Manager integration require a separate native implementation; do not silently substitute sample results for uploaded or installed apps.
