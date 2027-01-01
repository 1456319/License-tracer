import { packages as examples, findings as sampleFindings, toggleSaved } from './inspection-data.ts';
import { isScanReport, MAX_REPORT_CHARACTERS, migrateLegacyReport, retainReports, type InspectionPackage, type ScanReport } from './scan-report.ts';
import { MAX_EDITS, validateEdits, type AppliedEdit, type PatchArtifact, type PatchEdit } from './patches.ts';
import type { InspectionModule, RootResult, ScanProgress } from './native-inspection';

const key = 'method-trace:workspace:v1';
type Storage = {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, data: string): Promise<void>;
};
export type PatchRecord = {
  baseReportId: string;
  verificationReportId: string;
  at: string;
  artifact: PatchArtifact;
  applied: AppliedEdit[];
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
  patching: boolean;
  patchProgress: ScanProgress | null;
  patchError: string | null;
  patches: PatchRecord[];
  root: 'unchecked' | 'checking' | RootResult;
};

const text = (v: unknown): v is string => typeof v === 'string';
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const integer = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;

function isPatchArtifact(value: unknown): value is PatchArtifact {
  return object(value) && text(value.name) && text(value.sha256) && /^[0-9a-f]{64}$/.test(value.sha256)
    && integer(value.sizeBytes) && text(value.signedWith) && (value.path === undefined || text(value.path));
}

function isAppliedEdit(value: unknown): value is AppliedEdit {
  return object(value) && text(value.id) && ['setValue', 'nopCall', 'flipBranch'].includes(String(value.op))
    && text(value.dexEntry) && text(value.method) && integer(value.offset) && text(value.before) && text(value.after);
}

export function isPatchRecord(value: unknown): value is PatchRecord {
  return object(value) && text(value.baseReportId) && value.baseReportId.startsWith('apk-')
    && text(value.verificationReportId) && text(value.at) && isPatchArtifact(value.artifact)
    && Array.isArray(value.applied) && value.applied.length <= MAX_EDITS && value.applied.every(isAppliedEdit);
}

function isNativePatchResult(value: unknown, baseReportId: string): { artifact: PatchArtifact; applied: AppliedEdit[]; verification: ScanReport } | null {
  if (!object(value) || !isPatchArtifact(value.artifact) || !Array.isArray(value.applied)
    || value.applied.length < 1 || value.applied.length > MAX_EDITS || !value.applied.every(isAppliedEdit)) return null;
  if (!isScanReport(value.verification) || value.verification.installed !== false) return null;
  if (value.verification.app.id !== baseReportId + '-patched') return null;
  return { artifact: value.artifact, applied: value.applied as AppliedEdit[], verification: value.verification };
}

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
    storageError: false, skippedReports: 0, retryPlugin: null, reports: [], scanning: false, progress: null, scanError: null,
    patching: false, patchProgress: null, patchError: null, patches: [], root: 'unchecked',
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
        const migrated = migrateLegacyReport(report);
        if (isScanReport(migrated) && !reports.some(r => r.app.id === migrated.app.id)) reports.push(migrated);
        if (reports.length === 3) break;
      }
      if (reports.length) reports = retainReports(reports.slice(1), reports[0]);
      const samplesVisible = data.samplesVisible !== false;
      const patches = Array.isArray(data.patches) ? data.patches.filter(isPatchRecord).slice(0, 8) : [];
      const apps = visiblePackages({ ...state, reports, samplesVisible });
      const skippedReports = stored.length - reports.length;
      publish({
        skippedReports, loaded: skippedReports === 0, storageError: skippedReports > 0,
        reports, samplesVisible, patches, saved: retainedBookmarks(data.saved, reports),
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
    const { selectedAppId, saved, samplesVisible, reports, patches } = state;
    const serialized = JSON.stringify({ selectedAppId, saved, samplesVisible, reports, patches });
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
    if (!engine || state.root === 'checking' || state.scanning || state.patching) return;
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

  function cancelPatch() {
    if (!state.patching || cancelled) return;
    cancelled = true;
    publish({ patchProgress: { stage: 'Cancelling patch…', current: 0, total: 0 } });
    try { engine?.cancel(); } catch { /* Discard any eventual result below. */ }
  }

  async function applyPatch(reportId: string, edits: PatchEdit[]) {
    if (!state.loaded || state.scanning || state.patching || state.root === 'checking') return false;
    if (!engine) { publish({ patchError: unavailable }); return false; }
    const invalid = validateEdits(edits);
    if (invalid) { publish({ patchError: invalid }); return false; }
    const report = state.reports.find(candidate => candidate.app.id === reportId);
    if (!report) { publish({ patchError: 'Choose a report before patching.' }); return false; }
    // Installed reports resolve through PackageManager; imported ones need the session URI.
    const source = report.installed ? report.app.packageName : report.app.sourceUri;
    if (!source) { publish({ patchError: errorMessage(new Error('apk_unreadable')) }); return false; }
    cancelled = false;
    publish({ patching: true, patchError: null, patchProgress: { stage: 'Preparing patch', current: 0, total: 0 } });
    let subscription: { remove(): void } | undefined;
    try {
      subscription = engine.addListener('onProgress', progress => {
        if (!cancelled && state.patching) publish({ patchProgress: progress });
      });
      const result: unknown = await engine.patch(source, report.installed, JSON.stringify(edits), reportId);
      if (cancelled) return false;
      const parsed = isNativePatchResult(result, reportId);
      if (!parsed) throw new Error('invalid_report');
      const reports = retainReports(state.reports, parsed.verification);
      const record: PatchRecord = {
        baseReportId: reportId,
        verificationReportId: parsed.verification.app.id,
        at: new Date().toISOString(),
        artifact: parsed.artifact,
        applied: parsed.applied,
      };
      update({ reports, patches: [record, ...state.patches].slice(0, 8) });
      return true;
    } catch (error) {
      if (!cancelled) publish({ patchError: errorMessage(error) });
      return false;
    } finally {
      try { subscription?.remove(); } catch { /* The native module may have been torn down. */ }
      publish({ patching: false, patchProgress: null, ...(cancelled ? { patchError: errorMessage(new Error('cancelled')) } : {}) });
    }
  }

  function inspectApk(packageName?: string) {
    return scan(packageName);
  }

  function inspectPluginFile(token: string) {
    if (!token.startsWith('mp:')) return Promise.resolve(false);
    return scan(undefined, token);
  }

  async function scan(packageName?: string, pluginFile?: string) {
    if (!state.loaded || state.scanning || state.patching || state.root === 'checking') return false;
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
    load, retryLoad, acceptRecovery, continueWithoutSaving, choosePackage, saveFinding, setSamplesVisible, checkRoot,
    cancelScan, cancelPatch, inspectApk, inspectPluginFile, applyPatch,
    flush: () => queue,
  };
}
