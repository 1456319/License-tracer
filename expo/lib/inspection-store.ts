import { packages as examples, findings as sampleFindings, toggleSaved } from './inspection-data.ts';
import { isScanReport, MAX_REPORT_CHARACTERS, retainReports, type InspectionPackage, type ScanReport } from './scan-report.ts';
import type { InspectionModule, RootResult, ScanProgress } from './native-inspection';

const key = 'method-trace:workspace:v1';
type Storage = {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, data: string): Promise<void>;
};
type State = {
  selectedAppId: string;
  saved: string[];
  samplesVisible: boolean;
  loaded: boolean;
  storageError: boolean;
  skippedReports: number;
  retryPlugin: string | null;
  temporary: boolean;
  reports: ScanReport[];
  scanning: boolean;
  progress: ScanProgress | null;
  scanError: string | null;
  root: 'unchecked' | 'checking' | RootResult;
};

export function visiblePackages(state: State): InspectionPackage[] {
  return [...state.reports.map(r => r.app), ...(state.samplesVisible ? examples : [])];
}

function retainedBookmarks(saved: unknown, reports: ScanReport[]) {
  if (!Array.isArray(saved)) return [];
  const valid = new Set([...sampleFindings, ...reports.flatMap(r => r.findings)].map(f => f.id));
  return [...new Set(saved.filter((id): id is string => typeof id === 'string' && valid.has(id)))];
}

export function createInspectionStore(
  storage: Storage,
  engine: InspectionModule | null,
  unavailable: string,
  errorMessage: (error: unknown) => string,
) {
  let state: State = {
    selectedAppId: examples[0].id, saved: [], samplesVisible: false, loaded: false, temporary: false,
    storageError: false, skippedReports: 0, retryPlugin: null, reports: [], scanning: false, progress: null, scanError: null, root: 'unchecked',
  };
  const listeners = new Set<() => void>();
  let loading: Promise<void> | undefined;
  let queue = Promise.resolve();
  let cancelled = false;
  let cancelPicker: (() => void) | undefined;

  function publish(next: Partial<State>) {
    state = { ...state, ...next };
    listeners.forEach(fn => fn());
  }

  function load() {
    loading ??= Promise.resolve().then(() => storage.getItem(key)).then(raw => {
      const data = raw === null ? { samplesVisible: false } : JSON.parse(raw);
      if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('invalid_workspace');
      if ('reports' in data && !Array.isArray(data.reports)) throw new Error('invalid_workspace');
      const stored: unknown[] = data.reports ?? [];
      let reports: ScanReport[] = [];
      // Restore in newest-first order, skipping damaged and duplicate entries individually.
      for (const report of stored) {
        if (isScanReport(report) && !reports.some(r => r.app.id === report.app.id)) reports.push(report);
        if (reports.length === 3) break;
      }
      if (reports.length) reports = retainReports(reports.slice(1), reports[0]);
      const samplesVisible = data.samplesVisible !== false;
      const apps = visiblePackages({ ...state, reports, samplesVisible });
      const skippedReports = stored.length - reports.length;
      publish({
        skippedReports, loaded: skippedReports === 0, storageError: skippedReports > 0,
        reports, samplesVisible, saved: retainedBookmarks(data.saved, reports),
        selectedAppId: apps.find(p => p.id === data.selectedAppId)?.id ?? apps[0]?.id ?? examples[0].id,
      });
    }).catch(() => publish({ storageError: true }));
    return loading;
  }

  // A failed read is not an empty workspace. Never overwrite a copy we couldn't load.
  function retryLoad() {
    if (state.loaded || !state.storageError) return loading;
    publish({ storageError: false, skippedReports: 0 });
    loading = undefined;
    return load();
  }

  function continueWithoutSaving() {
    if (!state.loaded && state.storageError) publish({ loaded: true, temporary: true });
  }

  function acceptRecovery() {
    if (!state.loaded && state.storageError && state.skippedReports > 0) {
      update({ loaded: true, storageError: false, skippedReports: 0 });
    }
  }

  function update(next: Partial<State>) {
    publish(next);
    if (state.temporary) return;
    const { selectedAppId, saved, samplesVisible, reports } = state;
    const serialized = JSON.stringify({ selectedAppId, saved, samplesVisible, reports });
    queue = queue.then(() => storage.setItem(key, serialized))
      .then(() => { if (state.storageError) publish({ storageError: false }); })
      .catch(() => publish({ storageError: true }));
  }

  function choosePackage(id: string) {
    if (state.loaded && visiblePackages(state).some(p => p.id === id)) update({ selectedAppId: id });
  }

  function saveFinding(id: string) {
    if (state.loaded && retainedBookmarks([id], state.reports).length) update({ saved: toggleSaved(state.saved, id) });
  }

  function setSamplesVisible(value: boolean) {
    if (!state.loaded) return;
    const selected = state.reports.some(r => r.app.id === state.selectedAppId);
    update({
      samplesVisible: value,
      selectedAppId: !value && !selected && state.reports.length ? state.reports[0].app.id : state.selectedAppId,
    });
  }

  async function checkRoot() {
    if (!engine || state.root === 'checking' || state.scanning) return;
    publish({ root: 'checking' });
    try {
      const root = await engine.requestRoot();
      publish({ root: ['granted', 'denied', 'timeout', 'unavailable'].includes(root) ? root : 'unavailable' });
    } catch { publish({ root: 'unavailable' }); }
  }

  function cancelScan() {
    if (!state.scanning || cancelled) return;
    // A native promise may resolve after Cancel, including while the system picker is open.
    cancelled = true;
    cancelPicker?.();
    publish({ progress: { stage: 'Cancelling scan…', current: 0, total: 0 } });
    try { engine?.cancel(); } catch { /* Discard any eventual result below. */ }
  }

  function inspectApk(packageName?: string) {
    return scan(packageName);
  }

  function inspectPluginFile(token: string) {
    if (!token.startsWith('mp:')) return Promise.resolve(false);
    return scan(undefined, token);
  }

  async function scan(packageName?: string, pluginFile?: string) {
    if (!state.loaded || state.scanning || state.root === 'checking') return false;
    if (!engine) { publish({ scanError: unavailable }); return false; }
    const installed = packageName !== undefined;
    cancelled = false;
    publish({ scanning: true, scanError: null, progress: {
      stage: installed ? 'Reading installed APKs' : pluginFile ? 'Inspecting shared APK' : 'Choose an APK in the file chooser', current: 0, total: 0,
    } });
    let listening = true;
    let subscription: { remove(): void } | undefined;
    try {
      subscription = engine.addListener('onProgress', progress => {
        if (listening && !cancelled && state.scanning) publish({ progress });
      });
      // A dismissed or unresponsive system picker may never deliver a result.
      const source = packageName ?? pluginFile ?? await Promise.race([
        engine.pickApk(), new Promise<null>(resolve => { cancelPicker = () => resolve(null); }),
      ]);
      cancelPicker = undefined;
      if (!source || cancelled) return false;
      const report: unknown = await engine.analyze(source, installed);
      if (cancelled) return false;
      if (JSON.stringify([report]).length > MAX_REPORT_CHARACTERS) throw new Error('report_limit');
      if (!isScanReport(report) || report.installed !== installed ||
        (installed && report.app.packageName !== packageName)) throw new Error('invalid_report');
      const reports = retainReports(state.reports, report);
      update({ reports, selectedAppId: report.app.id, saved: retainedBookmarks(state.saved, reports) });
      return true;
    } catch (error) {
      if (!cancelled) publish({ scanError: errorMessage(error) });
      return false;
    } finally {
      listening = false;
      cancelPicker = undefined;
      try { subscription?.remove(); } catch { /* The native module may have been torn down. */ }
      // The receiver consumes its token only when native analysis takes ownership.
      // Keep a failed handoff retryable without looping on each render.
      let retryPlugin = state.retryPlugin;
      if (pluginFile) {
        try { retryPlugin = engine.pendingPluginFile?.() === pluginFile ? pluginFile : null; }
        catch { retryPlugin = null; }
      }
      publish({ scanning: false, progress: null, retryPlugin, ...(cancelled ? { scanError: errorMessage(new Error('cancelled')) } : {}) });
    }
  }

  return {
    getState: () => state,
    subscribe(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn); }; },
    load, retryLoad, continueWithoutSaving, acceptRecovery, choosePackage, saveFinding, setSamplesVisible, checkRoot, cancelScan, inspectApk, inspectPluginFile,
    flush: () => queue,
  };
}
