import type { ReactNode } from 'react';
import { Platform, Pressable, ScrollView, Text, View, type ColorValue } from 'react-native';
import { router, Stack } from 'expo-router';
import { SymbolView, type SFSymbol, type AndroidSymbol } from 'expo-symbols';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ZoomLink } from '@/components/ui/ZoomLink';
import { HeaderActions, platformStackOptions } from '@/components/native';
import { readable } from '@/lib/layout';
import { symbolProps } from '@/lib/symbols';
import { useThemeColors } from '@/lib/theme';
import { type Finding, packages, useInspection } from '@/lib/inspection';
import { locationLabel } from '@/lib/scan-report';

export function Icon({ name, size = 22, color, android }: { name: SFSymbol; size?: number; color?: ColorValue; android?: AndroidSymbol }) {
  const c = useThemeColors();
  return <SymbolView {...symbolProps(name, { android })} size={size} tintColor={color ?? c.foreground} />;
}
export function ScreenStack({ title }: { title: string }) {
  const c = useThemeColors();
  return <Stack screenOptions={{ ...platformStackOptions, headerShown: true, headerShadowVisible: false, headerStyle: { backgroundColor: c.background }, headerTintColor: c.foreground, headerTitleStyle: { color: c.foreground, fontWeight: '600', fontSize: 22 }, contentStyle: { backgroundColor: c.background } }}>
    <Stack.Screen name="index" options={{ title }} />
  </Stack>;
}
export function ScreenActions() {
  return <HeaderActions actions={[{ icon: 'info.circle', label: 'About Method Trace', onPress: () => router.push('/about') }]} />;
}
export function useContentInsets() {
  const insets = useSafeAreaInsets();
  return { ...readable, paddingTop: 8, paddingBottom: Platform.OS === 'web' ? 116 + insets.bottom : 32 + insets.bottom };
}
export function Page({ children, testID }: { children: ReactNode; testID?: string }) {
  return <ScrollView testID={testID} className="flex-1 bg-background" contentInsetAdjustmentBehavior="automatic" contentContainerStyle={useContentInsets()}>{children}</ScrollView>;
}
export function SectionTitle({ title, action, onPress }: { title: string; action?: string; onPress?: () => void }) {
  return <View className="flex-row items-center gap-item mb-item">
    <Text accessibilityRole="header" className="text-[17px] font-semibold text-foreground flex-1">{title}</Text>
    {action && onPress ? <Pressable onPress={onPress} accessibilityRole="button" className="min-h-[44px] justify-center pl-item active:opacity-60"><Text className="text-[13px] text-primary font-semibold">{action}</Text></Pressable> : null}
  </View>;
}
export function CategoryBadge({ category }: { category: string }) {
  return <View className="self-start bg-secondary rounded-control px-stack py-inline"><Text className="text-[11px] font-medium text-secondary-foreground">{category}</Text></View>;
}
export function SampleNotice({ compact = false, appId }: { compact?: boolean; appId?: string }) {
  const c = useThemeColors();
  const state = useInspection();
  const report = state.reports.find(r => r.app.id === (appId ?? state.selectedAppId));
  return <View className="flex-row items-start gap-stack">
    <Icon name="info.circle" size={15} color={c.mutedForeground} />
    <Text className="flex-1 text-[13px] leading-[19px] text-muted-foreground">{report ? `Static APK references. ${report.methodsScanned.toLocaleString()} methods inspected across ${report.dexEntries.length} DEX files. Not proof of execution or complete coverage.` : compact ? 'Example APK · read-only evidence' : 'Sample workspace. These are illustrative methods, not results from an imported APK.'}</Text>
  </View>;
}
export function PackageIdentity({ appId, trailing = false }: { appId: string; trailing?: boolean }) {
  const c = useThemeColors();
  const app = packages.find(p => p.id === appId) ?? packages[0];
  return <View className="flex-row items-center gap-item">
    <View className="w-[52px] h-[52px] rounded-control bg-secondary items-center justify-center"><Icon name={app.icon} size={26} color={c.primary} /></View>
    <View className="flex-1 gap-inline"><Text className="text-[17px] font-semibold text-foreground">{app.name}</Text><Text className="text-[12px] text-muted-foreground font-mono">{app.packageName}</Text></View>
    {trailing ? <Icon name="chevron.right" size={18} color={c.mutedForeground} /> : null}
  </View>;
}
export function FindingRow({ finding, saved = false }: { finding: Finding; saved?: boolean }) {
  const c = useThemeColors();
  return <ZoomLink href={{ pathname: '/method/[id]', params: { id: finding.id } }} accessibilityLabel={`Open ${finding.method}`}>
    <View className="flex-row items-start gap-item py-inset min-h-[96px]">
      <View className="w-[40px] h-[40px] bg-muted rounded-control items-center justify-center"><Icon name={finding.category === 'Licensing' ? 'key' : finding.category === 'Lifecycle' ? 'arrow.triangle.2.circlepath' : 'rectangle.portrait.and.arrow.right'} color={c.primary} size={21} /></View>
      <View className="flex-1 gap-stack">
        <View className="flex-row gap-stack items-center"><Text className="font-mono text-[13px] font-semibold text-foreground flex-1">{finding.method}</Text>{saved ? <Icon name="bookmark.fill" size={15} color={c.primary} /> : null}</View>
        <Text className="text-[13px] text-muted-foreground">{finding.owner}</Text>
        <Text className="text-[12px] text-muted-foreground">{finding.origin === 'apk' ? locationLabel(finding) : `Example line ${finding.line}`}</Text>
        <CategoryBadge category={finding.category} />
      </View>
      <View className="pt-stack"><Icon name="chevron.right" size={16} color={c.mutedForeground} /></View>
    </View>
  </ZoomLink>;
}
export function Separator() { return <View className="h-hairline bg-border ml-[52px]" />; }
export function EmptyWorkspace({ onRestore }: { onRestore: () => void }) {
  const c = useThemeColors();
  return <View className="px-margin py-pause gap-group items-center">
    <View className="w-[80px] h-[80px] rounded-hero bg-secondary items-center justify-center"><Icon name="scope" size={36} color={c.primary} /></View>
    <Text className="text-[22px] font-semibold text-foreground text-center">A clear workspace.</Text>
    <Text className="text-[15px] leading-[22px] text-muted-foreground text-center">Import an APK through Android connection, or explore the example methods.</Text>
    <Pressable accessibilityRole="button" onPress={() => router.push('/connection')} className="min-h-[52px] px-margin rounded-control bg-secondary items-center justify-center active:opacity-80"><Text className="text-[15px] font-semibold text-secondary-foreground">Android connection</Text></Pressable>
    <Pressable accessibilityRole="button" onPress={onRestore} className="min-h-[52px] px-margin rounded-control bg-primary items-center justify-center active:opacity-80"><Text className="text-[15px] font-semibold text-primary-foreground">Open sample workspace</Text></Pressable>
  </View>;
}
