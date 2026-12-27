import { WorkspaceLoading } from '@/components/analysis-actions';
import { useState } from 'react';
import { ScrollView, Text, TextInput, View, Pressable } from 'react-native';
import { useLocalSearchParams, router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ZoomTarget } from '@/components/ui/ZoomLink';
import { HeaderActions, SegmentedControl, EmptyState } from '@/components/native';
import { CategoryBadge, Icon, SampleNotice, SectionTitle } from '@/components/inspection-ui';
import { visiblePackages, selectFindings, saveFinding, cancelPatch, applyPatch, useInspection } from '@/lib/inspection';
import {
  MAX_EDITS, buildEdit, canonicalValue, editSummary, opsForRow, replacementCaption, valueError,
  type InstructionRow, type PatchEdit, type PatchOp,
} from '@/lib/patches';
import { useThemeColors } from '@/lib/theme';
import { locationLabel } from '@/lib/scan-report';
import { readable } from '@/lib/layout';
import { useToast } from '@/components/ui/Toast';
const hexOffset = (offset: number) => `0x${offset.toString(16).padStart(4, '0')}`;
export default function MethodScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const state = useInspection();
  const c = useThemeColors();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const [view, setView] = useState('source');
  const [expandedRow, setExpandedRow] = useState<number | null>(null);
  const [draft, setDraft] = useState('');
  const [pending, setPending] = useState<PatchEdit[]>([]);
  const packages = visiblePackages(state);
  const method = packages.flatMap(app => selectFindings(app.id)).find(f => f.id === id);
  if (!state.loaded) return <WorkspaceLoading />;
  if (!method) return <EmptyState title="Method not found" action={{ label: 'Go to findings', onPress: () => router.replace('/(tabs)/findings') }} />;
  const saved = state.saved.includes(method.id);
  const app = packages.find(p => p.id === method.appId)!;
  const patch = state.patches.find(record => record.baseReportId === method.appId);
  const rows: InstructionRow[] | undefined = method.origin === 'apk' ? method.instructions : undefined;
  // A one-time MP handoff has no reusable URI after the scan.
  const report = state.reports.find(r => r.app.id === method.appId);
  const editable = !!(report?.installed || app.sourceUri) && method.origin === 'apk' && !!method.dexEntry && !!rows && rows.length > 0;
  // Narrowed once so the edit helpers below never see an undefined finding.
  const target = { id: method.id, appId: method.appId, dexEntry: method.dexEntry, owner: method.owner, signature: method.signature };
  function toggle() {
    if (!state.loaded) return;
    saveFinding(id);
    if (state.temporary) {
      toast.show({ message: saved ? 'Removed from temporary bookmarks' : 'Bookmarked for this session only', symbol: 'bookmark' });
      return;
    }
    toast.show({ message: saved ? 'Method removed from saved' : 'Added to saved methods', symbol: saved ? 'bookmark' : 'bookmark.fill' });
  }
  function addEdit(row: InstructionRow, op: PatchOp, value?: string) {
    const error = op === 'setValue' ? valueError(row, value) : null;
    if (error) { toast.show({ message: error, symbol: 'exclamationmark.triangle' }); return; }
    const edit = buildEdit(target, row, op, value);
    if (!edit) return;
    setPending(list => [...list.filter(candidate => candidate.id !== edit.id), edit].slice(0, MAX_EDITS));
    setExpandedRow(null);
    toast.show({ message: 'Edit added to the patch', symbol: 'checkmark' });
  }
  async function buildPatch() {
    if (!target.dexEntry) return;
    const done = await applyPatch(target.appId, pending);
    if (done) setPending([]);
  }
  function currentValue(row: InstructionRow): string {
    const numeric = row.d.match(/\((-?\d+)\)\s*$/);
    if (numeric) return numeric[1];
    const string = row.d.match(/"(.*)"$/);
    return string ? string[1] : '';
  }
  const renderRow = (row: InstructionRow, index: number) => {
    const ops = editable ? opsForRow(row) : [];
    const expanded = expandedRow === row.o;
    const isConst = ops.includes('setValue') && !row.d.includes('"');
    const quickValues = isConst && ops.includes('setValue')
      ? [0, 1, 2].filter(value => value !== Number(currentValue(row)) || Number.isNaN(Number(currentValue(row))))
      : [];
    return <View key={`${row.o}-${index}`}>
      <Pressable accessibilityRole="button" disabled={!ops.length || !!state.patching}
        onPress={() => { setExpandedRow(expanded ? null : row.o); setDraft(ops.includes('setValue') ? currentValue(row) : ''); }}
        className="flex-row gap-item px-inset py-item active:opacity-60">
        <Text className="text-[11px] leading-[20px] font-mono text-terminal-muted w-[46px]">{hexOffset(row.o)}</Text>
        <Text selectable className={`flex-1 font-mono text-[12px] leading-[20px] ${ops.length ? 'text-terminal-foreground' : 'text-terminal-muted'}`}>{row.d}</Text>
        {ops.length ? <Text className="text-[10px] text-signal font-semibold">EDIT</Text> : null}
      </Pressable>
      {expanded && ops.length ? <View className="mx-inset mb-inset rounded-card bg-card p-inset gap-stack">
        <Text className="text-[12px] text-muted-foreground">Change this value in a rebuilt copy of the APK.</Text>
        <View className="flex-row flex-wrap gap-item">
          {ops.includes('setValue') && quickValues.length ? quickValues.map(value =>
            <Pressable key={value} accessibilityRole="button" onPress={() => addEdit(row, 'setValue', String(value))}
              className="min-h-[40px] px-item rounded-control bg-secondary justify-center active:opacity-60">
              <Text className="text-[13px] font-semibold text-secondary-foreground">Set to {value}</Text>
            </Pressable>) : null}
          {ops.includes('nopCall') ?
            <Pressable accessibilityRole="button" onPress={() => addEdit(row, 'nopCall')}
              className="min-h-[40px] px-item rounded-control bg-secondary justify-center active:opacity-60">
              <Text className="text-[13px] font-semibold text-secondary-foreground">Remove call</Text>
            </Pressable> : null}
          {ops.includes('flipBranch') ?
            <Pressable accessibilityRole="button" onPress={() => addEdit(row, 'flipBranch')}
              className="min-h-[40px] px-item rounded-control bg-secondary justify-center active:opacity-60">
              <Text className="text-[13px] font-semibold text-secondary-foreground">Invert comparison</Text>
            </Pressable> : null}
        </View>
        {ops.includes('setValue') ? <View className="flex-row gap-item items-center">
          <TextInput
            value={draft}
            onChangeText={setDraft}
            placeholder={isConst ? 'New numeric value' : 'Replacement text'}
            className="flex-1 min-h-[40px] rounded-control bg-background px-item font-mono text-[13px] text-foreground"
            autoCapitalize="none" autoCorrect={false} />
          <Pressable accessibilityRole="button" onPress={() => addEdit(row, 'setValue', isConst ? canonicalValue(row, draft || currentValue(row)) : draft)}
            className="min-h-[40px] px-item rounded-control bg-primary justify-center active:opacity-60">
            <Text className="text-[13px] font-semibold text-primary-foreground">Apply</Text>
          </Pressable>
        </View> : null}
      </View> : null}
    </View>;
  };
  return <><HeaderActions actions={[{ icon: saved ? 'bookmark.fill' : 'bookmark', label: saved ? 'Unsave method' : 'Save method', onPress: toggle }]} />
    <ScrollView className="flex-1 bg-background" contentInsetAdjustmentBehavior="automatic" contentContainerStyle={{ ...readable, paddingHorizontal: 20, paddingTop: 16, paddingBottom: 32 + insets.bottom }}>
      <ZoomTarget transparentHeader={false}><View className="gap-inset"><View className="flex-row gap-stack items-center"><Text className="text-[13px] text-muted-foreground flex-1">{app.name}</Text><CategoryBadge category={method.category} /></View><View className="flex-row gap-item items-start"><View className="w-[44px] h-[44px] bg-secondary rounded-control justify-center items-center"><Icon name={method.category === 'Licensing' ? 'key' : 'rectangle.portrait.and.arrow.right'} color={c.primary} /></View><View className="flex-1 gap-stack"><Text className="text-[22px] leading-[28px] text-foreground font-semibold">{method.owner}</Text><Text className="text-[13px] leading-[20px] font-mono text-primary">{method.method}</Text></View></View><Text className="text-[15px] text-muted-foreground leading-[23px]">{method.explanation}</Text></View></ZoomTarget>
      <View className="mt-group gap-item"><SectionTitle title="Exact location" /><View className="bg-card rounded-card p-inset gap-item"><Text className="font-mono text-[12px] leading-[20px] text-muted-foreground" selectable>{method.file}</Text><Text className="text-[13px] text-primary font-semibold">{locationLabel(method)}</Text><Text className="font-mono text-[12px] leading-[20px] text-foreground" selectable>{method.signature}</Text></View></View>
      <View className="mt-group"><SegmentedControl options={[{ value: 'source', label: method.origin === 'apk' ? 'DEX evidence' : 'Source evidence' }, { value: 'callers', label: method.origin === 'apk' ? 'Direct callers' : 'Call path' }]} value={view} onChange={setView} /></View>
      {view === 'source' ? <View className="mt-group bg-terminal rounded-card overflow-hidden"><View className="flex-row px-inset py-item items-center gap-stack"><Icon name="doc.text" size={16} color={c.terminalMuted} /><Text className="text-[12px] text-terminal-muted flex-1">{method.origin === 'apk' ? 'DEX reference' : `${method.owner}.java`}</Text><Text className="text-[11px] text-signal">{editable ? 'EDITABLE COPY' : 'READ ONLY'}</Text></View>
        {rows?.length ? <View className="px-inset pb-inset gap-stack">{rows.map(renderRow)}</View>
          : <View className="px-inset pb-inset gap-stack">{method.source.map((line, i) => <View key={i} className="flex-row gap-item"><Text className="text-[11px] leading-[20px] font-mono text-terminal-muted w-[22px]">{method.origin === 'apk' || method.line == null ? '' : method.line + i}</Text><Text selectable className={`flex-1 font-mono text-[12px] leading-[20px] ${line.includes('finish') || line.includes('return PlanState') ? 'text-signal font-semibold' : 'text-terminal-foreground'}`}>{line}</Text></View>)}</View>}
      </View> : method.origin === 'apk' ? <View className="mt-group gap-item">
        <Text className="text-muted-foreground">{method.callers.length ? 'Separate call sites in the inspected DEX files. Execution order is unknown.' : 'No direct callers found in the inspected DEX files.'}</Text>
        {method.callers.map((caller, i) => <View key={i} className="bg-card p-inset rounded-card gap-stack">
          <Text selectable className="text-foreground font-mono text-[13px]">{caller.method}</Text>
          <Text className="text-muted-foreground text-[13px]">{caller.note}</Text>
        </View>)}
        {method.callersTruncated ? <Text className="text-muted-foreground">Only the first {method.callers.length} call sites are shown.</Text> : null}
      </View> : <View className="mt-group">{method.callers.map((caller, i) => <View key={`${caller.method}-${i}`} className="flex-row gap-inset min-h-[96px]"><View className="items-center"><View className={`w-[32px] h-[32px] rounded-control items-center justify-center ${i === method.callers.length - 1 ? 'bg-primary' : 'bg-secondary'}`}><Text className={`text-[13px] font-semibold ${i === method.callers.length - 1 ? 'text-primary-foreground' : 'text-secondary-foreground'}`}>{i + 1}</Text></View>{i < method.callers.length - 1 ? <View className="w-hairline flex-1 bg-border my-inline" /> : null}</View><View className="flex-1 gap-stack pb-group"><Text className="text-[13px] font-mono font-semibold text-foreground">{caller.method}</Text><Text className="text-[13px] text-muted-foreground">{caller.owner}</Text><Text className="text-[13px] leading-[20px] text-muted-foreground">{caller.note}</Text></View></View>)}</View>}
      {editable ? <View className="mt-group gap-item">
        <SectionTitle title={`Pending edits (${pending.length})`} />
        {pending.length ? <View className="bg-card rounded-card p-inset gap-item">
          {pending.map(edit => <View key={edit.id} className="flex-row items-center gap-item">
            <Text selectable className="flex-1 font-mono text-[12px] text-foreground">{editSummary(edit, rows)}</Text>
            <Pressable disabled={!!state.patching} accessibilityRole="button" onPress={() => setPending(list => list.filter(candidate => candidate.id !== edit.id))} className="min-h-[40px] px-item justify-center active:opacity-60"><Text className="text-[13px] text-destructive font-semibold">Remove</Text></Pressable>
          </View>)}
          {state.patchProgress ? <Text className="text-[13px] text-muted-foreground">{state.patchProgress.stage}</Text> : null}
          <Pressable disabled={!!state.patching} accessibilityRole="button" onPress={buildPatch} className="mt-item min-h-[52px] rounded-control bg-primary flex-row items-center justify-center px-inset gap-item active:opacity-70">
            <Text className="text-[15px] font-semibold text-primary-foreground">{state.patching ? 'Building patched APK…' : 'Patch APK'}</Text>
          </Pressable>
          {state.patching ? <Pressable accessibilityRole="button" onPress={() => cancelPatch()} className="min-h-[40px] justify-center active:opacity-60"><Text className="text-[13px] text-muted-foreground font-semibold">Cancel patch</Text></Pressable> : null}
        </View> : <Text className="text-[13px] text-muted-foreground">Tap an EDIT row above to plan a value change, a removed call or an inverted comparison, then build a patched APK.</Text>}
        {state.patchError ? <Text className="text-[13px] text-destructive">{state.patchError}</Text> : null}
        {patch ? <View className="bg-card rounded-card p-inset gap-stack">
          <Text className="text-[13px] font-semibold text-primary">Patched APK verified</Text>
          <Text selectable className="font-mono text-[12px] text-foreground">{patch.artifact.name}</Text>
          <Text className="text-[12px] text-muted-foreground">{(patch.artifact.sizeBytes / 1048576).toFixed(1)} MB · sha256 {patch.artifact.sha256.slice(0, 12)}… · signed with {patch.artifact.signedWith}</Text>
          {patch.applied.map(change => <Text key={change.id} selectable className="font-mono text-[12px] text-foreground">{change.before} → {change.after}</Text>)}
          <Text className="text-[12px] text-muted-foreground">A fresh scan of the patched file is in Library as "{app.name} (patched)". The output file keeps the original package ID.</Text>
        </View> : null}
      </View> : null}
      <View className="mt-group"><SectionTitle title="Why this was flagged" /><View className="flex-row gap-item"><Icon name="checkmark.circle" size={19} color={c.primary} /><Text className="flex-1 text-[15px] leading-[22px] text-foreground">{method.evidence}</Text></View></View>
      {state.storageError ? <Text className="mt-item text-destructive">{state.temporary ? 'Temporary workspace. Bookmarks last only for this session.' : 'Could not save changes locally.'}</Text> : null}
      <View className="mt-group"><SampleNotice appId={method.appId} /></View>
      <Pressable disabled={!state.loaded} accessibilityRole="button" onPress={toggle} className="mt-group min-h-[52px] rounded-control bg-primary flex-row items-center justify-center px-inset gap-item active:opacity-70"><Icon name={saved ? 'bookmark.fill' : 'bookmark'} color={c.primaryForeground} size={20} /><Text className="text-[15px] font-semibold text-primary-foreground">{saved ? 'Remove from saved' : 'Save method'}</Text></Pressable>
    </ScrollView>
  </>;
}
