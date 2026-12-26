import { WorkspaceLoading } from '@/components/analysis-actions';
import { useState } from 'react';
import { ScrollView, Text, View, Pressable } from 'react-native';
import { useLocalSearchParams, router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ZoomTarget } from '@/components/ui/ZoomLink';
import { HeaderActions, SegmentedControl, EmptyState } from '@/components/native';
import { CategoryBadge, Icon, SampleNotice, SectionTitle } from '@/components/inspection-ui';
import { visiblePackages, selectFindings, saveFinding, useInspection } from '@/lib/inspection';
import { useThemeColors } from '@/lib/theme';
import { locationLabel } from '@/lib/scan-report';
import { readable } from '@/lib/layout';
import { useToast } from '@/components/ui/Toast';
export default function MethodScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const state = useInspection();
  const c = useThemeColors();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const [view, setView] = useState('source');
  const packages = visiblePackages(state);
  const method = packages.flatMap(app => selectFindings(app.id)).find(f => f.id === id);
  if (!state.loaded) return <WorkspaceLoading />;
  if (!method) return <EmptyState title="Method not found" action={{ label: 'Go to findings', onPress: () => router.replace('/(tabs)/findings') }} />;
  const saved = state.saved.includes(method.id);
  const app = packages.find(p => p.id === method.appId)!;
  function toggle() {
    if (!state.loaded) return;
    saveFinding(id);
    if (state.temporary) {
      toast.show({ message: saved ? 'Removed from temporary bookmarks' : 'Bookmarked for this session only', symbol: 'bookmark' });
      return;
    }
    toast.show({ message: saved ? 'Method removed from saved' : 'Added to saved methods', symbol: saved ? 'bookmark' : 'bookmark.fill' });
  }
  return <><HeaderActions actions={[{ icon: saved ? 'bookmark.fill' : 'bookmark', label: saved ? 'Unsave method' : 'Save method', onPress: toggle }]} />
    <ScrollView className="flex-1 bg-background" contentInsetAdjustmentBehavior="automatic" contentContainerStyle={{ ...readable, paddingHorizontal: 20, paddingTop: 16, paddingBottom: 32 + insets.bottom }}>
      <ZoomTarget transparentHeader={false}><View className="gap-inset"><View className="flex-row gap-stack items-center"><Text className="text-[13px] text-muted-foreground flex-1">{app.name}</Text><CategoryBadge category={method.category} /></View><View className="flex-row gap-item items-start"><View className="w-[44px] h-[44px] bg-secondary rounded-control justify-center items-center"><Icon name={method.category === 'Licensing' ? 'key' : 'rectangle.portrait.and.arrow.right'} color={c.primary} /></View><View className="flex-1 gap-stack"><Text className="text-[22px] leading-[28px] text-foreground font-semibold">{method.owner}</Text><Text className="text-[13px] leading-[20px] font-mono text-primary">{method.method}</Text></View></View><Text className="text-[15px] text-muted-foreground leading-[23px]">{method.explanation}</Text></View></ZoomTarget>
      <View className="mt-group gap-item"><SectionTitle title="Exact location" /><View className="bg-card rounded-card p-inset gap-item"><Text className="font-mono text-[12px] leading-[20px] text-muted-foreground" selectable>{method.file}</Text><Text className="text-[13px] text-primary font-semibold">{locationLabel(method)}</Text><Text className="font-mono text-[12px] leading-[20px] text-foreground" selectable>{method.signature}</Text></View></View>
      <View className="mt-group"><SegmentedControl options={[{ value: 'source', label: method.origin === 'apk' ? 'DEX evidence' : 'Source evidence' }, { value: 'callers', label: method.origin === 'apk' ? 'Direct callers' : 'Call path' }]} value={view} onChange={setView} /></View>
      {view === 'source' ? <View className="mt-group bg-terminal rounded-card overflow-hidden"><View className="flex-row px-inset py-item items-center gap-stack"><Icon name="doc.text" size={16} color={c.terminalMuted} /><Text className="text-[12px] text-terminal-muted flex-1">{method.origin === 'apk' ? 'DEX reference' : `${method.owner}.java`}</Text></View><View className="px-inset pb-inset gap-stack">{method.source.map((line, i) => <View key={i} className="flex-row gap-item"><Text className="text-[11px] leading-[20px] font-mono text-terminal-muted w-[22px]">{method.origin === 'apk' || method.line == null ? '' : method.line + i}</Text><Text selectable className={`flex-1 font-mono text-[12px] leading-[20px] ${line.includes('finish') || line.includes('return PlanState') ? 'text-signal font-semibold' : 'text-terminal-foreground'}`}>{line}</Text></View>)}</View></View> : method.origin === 'apk' ? <View className="mt-group gap-item">
        <Text className="text-muted-foreground">{method.callers.length ? 'Separate call sites in the inspected DEX files. Execution order is unknown.' : 'No direct callers found in the inspected DEX files.'}</Text>
        {method.callers.map((caller, i) => <View key={i} className="bg-card p-inset rounded-card gap-stack">
          <Text selectable className="text-foreground font-mono text-[13px]">{caller.method}</Text>
          <Text className="text-muted-foreground text-[13px]">{caller.note}</Text>
        </View>)}
        {method.callersTruncated ? <Text className="text-muted-foreground">Only the first {method.callers.length} call sites are shown.</Text> : null}
      </View> : <View className="mt-group">{method.callers.map((caller, i) => <View key={`${caller.method}-${i}`} className="flex-row gap-inset min-h-[96px]"><View className="items-center"><View className={`w-[32px] h-[32px] rounded-control items-center justify-center ${i === method.callers.length - 1 ? 'bg-primary' : 'bg-secondary'}`}><Text className={`text-[13px] font-semibold ${i === method.callers.length - 1 ? 'text-primary-foreground' : 'text-secondary-foreground'}`}>{i + 1}</Text></View>{i < method.callers.length - 1 ? <View className="w-hairline flex-1 bg-border my-inline" /> : null}</View><View className="flex-1 gap-stack pb-group"><Text className="text-[13px] font-mono font-semibold text-foreground">{caller.method}</Text><Text className="text-[13px] text-muted-foreground">{caller.owner}</Text><Text className="text-[13px] leading-[20px] text-muted-foreground">{caller.note}</Text></View></View>)}</View>}
      <View className="mt-group"><SectionTitle title="Why this was flagged" /><View className="flex-row gap-item"><Icon name="checkmark.circle" size={19} color={c.primary} /><Text className="flex-1 text-[15px] leading-[22px] text-foreground">{method.evidence}</Text></View></View>
      {state.storageError ? <Text className="mt-item text-destructive">{state.temporary ? 'Temporary workspace. Bookmarks last only for this session.' : 'Could not save changes locally.'}</Text> : null}
      <View className="mt-group"><SampleNotice appId={method.appId} /></View>
      <Pressable disabled={!state.loaded} accessibilityRole="button" onPress={toggle} className="mt-group min-h-[52px] rounded-control bg-primary flex-row items-center justify-center px-inset gap-item active:opacity-70"><Icon name={saved ? 'bookmark.fill' : 'bookmark'} color={c.primaryForeground} size={20} /><Text className="text-[15px] font-semibold text-primary-foreground">{saved ? 'Remove from saved' : 'Save method'}</Text></Pressable>
    </ScrollView>
  </>;
}
