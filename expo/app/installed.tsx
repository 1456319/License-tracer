import { useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, Text, View } from 'react-native';
import { router, useNavigation } from 'expo-router';
import { AnalysisActions, AnalysisButton, WorkspaceLoading } from '@/components/analysis-actions';
import { Icon, Separator, useContentInsets } from '@/components/inspection-ui';
import { Input } from '@/components/ui/Input';
import { inspectApk, useInspection } from '@/lib/inspection';
import { nativeInspection, nativeUnavailableReason } from '@/lib/native-inspection';

type App = { name: string; packageName: string };

export default function InstalledScreen() {
  const state = useInspection();
  const navigation = useNavigation();
  const insets = useContentInsets();
  const [apps, setApps] = useState<App[]>([]);
  const [query, setQuery] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading');
  useEffect(() => {
    if (!nativeInspection || !state.loaded) return;
    let active = true;
    setStatus('loading');
    nativeInspection.installedApps().then(list => {
      if (!active) return;
      setApps(list);
      setStatus('ready');
    }).catch(() => { if (active) setStatus('failed'); });
    return () => { active = false; };
  }, [attempt, state.loaded]);
  if (!state.loaded) return <WorkspaceLoading />;
  const term = query.trim().toLowerCase();
  const filtered = apps.filter(app => `${app.name} ${app.packageName}`.toLowerCase().includes(term));
  const disabled = !state.loaded || state.scanning || state.root === 'checking';
  if (!nativeInspection) return <Text className="p-margin text-foreground">{nativeUnavailableReason}</Text>;
  return <View className="flex-1 bg-background">
    <View className="px-margin pt-item gap-item">
      <Text className="text-[14px] leading-[20px] text-muted-foreground">Select an app you own or have permission to inspect. Android only lists visible launcher apps. You can also import an APK from Inspect.</Text>
      {state.scanning ? <AnalysisActions /> : <>
        {state.scanError ? <Text accessibilityLiveRegion="polite" className="text-destructive">{state.scanError}</Text> : null}
        <Input autoCapitalize="none" autoCorrect={false} accessibilityLabel="Search installed apps" placeholder="Search app or package name" value={query} onChangeText={setQuery} />
      </>}
    </View>
    {status === 'loading' ? <ActivityIndicator accessibilityLabel="Loading apps" className="mt-group" />
      : status === 'failed' ? <View className="p-margin gap-item"><Text className="text-destructive">Android could not list your apps.</Text>
        <AnalysisButton label="Try again" onPress={() => setAttempt(n => n + 1)} /></View>
      : <FlatList data={filtered} keyExtractor={app => app.packageName} keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ ...insets, paddingHorizontal: 20 }} ItemSeparatorComponent={Separator}
        ListEmptyComponent={<Text className="py-margin text-muted-foreground">{apps.length ? 'No apps match your search.' : 'No other launcher apps are visible.'}</Text>}
        renderItem={({ item }) => <Pressable accessibilityRole="button" accessibilityLabel={`Inspect ${item.name}, ${item.packageName}`}
          disabled={disabled} className="flex-row items-center gap-item py-inset active:opacity-70"
          onPress={() => { void inspectApk(item.packageName).then(ok => { if (ok && navigation.isFocused()) router.navigate('/(tabs)/inspect'); }); }}>
          <View className="flex-1 gap-inline">
            <Text className="text-foreground font-semibold">{item.name}</Text>
            <Text className="text-[12px] text-muted-foreground font-mono">{item.packageName}</Text>
          </View>
          <Icon name="chevron.right" size={17} />
        </Pressable>} />}
  </View>;
}
