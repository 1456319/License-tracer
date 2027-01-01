export type Category = 'Licensing' | 'Process exit' | 'Activity close' | 'Lifecycle';
export type InstructionRow = { o: number; t: string; d: string };
export type Finding = {
  id: string; appId: string; category: Category; method: string; owner: string; signature: string;
  file: string; line: number | null; explanation: string; evidence: string; source: string[];
  origin?: 'apk'; dexEntry?: string; instructionOffset?: number; callersTruncated?: boolean;
  kind?: 'api' | 'string';
  instructions?: InstructionRow[];
  callers: { method: string; owner: string; note: string }[];
};
export const packages = [
  { id: 'atlas', name: 'Atlas Notes', packageName: 'dev.example.atlas', version: '2.4.1', size: '8.6 MB', icon: 'note.text' as const, date: 'Today, 08:42', file: 'atlas-notes-2.4.1.apk' },
  { id: 'tempo', name: 'Tempo Player', packageName: 'dev.example.tempo', version: '1.8.0', size: '12.3 MB', icon: 'waveform' as const, date: 'Yesterday, 18:16', file: 'tempo-player-1.8.0.apk' },
  { id: 'pocket', name: 'Pocket Tasks', packageName: 'dev.example.pocket', version: '3.0.2', size: '5.1 MB', icon: 'checklist' as const, date: 'Dec 22, 14:30', file: 'pocket-tasks-3.0.2.apk' },
];
const atlas: Finding[] = [
  { id: 'atlas-exit', appId: 'atlas', category: 'Activity close', method: 'closeIfSessionEnded()', owner: 'SessionActivity', signature: 'void closeIfSessionEnded(Session session)', file: 'dev/example/atlas/SessionActivity.java', line: 84,
    explanation: 'Closes the current activity when the sample session has ended. This is an explicit close, not an unhandled crash.', evidence: 'Activity.finish() is reached when session.isEnded() is true.',
    source: ['private void closeIfSessionEnded(Session session) {', '    if (session.isEnded()) {', '        finish();', '    }', '}'],
    callers: [{ method: 'onResume()', owner: 'SessionActivity', note: 'Activity returns to the foreground' }, { method: 'refreshSession()', owner: 'SessionController', note: 'Reads local session state' }, { method: 'closeIfSessionEnded()', owner: 'SessionActivity', note: 'Calls Activity.finish() at line 86' }] },
  { id: 'atlas-plan', appId: 'atlas', category: 'Licensing', method: 'evaluatePlan()', owner: 'EntitlementGate', signature: 'PlanState evaluatePlan(Account account)', file: 'dev/example/atlas/EntitlementGate.java', line: 42,
    explanation: 'Maps a sample account’s plan label to a UI entitlement state. This example does not inspect signatures or cryptographic verification.', evidence: 'A local plan state determines which screen is displayed.',
    source: ['PlanState evaluatePlan(Account account) {', '    if (account.plan().isExpired()) {', '        return PlanState.EXPIRED;', '    }', '    return PlanState.ACTIVE;', '}'],
    callers: [{ method: 'onCreate()', owner: 'MainActivity', note: 'Opens the application' }, { method: 'loadAccount()', owner: 'AccountRepository', note: 'Loads example account state' }, { method: 'evaluatePlan()', owner: 'EntitlementGate', note: 'Returns a UI plan state' }] },
  { id: 'atlas-expiry', appId: 'atlas', category: 'Licensing', method: 'showExpiredPlan()', owner: 'PlanActivity', signature: 'void showExpiredPlan(PlanState state)', file: 'dev/example/atlas/PlanActivity.java', line: 63,
    explanation: 'Displays an expired-plan message based on an existing entitlement state.', evidence: 'PlanState.EXPIRED selects the expired-plan view.',
    source: ['void showExpiredPlan(PlanState state) {', '    if (state == PlanState.EXPIRED) {', '        showExpiredMessage();', '    }', '}'],
    callers: [{ method: 'onStart()', owner: 'PlanActivity', note: 'Plan screen becomes visible' }, { method: 'showExpiredPlan()', owner: 'PlanActivity', note: 'Selects the informational view' }] },
  { id: 'atlas-stack', appId: 'atlas', category: 'Process exit', method: 'terminateIfTampered()', owner: 'NavigationController', signature: 'void terminateIfTampered(Session session)', file: 'dev/example/atlas/NavigationController.java', line: 112,
    explanation: 'Kills the process when the sample session state fails its integrity check. A process exit ends every activity in the task, not just one screen.', evidence: 'System.exit(1) is reached when session.integrityCheck() is false.',
    source: ['void terminateIfTampered(Session session) {', '    if (!session.integrityCheck()) {', '        System.exit(1);', '    }', '}'],
    callers: [{ method: 'onResume()', owner: 'SessionActivity', note: 'Session state is checked when the activity resumes' }, { method: 'terminateIfTampered()', owner: 'NavigationController', note: 'Exits the process on a failed check' }] },
  { id: 'atlas-result', appId: 'atlas', category: 'Activity close', method: 'completeEditor()', owner: 'EditorActivity', signature: 'void completeEditor()', file: 'dev/example/atlas/EditorActivity.java', line: 158,
    explanation: 'Returns a successful result and closes the editor. This is normal navigation, not a crash.', evidence: 'setResult(RESULT_OK) is followed by finish().',
    source: ['void completeEditor() {', '    setResult(RESULT_OK);', '    finish();', '}'],
    callers: [{ method: 'onSaveSelected()', owner: 'EditorActivity', note: 'Example document is saved' }, { method: 'completeEditor()', owner: 'EditorActivity', note: 'Returns to the parent screen' }] },
  { id: 'atlas-lifecycle', appId: 'atlas', category: 'Lifecycle', method: 'onStop()', owner: 'SessionActivity', signature: 'void onStop()', file: 'dev/example/atlas/SessionActivity.java', line: 96,
    explanation: 'Releases an observer when the activity stops. Stopping an activity does not by itself prove a process exit.', evidence: 'The lifecycle callback detaches the session observer.',
    source: ['protected void onStop() {', '    super.onStop();', '    sessionObserver.detach();', '}'],
    callers: [{ method: 'onStop()', owner: 'SessionActivity', note: 'Android lifecycle callback' }] },
];
export const findings: Finding[] = [...atlas,
  ...atlas.filter(f => ['Activity close', 'Licensing', 'Process exit'].includes(f.category)).slice(0, 3).map(f => ({ ...f, id: f.id.replace('atlas', 'tempo'), appId: 'tempo', file: f.file.replace('atlas', 'tempo') })),
  ...atlas.filter(f => f.category !== 'Licensing').slice(0, 2).map(f => ({ ...f, id: f.id.replace('atlas', 'pocket'), appId: 'pocket', file: f.file.replace('atlas', 'pocket') })),
];
export type FindingFilter = 'All' | Category | 'Saved';
export function selectFindings(appId: string, category: FindingFilter = 'All', query = '', saved: string[] = []) {
  const term = query.trim().toLowerCase();
  return findings.filter(f => f.appId === appId && (category === 'All' || (category === 'Saved' ? saved.includes(f.id) : f.category === category)) && `${f.method} ${f.owner} ${f.file} ${f.category}`.toLowerCase().includes(term));
}
export function toggleSaved(current: string[], id: string) {
  return current.includes(id) ? current.filter(value => value !== id) : [...current, id];
}
