import { Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';
import { retryLoad, continueWithoutSaving, cancelScan, inspectApk, useInspection } from '@/lib/inspection';
import { nativeInspection, nativeUnavailableReason } from '@/lib/native-inspection';

export function AnalysisActions() {
  const state = useInspection();
  const disabled = !nativeInspection || !state.loaded || state.root === 'checking';
  const { progress } = state;
  if (!state.loaded && state.storageError) return <View className="gap-item">
    <Text accessibilityLiveRegion="polite" className="text-destructive">Could not load saved reports. Retry or work temporarily without replacing them.</Text>
    <AnalysisButton label="Retry loading reports" onPress={() => { void retryLoad(); }} />
    <AnalysisButton label="Continue without saving" secondary onPress={continueWithoutSaving} />
  </View>;
  return <View className="gap-item">
    {state.scanning ? <View accessibilityLiveRegion="polite" className="bg-muted rounded-control p-inset gap-item">
      <Text className="text-[15px] font-medium text-foreground">{progress?.stage ?? 'Inspecting APK'}</Text>
      {progress && progress.total > 0 ? <Text className="text-[13px] text-muted-foreground">DEX {progress.current} of {progress.total}</Text> : null}
      <Text className="text-[13px] leading-[20px] text-muted-foreground">Keep Method Trace open. Only completed scans are saved.</Text>
      <AnalysisButton label="Cancel scan" onPress={cancelScan} secondary />
    </View> : <>
      <AnalysisButton label="Import APK" disabled={disabled} onPress={() => {
        void inspectApk().then(ok => { if (ok) router.navigate('/(tabs)/inspect'); });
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
