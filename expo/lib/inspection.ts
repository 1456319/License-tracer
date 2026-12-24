import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useSyncExternalStore } from 'react';
import { findings as examples, type FindingFilter } from './inspection-data';
import { filterFindings } from './scan-report';
import { nativeInspection, nativeUnavailableReason, scanErrorMessage } from './native-inspection';
import { createInspectionStore, visiblePackages } from './inspection-store';
export type { Category, Finding, FindingFilter } from './inspection-data';

const store = createInspectionStore(AsyncStorage, nativeInspection, nativeUnavailableReason, scanErrorMessage);
export const { choosePackage, saveFinding, setSamplesVisible, checkRoot, cancelScan, inspectApk } = store;

export function useInspection() {
  const state = useSyncExternalStore(store.subscribe, store.getState, store.getState);
  useEffect(() => { void store.load(); }, []);
  return state;
}

export function currentReport() {
  const state = store.getState();
  return state.reports.find(r => r.app.id === state.selectedAppId);
}

export function isWorkspaceVisible() {
  return store.getState().samplesVisible || !!currentReport();
}

export function selectFindings(appId: string, category: FindingFilter = 'All', query = '', saved: string[] = []) {
  const state = store.getState();
  const data = state.reports.find(r => r.app.id === appId)?.findings ?? (state.samplesVisible ? examples : []);
  return filterFindings(data, appId, category, query, saved);
}

export { visiblePackages };
