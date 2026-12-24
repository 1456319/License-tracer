import { Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';
import { GlassButton } from '@/components/ui/GlassButton';
import { cancelScan, inspectApk, useInspection } from '@/lib/inspection';
import { nativeInspection, nativeUnavailableReason } from '@/lib/native-inspection';

export function AnalysisActions() {
  const state = useInspection();
  return <View className="gap-item">
    {state.scanning ? <View accessibilityLiveRegion="polite" className="bg-muted rounded-control p-inset gap-item">
      <Text className="text-[15px] font-medium text-foreground">{state.progress?.stage ?? 'Inspecting APK'}</Text>
      {state.progress && state.progress.total > 0 ? <Text className="text-[13px] text-muted-foreground">DEX {state.progress.current} of {state.progress.total}</Text> : null}
      <Text className="text-[13px] leading-[20px] text-muted-foreground">You can leave this screen and return while the app stays open. Reports are saved only after a complete scan.</Text>
      <GlassButton label="Cancel scan" onPress={cancelScan} fullWidth />
    </View> : <AnalysisButton label="Import APK for inspection" disabled={!nativeInspection || !state.loaded} onPress={() => { void inspectApk().then(ok => { if (ok) router.navigate('/(tabs)/inspect'); }); }} />}
    {!nativeInspection ? <Text className="text-[13px] leading-[20px] text-muted-foreground">{nativeUnavailableReason}</Text> : null}
    {state.scanError ? <Text accessibilityLiveRegion="polite" className="text-[13px] leading-[20px] text-destructive">{state.scanError}</Text> : null}
  </View>;
}

export function AnalysisButton({ label, onPress, disabled = false }: { label: string; onPress: () => void; disabled?: boolean }) {
  return <Pressable disabled={disabled} accessibilityRole="button" accessibilityState={{ disabled }} onPress={onPress} className={`min-h-[52px] rounded-control px-inset py-item items-center justify-center ${disabled ? 'bg-muted' : 'bg-primary active:opacity-70'}`}><Text className={`text-[15px] font-semibold ${disabled ? 'text-muted-foreground' : 'text-primary-foreground'}`}>{label}</Text></Pressable>;
}