import { Linking, Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';
import { Icon, Page, SectionTitle } from '@/components/inspection-ui';
import { useThemeColors } from '@/lib/theme';
import { setSamplesVisible, useInspection } from '@/lib/inspection';
import { Toggle } from '@/components/native';
import { useToast } from '@/components/ui/Toast';
export default function SettingsScreen() {
  const c = useThemeColors();
  const state = useInspection();
  const toast = useToast();
  function openSource() { Linking.openURL('https://github.com/AbdurazaaqMohammed/MP-Manager').catch(() => toast.show({ message: 'Could not open GitHub. Try again.' })); }
  return <Page><View className="px-margin gap-group">
    <View className="py-inset flex-row items-center gap-inset"><View className="w-[64px] h-[64px] rounded-card bg-terminal items-center justify-center"><Icon name="scope" size={32} color={c.signal} /></View><View className="flex-1 gap-inline"><Text className="text-[22px] font-bold tracking-[-0.8px] text-foreground">method trace<Text className="text-primary">.</Text></Text><Text className="text-[13px] text-muted-foreground">Read-only APK inspection</Text></View></View>
    <View><SectionTitle title="Android connection" /><View className="bg-card rounded-card px-inset"><Pressable accessibilityRole="button" onPress={() => router.push('/connection')} className="flex-row min-h-[80px] items-center gap-item active:opacity-70"><Icon name="iphone" color={c.primary} /><View className="flex-1 gap-inline"><Text className="text-[15px] font-medium text-foreground">Native analysis engine</Text><Text className="text-[13px] text-muted-foreground">Not connected</Text></View><Icon name="chevron.right" size={18} color={c.mutedForeground} /></Pressable><View className="h-hairline bg-border" /><View className="flex-row min-h-[80px] items-center gap-item"><Icon name="shield" color={c.mutedForeground} /><View className="flex-1 gap-inline"><Text className="text-[15px] font-medium text-foreground">Root access</Text><Text className="text-[13px] text-muted-foreground">Unavailable in this demo</Text></View><Icon name="lock" size={18} color={c.mutedForeground} /></View></View></View>
    <View><SectionTitle title="Workspace" /><View className="bg-card rounded-card p-inset"><Toggle label="Example packages" detail="Show the sample APK workspace" value={state.samplesVisible} disabled={!state.loaded} onChange={setSamplesVisible} /></View><Text className="text-[13px] leading-[20px] text-muted-foreground mt-item">Saved methods and package choices stay on this device. No account is needed.</Text>{state.storageError ? <Text className="text-[13px] text-destructive mt-item">Local storage is unavailable. Changes may not survive a restart.</Text> : null}</View>
    <View><SectionTitle title="Open source" /><Pressable onPress={openSource} accessibilityRole="link" accessibilityLabel="Open MP Manager on GitHub" className="flex-row items-center min-h-[76px] gap-item active:opacity-70"><Icon name="shippingbox" color={c.primary} /><View className="flex-1 gap-inline"><Text className="text-[15px] font-semibold text-foreground">MP Manager</Text><Text className="text-[13px] text-muted-foreground">Proposed Android base · GPL-3.0</Text></View><Icon name="arrow.up.right" android="open_in_new" size={20} color={c.mutedForeground} /></Pressable><Text className="text-[13px] leading-[20px] text-muted-foreground">This interface is not an MP Manager fork yet. Its Android source and root tools are not included.</Text></View>
    <Pressable accessibilityRole="button" onPress={() => router.push('/about')} className="min-h-[52px] bg-muted rounded-control px-inset flex-row items-center gap-item active:opacity-70"><Icon name="info.circle" size={20} color={c.mutedForeground} /><Text className="text-[15px] text-foreground flex-1">About this version</Text><Icon name="chevron.right" size={18} color={c.mutedForeground} /></Pressable>
    <Text className="text-[12px] text-muted-foreground text-center">Method Trace · Interface demo 0.1</Text>
  </View></Page>;
}
