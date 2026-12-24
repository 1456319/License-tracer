import { useRef } from 'react';
import { Text, Pressable, View } from 'react-native';
import { router } from 'expo-router';
import { GlassButton } from '@/components/ui/GlassButton';
import { CategoryBadge, EmptyWorkspace, FindingRow, Icon, PackageIdentity, Page, SampleNotice, ScreenActions, SectionTitle, Separator } from '@/components/inspection-ui';
import { packages, selectFindings, setSamplesVisible, useInspection, isWorkspaceVisible, currentReport } from '@/lib/inspection';
import { AnalysisActions } from '@/components/analysis-actions';
import { useThemeColors } from '@/lib/theme';
import { tick } from '@/lib/haptics';

export default function InspectScreen() {
  const state = useInspection();
  const intent = useRef(0);
  const c = useThemeColors();
  const app = packages.find(p => p.id === state.selectedAppId) ?? packages[0];
  const matches = selectFindings(app.id);
  const report = currentReport();
  const licenses = matches.filter(f => f.category === 'Licensing').length;
  const exits = matches.filter(f => f.category === 'Self-closing').length;
  const openFindings = (category?: string) => { tick(); router.navigate({ pathname: '/(tabs)/findings', params: { category: category ?? 'All', app: app.id, intent: String(++intent.current) } }); };
  return <><ScreenActions /><Page testID="inspect-screen">
    {!isWorkspaceVisible() ? <EmptyWorkspace onRestore={() => setSamplesVisible(true)} /> : <>
      <View className="px-margin">
        <View className="flex-row items-center gap-stack mb-inset"><View className="w-[6px] h-[6px] rounded-full bg-primary" /><Text className="flex-1 text-[13px] text-muted-foreground">Read-only workspace</Text><Text className="text-[11px] text-primary font-semibold bg-secondary px-stack py-inline rounded-control">{report ? 'APK REPORT' : 'DEMO'}</Text></View>
        <Pressable accessibilityRole="button" accessibilityLabel="Change package" onPress={() => router.navigate('/(tabs)/library')} className="active:opacity-70"><PackageIdentity appId={app.id} trailing /></Pressable>
        <View className="flex-row items-center gap-item mt-inset mb-margin"><Text className="text-[12px] text-muted-foreground">Version {app.version}</Text><Text className="text-[12px] text-muted-foreground flex-1">{app.size}</Text><Text className="text-[12px] text-muted-foreground">{report ? 'Static inspection' : 'Example APK'}</Text></View>
      </View>
      <View className="mx-margin bg-terminal rounded-card p-margin gap-inset" style={{ boxShadow: `0px 8px 20px ${c.terminal}18` }}>
        <View className="flex-row items-center gap-stack"><Icon name="scope" size={18} color={c.signal} /><Text className="text-[13px] font-medium text-terminal-foreground flex-1">Analysis snapshot</Text><Icon name="checkmark.circle" size={18} color={c.signal} /></View>
        <View className="gap-stack"><Text className="text-[28px] leading-[34px] font-semibold tracking-[-0.8px] text-terminal-foreground">Follow the logic.</Text><Text className="text-[13px] leading-[20px] text-terminal-muted">From behavior to the method behind it.</Text></View>
        <View className="flex-row gap-stack">
          <Pressable onPress={() => openFindings('Licensing')} accessibilityRole="button" accessibilityLabel={`${licenses} licensing methods`} className="flex-1 gap-item min-h-[64px] active:opacity-60"><Icon name="key" size={19} color={c.signal} /><Text className="text-terminal-foreground text-[22px] font-semibold">{licenses}<Text className="text-[12px] text-terminal-muted font-normal">  Licensing</Text></Text></Pressable>
          <View className="w-hairline bg-terminal-muted opacity-20" />
          <Pressable onPress={() => openFindings('Self-closing')} accessibilityRole="button" accessibilityLabel={`${exits} self-closing methods`} className="flex-1 pl-item gap-item min-h-[64px] active:opacity-60"><Icon name="rectangle.portrait.and.arrow.right" size={19} color={c.signal} /><Text className="text-terminal-foreground text-[22px] font-semibold">{exits}<Text className="text-[12px] text-terminal-muted font-normal">  Self-closing</Text></Text></Pressable>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel={report ? 'Explore APK findings' : 'Explore sample findings'} onPress={() => openFindings()} className="bg-signal rounded-control min-h-[52px] px-inset flex-row items-center gap-item active:opacity-80"><Text className="flex-1 text-[15px] text-terminal font-semibold">{report ? 'Explore APK findings' : 'Explore sample findings'}</Text><Icon name="arrow.right" size={21} color={c.terminal} /></Pressable>
      </View>
      <View className="px-margin mt-group"><SampleNotice /></View>
      {report ? <View className="px-margin mt-group gap-item"><SectionTitle title="Coverage and limits" /><Text className="text-[13px] text-muted-foreground">{report.device.model} · Android API {report.device.apiLevel}</Text><Text className="text-[13px] text-muted-foreground">{report.app.file}</Text>{report.limitations.map(limit => <Text key={limit} className="text-[13px] leading-[20px] text-muted-foreground">{limit}</Text>)}</View> : null}
      <View className="px-margin mt-group"><SectionTitle title="Inside the trace" action="View all" onPress={() => openFindings()} />
        <View className="flex-row items-center gap-stack mb-stack"><Text className="text-[12px] text-muted-foreground flex-1">Methods with direct evidence</Text><CategoryBadge category={`${matches.length} findings`} /></View>
        {matches.slice(0, 2).map((finding, i) => <View key={finding.id}>{i > 0 ? <Separator /> : null}<FindingRow finding={finding} saved={state.saved.includes(finding.id)} /></View>)}
      </View>
      <View className="mx-margin mt-group rounded-card bg-muted p-inset gap-item"><View className="flex-row items-center gap-stack"><Icon name="shield" size={19} color={c.mutedForeground} /><Text className="text-[15px] text-foreground font-medium flex-1">Observe. Don’t modify.</Text></View><Text className="text-[13px] leading-[20px] text-muted-foreground">Evidence only. No patching, license bypass, or changes to the APK.</Text></View>
      <View className="px-margin mt-group"><GlassButton label="Android connection details" onPress={() => router.push('/connection')} fullWidth /></View>
    </>}
    <View className="px-margin mt-group"><AnalysisActions /></View>
    {state.storageError ? <Text className="px-margin mt-inset text-[13px] text-destructive">Local changes could not be saved on this device.</Text> : null}
  </Page></>;
}
