import { Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';
import { AnalysisActions } from '@/components/analysis-actions';
import { PackageIdentity, Page, ScreenActions, SectionTitle } from '@/components/inspection-ui';
import { choosePackage, visiblePackages, setSamplesVisible, useInspection, selectFindings } from '@/lib/inspection';

export default function LibraryScreen() {
  const state = useInspection();
  const packages = visiblePackages(state);
  return <><ScreenActions /><Page><View className="px-margin gap-group">
    <AnalysisActions />
    <View>
      <SectionTitle title="APK reports" />
      <Text className="text-[14px] leading-[21px] text-muted-foreground mb-inset">Up to three recent reports fit on this device. New scans can replace older reports and their bookmarks.</Text>
      {state.loaded && !state.reports.length ? <Text className="text-foreground">No scans yet.</Text> : null}
      {packages.filter(app => app.origin === 'apk').map(row)}
    </View>
    <View>
      <SectionTitle title="Examples" action={state.samplesVisible ? 'Hide examples' : 'Show examples'}
        onPress={() => setSamplesVisible(!state.samplesVisible)} />
      {packages.filter(app => !app.origin).map(row)}
    </View>
  </View></Page></>;

  function row(item: (typeof packages)[number]) {
    const report = state.reports.find(r => r.app.id === item.id);
    return <Pressable key={item.id} disabled={!state.loaded} accessibilityRole="button" accessibilityLabel={`Inspect ${item.name}`}
      onPress={() => { choosePackage(item.id); router.navigate('/(tabs)/inspect'); }}
      className="mb-item bg-card rounded-card p-inset gap-item active:opacity-70">
      <PackageIdentity app={item} trailing />
      <View className="flex-row gap-stack">
        <Text className="text-[12px] text-muted-foreground flex-1">v{item.version} · {item.size} · {selectFindings(item.id).length} findings</Text>
        {state.selectedAppId === item.id ? <Text className="text-[12px] text-primary font-medium">Current</Text> : null}
      </View>
      <Text className="text-[12px] text-muted-foreground">{report ? `${report.installed ? 'Installed app' : 'Imported APK'} · ${new Date(item.date).toLocaleString()}` : 'Example package'}</Text>
    </Pressable>;
  }
}
