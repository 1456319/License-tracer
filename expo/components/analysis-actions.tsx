import { Pressable, ScrollView, Text, View } from 'react-native';
import { router, useNavigation } from 'expo-router';
import { retryLoad, acceptRecovery, inspectPluginFile, continueWithoutSaving, cancelScan, inspectApk, useInspection } from '@/lib/inspection';
import { nativeInspection, nativeUnavailableReason } from '@/lib/native-inspection';

export function WorkspaceLoading() {
  return <ScrollView className="flex-1 bg-background" contentInsetAdjustmentBehavior="automatic">
    <View className="p-margin"><AnalysisActions /></View>
  </ScrollView>;
}

export function AnalysisActions() {
  const navigation = useNavigation();
  const state = useInspection();
  const disabled = !nativeInspection || !state.loaded || state.root === 'checking';
  const { progress } = state;
  if (!state.loaded && !state.storageError) return <Text className="text-foreground">Loading saved reports…</Text>;
  if (!state.loaded && state.storageError) return <View className="gap-item">
    <Text accessibilityLiveRegion="polite" className="text-destructive">{state.skippedReports
      ? `Recovered ${state.reports.length} of ${state.reports.length + state.skippedReports} reports. Replacing the saved copy will discard skipped reports and their bookmarks. You can keep the original by continuing without saving.`
      : 'Could not load saved reports. Retry or work temporarily without replacing them.'}</Text>
    <AnalysisButton label="Retry loading reports" onPress={() => { void retryLoad(); }} />
    <AnalysisButton label="Continue without saving" secondary onPress={continueWithoutSaving} />
    {state.skippedReports > 0 ? <AnalysisButton label="Replace saved copy with recovered reports" secondary onPress={acceptRecovery} /> : null}
  </View>;
  return <View className="gap-item">
    {state.scanning ? <View accessibilityLiveRegion="polite" className="bg-muted rounded-control p-inset gap-item">
      <Text className="text-[15px] font-medium text-foreground">{progress?.stage ?? 'Inspecting APK'}</Text>
      {progress && progress.total > 0 ? <Text className="text-[13px] text-muted-foreground">DEX {progress.current} of {progress.total}</Text> : null}
      <Text className="text-[13px] leading-[20px] text-muted-foreground">Keep Method Trace open. Only completed scans are saved.</Text>
      <AnalysisButton label="Cancel scan" onPress={cancelScan} secondary />
    </View> : <>
      {state.retryPlugin ? <AnalysisButton label="Retry shared APK" disabled={disabled}
        onPress={() => { if (state.retryPlugin) void inspectPluginFile(state.retryPlugin); }} /> : null}
      <AnalysisButton label="Import APK" disabled={disabled} onPress={() => {
        void inspectApk().then(ok => { if (ok && navigation.isFocused()) router.navigate('/(tabs)/inspect'); });
      }} />
      <AnalysisButton label="Choose installed app" disabled={disabled} secondary onPress={() => router.push('/installed')} />
    </>}
    {!nativeInspection ? <Text className="text-[13px] leading-[20px] text-muted-foreground">{nativeUnavailableReason}</Text> : null}
    {state.scanError ? <Text accessibilityLiveRegion="polite" className="text-[13px] leading-[20px] text-destructive">{state.scanError}</Text> : null}
    {state.storageError ? <Text accessibilityLiveRegion="polite" className="text-[13px] text-destructive">{state.temporary ? 'Temporary workspace. Scans and bookmarks will be lost when you close the app.' : 'Local storage is unavailable. Changes may not survive a restart.'}</Text> : null}
  </View>;
}

export function AnalysisButton({ label, onPress, disabled = false, secondary = false }: {
  label: string; onPress: () => void; disabled?: boolean; secondary?: boolean;
}) {
  const background = disabled ? 'bg-muted' : secondary ? 'bg-secondary active:opacity-70' : 'bg-primary active:opacity-70';
  const foreground = disabled ? 'text-muted-foreground' : secondary ? 'text-secondary-foreground' : 'text-primary-foreground';
  return <Pressable disabled={disabled} accessibilityRole="button" accessibilityState={{ disabled }} onPress={onPress}
    className={`min-h-[52px] rounded-control px-inset py-item items-center justify-center ${background}`}>
    <Text className={`text-[15px] font-semibold ${foreground}`}>{label}</Text>
  </Pressable>;
}
