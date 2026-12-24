import { useEffect, useState } from 'react';
import { FlatList, KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { Input } from '@/components/ui/Input';
import { EmptyState, SegmentedControl } from '@/components/native';
import { FindingRow, Icon, SampleNotice, ScreenActions, Separator, useContentInsets, EmptyWorkspace } from '@/components/inspection-ui';
import { type FindingFilter, visiblePackages, selectFindings, setSamplesVisible, useInspection, isWorkspaceVisible, currentReport } from '@/lib/inspection';
import { useThemeColors } from '@/lib/theme';
const filters: FindingFilter[] = ['All', 'Licensing', 'Self-closing', 'Lifecycle'];
export default function FindingsScreen() {
  const state = useInspection();
  const params = useLocalSearchParams<{ category?: string; app?: string; intent?: string }>();
  const c = useThemeColors();
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<FindingFilter>('All');
  const [mode, setMode] = useState('all');
  useEffect(() => { if (params.app !== state.selectedAppId) setCategory('All'); else if (params.category && filters.includes(params.category as FindingFilter)) setCategory(params.category as FindingFilter); setQuery(''); setMode('all'); }, [params.category, params.app, params.intent, state.selectedAppId]);
  const insets = useContentInsets();
  const app = visiblePackages(state).find(p => p.id === state.selectedAppId);
  if (!app || !state.loaded) return <View className="flex-1 bg-background">{state.loaded ? <EmptyWorkspace onRestore={() => setSamplesVisible(true)} /> : null}</View>;
  const matches = isWorkspaceVisible() ? selectFindings(app.id, mode === 'saved' ? 'Saved' : category, query, state.saved) : [];
  const report = currentReport();
  return <KeyboardAvoidingView testID="findings-screen" style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}><ScreenActions />
    <FlatList data={matches} keyExtractor={f => f.id} contentContainerStyle={{ ...insets, paddingHorizontal: 20 }} keyboardShouldPersistTaps="handled" className="bg-background" contentInsetAdjustmentBehavior="automatic"
      ListHeaderComponent={<View>
        <View className="flex-row items-center mb-group gap-stack"><View className="w-[6px] h-[6px] rounded-full bg-primary" /><Text className="text-[13px] text-muted-foreground flex-1">{app.name}</Text><Text className="text-[11px] font-medium text-primary">{report ? 'STATIC APK EVIDENCE' : 'SAMPLE EVIDENCE'}</Text></View>
        <SegmentedControl options={[{ value: 'all', label: 'All findings' }, { value: 'saved', label: `Saved (${selectFindings(app.id, 'Saved', '', state.saved).length})` }]} value={mode} onChange={setMode} />
        <View className="flex-row items-center gap-stack rounded-control bg-input mt-group px-item"><Icon name="magnifyingglass" size={20} color={c.mutedForeground} /><Input className="flex-1 bg-transparent px-0 text-[15px] min-h-[52px]" placeholder="Search methods or classes" accessibilityLabel="Search methods or classes" autoCapitalize="none" autoCorrect={false} value={query} onChangeText={setQuery} />{query ? <Pressable onPress={() => setQuery('')} accessibilityRole="button" accessibilityLabel="Clear search" className="min-h-[44px] min-w-[44px] items-center justify-center"><Icon name="xmark.circle" size={19} color={c.mutedForeground} /></Pressable> : null}</View>
        {mode !== 'saved' ? <ScrollView horizontal showsHorizontalScrollIndicator={false} className="mt-item mb-group" contentContainerStyle={{ gap: 8 }} keyboardShouldPersistTaps="handled">{filters.filter(filter => !report || filter !== 'Lifecycle').map(filter => <Pressable key={filter} onPress={() => setCategory(filter)} accessibilityRole="button" accessibilityState={{ selected: category === filter }} className={`min-h-[44px] px-inset rounded-control justify-center ${category === filter ? 'bg-primary' : 'bg-muted'} active:opacity-70`}><Text className={`text-[13px] font-medium ${category === filter ? 'text-primary-foreground' : 'text-muted-foreground'}`}>{filter}</Text></Pressable>)}</ScrollView> : <View className="h-[32px]" />}
        <View className="flex-row gap-stack mb-stack"><Text className="text-[13px] font-semibold text-foreground flex-1">{matches.length} {matches.length === 1 ? 'finding' : 'findings'}</Text><Text className="text-[12px] text-muted-foreground">{report ? 'DEX reference locations' : 'Example source locations'}</Text></View>
      </View>}
      renderItem={({ item }) => <FindingRow finding={item} saved={state.saved.includes(item.id)} />} ItemSeparatorComponent={Separator}
      ListEmptyComponent={!isWorkspaceVisible() ? <EmptyWorkspace onRestore={() => setSamplesVisible(true)} /> : <EmptyState title={mode === 'saved' ? 'No saved methods yet' : 'No matching references'} description={mode === 'saved' ? 'Open a method and tap Save to keep its evidence here.' : report ? 'No references matched this view. This does not prove that licensing or exit behavior is absent.' : 'Try a class name or choose a different category.'} action={mode === 'saved' ? { label: 'Browse all findings', onPress: () => setMode('all') } : { label: 'Clear filters', onPress: () => { setQuery(''); setCategory('All'); } }} />}
      ListFooterComponent={<View className="mt-group"><SampleNotice compact /></View>} />
  </KeyboardAvoidingView>;
}
