import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useSyncExternalStore } from 'react';
import { packages as examples, findings as exampleFindings, toggleSaved, type FindingFilter } from './inspection-data';
import { filterFindings, isScanReport, retainReports, type InspectionPackage, type ScanReport } from './scan-report';
import { nativeInspection, nativeUnavailableReason, scanErrorMessage, type ScanProgress } from './native-inspection';
export type { Category, Finding, FindingFilter } from './inspection-data';
export let packages: InspectionPackage[] = [...examples];
export let findings = [...exampleFindings];
type State = { selectedAppId: string; saved: string[]; samplesVisible: boolean; loaded: boolean; storageError: boolean; reports: ScanReport[]; scanning: boolean; progress: ScanProgress | null; scanError: string | null };
let state: State = { selectedAppId: 'atlas', saved: [], samplesVisible: true, loaded: false, storageError: false, reports: [], scanning: false, progress: null, scanError: null };
const listeners = new Set<() => void>();
const key = 'method-trace:workspace:v1';
let loading: Promise<void> | undefined;
let queue = Promise.resolve();
function publish(next: Partial<State>) {
  state = { ...state, ...next };
  packages = [...state.reports.map(r => r.app), ...examples];
  findings = [...state.reports.flatMap(r => r.findings), ...exampleFindings];
  listeners.forEach(fn => fn());
}
function load() {
  loading ??= AsyncStorage.getItem(key).then(raw => {
    if (!raw) return;
    const data = JSON.parse(raw);
    const reports = Array.isArray(data.reports) ? data.reports.filter(isScanReport).slice(0, 3) : [];
    const allApps = [...reports.map((r: ScanReport) => r.app), ...examples];
    const allFindings = [...reports.flatMap((r: ScanReport) => r.findings), ...exampleFindings];
    publish({ reports, selectedAppId: allApps.some(p => p.id === data.selectedAppId) ? data.selectedAppId : 'atlas', saved: Array.isArray(data.saved) ? data.saved.filter((id: unknown) => allFindings.some(f => f.id === id)) : [], samplesVisible: typeof data.samplesVisible === 'boolean' ? data.samplesVisible : true });
  }).catch(() => publish({ storageError: true })).finally(() => publish({ loaded: true }));
  return loading;
}
function update(next: Partial<State>) {
  publish(next);
  const serialized = JSON.stringify({ selectedAppId: state.selectedAppId, saved: state.saved, samplesVisible: state.samplesVisible, reports: state.reports });
  queue = queue.then(() => AsyncStorage.setItem(key, serialized)).then(() => { if (state.storageError) publish({ storageError: false }); }).catch(() => publish({ storageError: true }));
}
export function useInspection() {
  const current = useSyncExternalStore(fn => { listeners.add(fn); return () => { listeners.delete(fn); }; }, () => state, () => state);
  useEffect(() => { void load(); }, []);
  return current;
}
export function choosePackage(id: string) { if (state.loaded && packages.some(p => p.id === id)) update({ selectedAppId: id, samplesVisible: true }); }
export function saveFinding(id: string) { if (state.loaded && findings.some(f => f.id === id)) update({ saved: toggleSaved(state.saved, id) }); }
export function setSamplesVisible(value: boolean) { if (state.loaded) update({ samplesVisible: value }); }
export function selectFindings(appId: string, category: FindingFilter = 'All', query = '', saved: string[] = []) { return filterFindings(findings, appId, category, query, saved); }
export function isWorkspaceVisible() { return state.samplesVisible || state.reports.some(r => r.app.id === state.selectedAppId); }
export function currentReport() { return state.reports.find(r => r.app.id === state.selectedAppId); }
export function cancelScan() { nativeInspection?.cancel(); }
export function clearScanError() { publish({ scanError: null }); }
export async function inspectApk(packageName?: string) {
  if (!state.loaded || state.scanning) return false;
  if (!nativeInspection) { publish({ scanError: nativeUnavailableReason }); return false; }
  publish({ scanning: true, progress: { stage: packageName ? 'Reading installed APKs' : 'Choose an APK in the file chooser', current: 0, total: 0 }, scanError: null });
  const subscription = nativeInspection.addListener('onProgress', progress => publish({ progress }));
  try {
    const source = packageName ?? await nativeInspection.pickApk();
    if (!source) return false;
    const report: unknown = await nativeInspection.analyze(source, !!packageName);
    if (!isScanReport(report)) throw new Error('invalid_report');
    const reports = retainReports(state.reports, report);
    const retainedIds = new Set([...reports.flatMap(r => r.findings.map(f => f.id)), ...exampleFindings.map(f => f.id)]);
    update({ reports, selectedAppId: report.app.id, saved: state.saved.filter(id => retainedIds.has(id)) });
    return true;
  } catch (error) { publish({ scanError: scanErrorMessage(error) }); return false; }
  finally { subscription.remove(); publish({ scanning: false, progress: null }); }
}
