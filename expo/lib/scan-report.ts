import type { Finding, FindingFilter } from './inspection-data';

export type InspectionPackage = {
  id: string; name: string; packageName: string; version: string; size: string;
  icon: 'note.text' | 'waveform' | 'checklist' | 'shippingbox'; date: string; file: string; origin?: 'apk';
  /** Present on imported-file reports so the patch engine can reopen the same document. */
  sourceUri?: string;
};
export type ScanReport = {
  app: InspectionPackage; findings: Finding[]; dexEntries: string[]; methodsScanned: number;
  elapsedMs: number; limitations: string[]; installed: boolean; device: { model: string; apiLevel: number };
};
export const MAX_REPORT_CHARACTERS = 480_000;
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const text = (v: unknown): v is string => typeof v === 'string';
const strings = (v: unknown): v is string[] => Array.isArray(v) && v.every(text);
const integer = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;

// Validate persisted/native reports at the boundary. Samples never stand in for failed scans.
export function isScanReport(value: unknown): value is ScanReport {
  if (!object(value) || !object(value.app) || value.app.origin !== 'apk' || !text(value.app.id) || !/^apk-[a-zA-Z0-9-]{1,64}$/.test(value.app.id)) return false;
  if (!['name', 'packageName', 'version', 'size', 'date', 'file'].every(k => text((value.app as Record<string, unknown>)[k])) || value.app.icon !== 'shippingbox') return false;
  if (!strings(value.dexEntries) || value.dexEntries.length === 0 || !strings(value.limitations) || !integer(value.methodsScanned) || !integer(value.elapsedMs) || typeof value.installed !== 'boolean') return false;
  const sourceUri = (value.app as Record<string, unknown>)['sourceUri'];
  if (sourceUri !== undefined && (!text(sourceUri) || !/^(?:content|file):\/\//.test(sourceUri))) return false;
  if (!object(value.device) || !text(value.device.model) || !integer(value.device.apiLevel)) return false;
  const appId = value.app.id;
  if (!value.app.packageName || value.dexEntries.length > 64 || new Set(value.dexEntries).size !== value.dexEntries.length) return false;
  if (JSON.stringify([value]).length > MAX_REPORT_CHARACTERS) return false;
  if (!Array.isArray(value.findings) || value.findings.length > 1000) return false;
  const ids = new Set<string>();
  return value.findings.every(f => {
    if (!object(f) || f.origin !== 'apk' || f.appId !== appId || !text(f.id) || !f.id.startsWith(appId + '-') || !/^\d{1,4}$/.test(f.id.slice(appId.length + 1)) || ids.has(f.id)) return false;
    ids.add(f.id);
    return (f.category === 'Licensing' || f.category === 'Process exit' || f.category === 'Activity close') &&
      ['method', 'owner', 'signature', 'file', 'explanation', 'evidence', 'dexEntry'].every(k => text(f[k])) &&
      value.dexEntries instanceof Array && value.dexEntries.includes(f.dexEntry) && integer(f.instructionOffset) &&
      (f.line === null || integer(f.line)) && strings(f.source) && f.source.length > 0 && typeof f.callersTruncated === 'boolean' &&
      Array.isArray(f.callers) && f.callers.length <= 100 && f.callers.every(c => object(c) && text(c.method) && text(c.owner) && text(c.note)) &&
      (f.instructions === undefined || (Array.isArray(f.instructions) && f.instructions.length <= 64 &&
        f.instructions.every(row => object(row) && integer(row.o) && text(row.t) && row.t.length >= 1 && row.t.length <= 32 && text(row.d) && row.d.length >= 1 && row.d.length <= 240)));
  });
}

const HARD_EXIT_REFERENCE = /(?:Ljava\/lang\/System;->exit|Ljava\/lang\/Runtime;->(?:exit|halt)|Landroid\/os\/Process;->(?:killProcess|sendSignal))/;

/** Reports saved before the Self-closing split used one combined category.
 *  Maps each legacy finding by its evidence text so saved reports stay loadable. */
export function migrateLegacyReport(report: unknown): unknown {
  if (!object(report) || !Array.isArray(report.findings)) return report;
  for (const finding of report.findings) {
    if (!object(finding) || finding.category !== 'Self-closing') continue;
    const evidence = typeof finding.evidence === 'string' ? finding.evidence : '';
    finding.category = HARD_EXIT_REFERENCE.test(evidence) ? 'Process exit' : 'Activity close';
  }
  return report;
}

export function filterFindings(data: Finding[], appId: string, category: FindingFilter = 'All', query = '', saved: string[] = []) {
  const term = query.trim().toLowerCase();
  return data.filter(f => f.appId === appId && (category === 'All' || (category === 'Saved' ? saved.includes(f.id) : f.category === category)) && `${f.method} ${f.owner} ${f.file} ${f.category} ${f.signature}`.toLowerCase().includes(term));
}

export function retainReports(previous: ScanReport[], incoming: ScanReport) {
  // Bound the complete AsyncStorage row below Android's per-row read limit, including UTF-8 expansion.
  const next = [incoming, ...previous.filter(r => r.app.id !== incoming.app.id)].slice(0, 3);
  while (JSON.stringify(next).length > MAX_REPORT_CHARACTERS && next.length > 1) next.pop();
  if (JSON.stringify(next).length > MAX_REPORT_CHARACTERS) throw new Error('report_limit');
  return next;
}

export function locationLabel(finding: Finding) {
  if (finding.origin === 'apk') return `${finding.dexEntry} · offset 0x${(finding.instructionOffset ?? 0).toString(16)}${finding.line == null ? ' · no Java line available' : ` · debug line ${finding.line}`}`;
  return `Line ${finding.line} · classes.dex · example source`;
}