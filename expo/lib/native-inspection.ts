import { NativeModule, requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';
import type { ScanReport } from './scan-report';

export type ScanProgress = { stage: string; current: number; total: number };
export type RootResult = 'granted' | 'denied' | 'timeout' | 'unavailable';
export type InspectionModule = InstanceType<typeof NativeModule<{ onProgress: (progress: ScanProgress) => void }>> & {
  device(): { model: string; manufacturer: string; apiLevel: number };
  pendingPluginFile?(): string | null;
  pickApk(): Promise<string | null>;
  installedApps(): Promise<{ name: string; packageName: string }[]>;
  analyze(source: string, installed: boolean): Promise<ScanReport>;
  cancel(): void;
  requestRoot(): Promise<RootResult>;
};
export const nativeInspection = Platform.OS === 'android' ? requireOptionalNativeModule<InspectionModule>('MethodTrace') : null;
export const nativeUnavailableReason = Platform.OS === 'web'
  ? 'APK inspection runs on Android, not in this view. The Android app must include the Method Trace engine.'
  : Platform.OS !== 'android' ? 'APK inspection requires an Android phone. This device can browse saved reports and examples.'
    : 'This installed version does not contain the Method Trace engine. A new Android installation is needed.';

const messages: Record<string, string> = {
  busy: 'Another operation is running. Wait for it to finish and try again.',
  no_activity: 'Reopen Method Trace and try again.',
  picker_failed: 'Android could not open the file chooser. Check that a files app is available.',
  invalid_report: 'The engine returned an invalid or mismatched report. Your previous reports are unchanged.',
  invalid_apk: 'Choose a readable Android APK file. ZIP archives and app bundles are unsupported.',
  apk_limit: 'This APK exceeds the 200 MB file limit. Choose a smaller APK.',
  dex_limit: 'This package exceeds the DEX size or entry limit. No partial report was saved.',
  instruction_limit: 'This package exceeds the instruction limit. No partial report was saved.',
  finding_limit: 'More than 1,000 API-reference findings were found. No partial report was saved.',
  copy_timeout: 'The file provider did not finish within 90 seconds. Try a local APK copy.',
  provider_busy: 'Previous file providers are still busy. Try again shortly.',
  time_limit: 'The scan reached its 90-second analysis limit. No partial report was saved.',
  no_dex: 'No supported classes.dex files were found. This may be a resource-only split APK.',
  apk_unreadable: 'Android could not read this APK. Import an APK copy you are authorized to inspect instead.',
  memory_limit: 'This APK needs more analysis memory than is available. No partial report was saved.',
  report_limit: 'This report is too large to keep on this device. Existing reports have not been replaced.',
  cancelled: 'Scan cancelled. Your existing reports are unchanged.',
};
export function scanErrorMessage(error: unknown) {
  const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : error instanceof Error ? error.message : '';
  return messages[code] ?? 'The APK could not be inspected. It may be damaged, protected, or use an unsupported DEX format. Choose another APK and try again.';
}
export const rootLabels = {
  unchecked: 'Not checked',
  checking: 'Waiting for root manager…',
  granted: 'Root confirmed for this check',
  denied: 'Root request denied',
  timeout: 'Root check timed out',
  unavailable: 'Root check unavailable',
};
