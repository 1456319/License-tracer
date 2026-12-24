import { FlatList, Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';
import { GlassButton } from '@/components/ui/GlassButton';
import { Icon, PackageIdentity, SampleNotice, ScreenActions, useContentInsets } from '@/components/inspection-ui';
import { choosePackage, packages, setSamplesVisible, useInspection, selectFindings } from '@/lib/inspection';
import { useThemeColors } from '@/lib/theme';
import { EmptyState } from '@/components/native';
import { useToast } from '@/components/ui/Toast';
export default function LibraryScreen() {
  const state = useInspection();
  const c = useThemeColors();
  const toast = useToast();
  return <><ScreenActions /><FlatList className="bg-background flex-1" data={state.samplesVisible ? packages : []} keyExtractor={app => app.id} contentContainerStyle={{ ...useContentInsets(), paddingHorizontal: 20 }} contentInsetAdjustmentBehavior="automatic"
    ListHeaderComponent={<View className="mb-group"><Text className="text-[15px] leading-[22px] text-muted-foreground mb-group">An APK. Its methods. The whole picture.</Text><View className="bg-terminal rounded-card p-margin gap-inset"><Icon name="shippingbox" size={28} color={c.signal} /><Text className="text-[22px] font-semibold text-terminal-foreground">Your inspection bench.</Text><Text className="text-[13px] leading-[20px] text-terminal-muted">Choose an example to explore its method evidence. Installed apps and APK imports need the native Android connection.</Text><GlassButton label="View connection requirements" prominent onPress={() => router.push('/connection')} fullWidth /></View><View className="flex-row items-center mt-group"><Text className="text-[17px] font-semibold text-foreground flex-1">Example packages</Text>{state.samplesVisible ? <Pressable disabled={!state.loaded} accessibilityRole="button" onPress={() => { setSamplesVisible(false); toast.show({ message: 'Examples hidden', action: { label: 'Undo', onPress: () => setSamplesVisible(true) } }); }} className="min-h-[44px] pl-item justify-center active:opacity-60"><Text className="text-[13px] text-primary">Clear examples</Text></Pressable> : null}</View></View>}
    renderItem={({ item }) => <Pressable disabled={!state.loaded} accessibilityRole="button" accessibilityLabel={`Inspect ${item.name}`} onPress={() => { choosePackage(item.id); router.navigate('/(tabs)/inspect'); }} className="mb-item bg-card rounded-card p-inset gap-inset active:opacity-70"><PackageIdentity appId={item.id} trailing /><View className="flex-row gap-stack"><Text className="text-[12px] text-muted-foreground flex-1">v{item.version} · {item.size}</Text>{state.selectedAppId === item.id ? <Text className="text-[12px] text-primary font-medium">Current package</Text> : <Text className="text-[12px] text-muted-foreground">{selectFindings(item.id).length} example methods</Text>}</View><Text className="text-[12px] text-muted-foreground">{item.date}</Text></Pressable>}
    ListEmptyComponent={<EmptyState title="The bench is clear" description="Open the example packages to explore Method Trace." action={{ label: 'Restore examples', onPress: () => setSamplesVisible(true) }} />}
    ListFooterComponent={<View className="mt-inset gap-group"><SampleNotice /><View className="flex-row items-start gap-item py-inset"><Icon name="lock" size={20} color={c.mutedForeground} /><Text className="flex-1 text-[13px] leading-[20px] text-muted-foreground">No real APKs have been imported. No root permissions have been requested.</Text></View></View>}
  /></>;
}
