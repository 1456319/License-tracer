import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createInspectionStore, isPatchRecord, visiblePackages } from '../lib/inspection-store.ts';
import { filterFindings, isScanReport, locationLabel, MAX_REPORT_CHARACTERS, retainReports } from '../lib/scan-report.ts';
import { buildEdit, editSummary, opsForRow, replacementCaption, validateEdits, valueError } from '../lib/patches.ts';

function report(id = 'apk-1', installed = false) {
  const dexEntry = 'apk[0]/classes.dex';
  return {
    app: { id, packageName: 'app.methodtrace.fixture', name: 'Fixture', origin: 'apk', version: '1',
      size: '1 MB', icon: 'shippingbox', date: '2026-12-24T00:00:00Z', file: 'fixture.apk', sourceUri: 'content://fixture' },
    installed, methodsScanned: 3, elapsedMs: 10, dexEntries: [dexEntry], limitations: [],
    device: { model: 'Test', apiLevel: 35 },
    findings: [{ id: id + '-0', appId: id, category: 'Activity close', method: 'close()', owner: 'Main',
      signature: 'LMain;->close()V', file: 'Main.java', line: null, source: ['close()'], origin: 'apk',
      instructionOffset: 0, dexEntry, explanation: 'Example', evidence: 'Activity.finish()',
      instructions: [{ o: 0, t: 'const/4', d: 'const/4 0x0 (0)' }, { o: 1, t: 'invoke-virtual', d: 'invoke-virtual LMain;->close()V' }],
      callersTruncated: false, callers: [{ method: 'done()', owner: 'Main', note: 'Direct' }] }],
  };
}

function setup(overrides = {}, initial = null) {
  const calls = [];
  let raw = initial;
  let progress;
  const storage = {
    async getItem() { return raw; },
    async setItem(key, data) { calls.push(['write', key]); raw = data; },
  };
  const engine = {
    addListener(event, fn) {
      assert.equal(event, 'onProgress');
      progress = fn;
      return { remove() { calls.push('removed'); } };
    },
    async pickApk() { calls.push('picker'); return 'content://fixture'; },
    async analyze(source, installed) { calls.push([source, installed]); return report('apk-1', installed); },
    async requestRoot() { calls.push('root'); return 'denied'; },
    cancel() { calls.push('cancel'); },
    ...overrides,
  };
  const store = createInspectionStore(storage, overrides === null ? null : engine, 'missing engine', e => e.message);
  return { store, engine, storage, calls, progress: p => progress(p), persisted: () => raw };
}

test('import → direct evidence → save → restart while examples are hidden', async () => {
  const { store, calls, persisted } = setup();
  assert.equal(await store.inspectApk(), false);
  await store.load();
  store.setSamplesVisible(false);
  assert.deepEqual(visiblePackages(store.getState()), []);
  assert.equal(await store.inspectApk(), true);
  assert.equal(calls.includes('picker'), true);
  assert.ok(calls.some(c => c[0] === 'content://fixture' && c[1] === false));
  assert.ok(calls.includes('removed'));
  assert.ok(!calls.includes('root'));
  store.saveFinding('apk-1-0');
  await store.flush();
  const restored = setup({}, persisted()).store;
  await restored.load();
  const state = restored.getState();
  assert.deepEqual(visiblePackages(state).map(p => p.id), ['apk-1']);
  assert.equal(state.selectedAppId, 'apk-1');
  const found = filterFindings(state.reports[0].findings, 'apk-1', 'Saved', ' CLOSE ', state.saved);
  assert.equal(found.length, 1);
  assert.match(locationLabel(found[0]), /offset 0x0 · no Java line/);
  assert.deepEqual(filterFindings(found, 'apk-1', 'Licensing'), []);
  restored.choosePackage('atlas');
  assert.equal(restored.getState().selectedAppId, 'apk-1');
  restored.setSamplesVisible(true);
  restored.choosePackage('atlas');
  restored.setSamplesVisible(false);
  assert.equal(restored.getState().selectedAppId, 'apk-1');
});

test('installed scan binds the selection and never asks for root or opens the picker', async () => {
  const { store, calls, engine } = setup();
  await store.load();
  assert.equal(await store.inspectApk('app.methodtrace.fixture'), true);
  assert.deepEqual(calls[0], ['app.methodtrace.fixture', true]);
  assert.equal(store.getState().root, 'unchecked');
  const previous = store.getState().reports;
  assert.equal(await store.inspectApk('app.different'), false);
  assert.equal(store.getState().reports, previous);
  assert.equal(store.getState().scanError, 'invalid_report');
  engine.analyze = async () => report('apk-2', false);
  assert.equal(await store.inspectApk('app.methodtrace.fixture'), false);
  assert.equal(store.getState().reports, previous);
  await store.checkRoot();
  assert.equal(store.getState().root, 'denied');
  assert.equal(await store.inspectApk(), true);
});

test('picker dismissal, failed scanner, missing module and listener failures do not create reports', async () => {
  for (const overrides of [null, { pickApk: async () => null }, { analyze: async () => { throw Error('no_dex'); } },
    { addListener() { throw Error('listener'); } }, { analyze: async () => ({}) }]) {
    const { store, persisted } = setup(overrides);
    await store.load();
    assert.equal(await store.inspectApk(), false);
    assert.equal(store.getState().scanning, false);
    assert.equal(store.getState().progress, null);
    assert.deepEqual(store.getState().reports, []);
    assert.equal(persisted(), null);
  }
});

test('progress, concurrent taps, cancellation and a late successful native result', async () => {
  const { store, progress, engine, calls, persisted } = setup();
  await store.load();
  await store.inspectApk();
  await store.flush();
  const before = persisted();
  const deferred = Promise.withResolvers();
  engine.analyze = () => deferred.promise;
  const scan = store.inspectApk('app.methodtrace.fixture');
  progress({ stage: 'test', current: 1, total: 2 });
  assert.equal(store.getState().progress.stage, 'test');
  assert.equal(await store.inspectApk(), false);
  store.cancelScan();
  deferred.resolve(report('apk-2', true));
  assert.equal(await scan, false);
  assert.equal(store.getState().scanError, 'cancelled');
  assert.equal(store.getState().scanning, false);
  assert.ok(calls.includes('cancel'));
  await store.flush();
  assert.equal(before, persisted());
  assert.equal(await store.inspectApk('app.methodtrace.fixture'), true);
});

test('cancel during picker prevents analysis even if Android supplies a URI', async () => {
  const { store, calls } = setup();
  await store.load();
  const scan = store.inspectApk();
  store.cancelScan();
  assert.equal(await scan, false);
  assert.deepEqual(calls, ['picker', 'cancel', 'removed']);
});

test('empty results are valid, damaged findings, duplicate IDs and invalid locations are rejected', () => {
  assert.ok(isScanReport({ ...report(), findings: [] }));
  assert.ok(isScanReport(JSON.parse(JSON.stringify(report()))));
  for (const change of [{ origin: 'sample' }, { category: ['Licensing'] }, { id: 'atlas-exit' },
    { instructionOffset: -1 }, { dexEntry: 'bogus' }, { appId: 'apk-2' }, { line: -5 },
    { callers: Array(101).fill(report().findings[0].callers[0]) }, { source: [] }]) {
    const r = report();
    Object.assign(r.findings[0], change);
    assert.equal(isScanReport(r), false);
  }
  const r = report();
  r.findings.push(r.findings[0]);
  assert.equal(isScanReport(r), false);
});

test('three-report cap prunes bookmarks and preserves sample visibility choice', async () => {
  let n = 0;
  const { store } = setup({ analyze: async () => report('apk-' + ++n) });
  await store.load();
  for (let i = 1; i <= 4; i++) {
    await store.inspectApk();
    store.saveFinding('apk-' + i + '-0');
  }
  assert.deepEqual(store.getState().reports.map(r => r.app.id), ['apk-4', 'apk-3', 'apk-2']);
  assert.deepEqual(store.getState().saved, ['apk-2-0', 'apk-3-0', 'apk-4-0']);
  const large = report('apk-5');
  large.limitations = ['x'.repeat(MAX_REPORT_CHARACTERS - 1000)];
  assert.equal(retainReports(store.getState().reports, large).length, 1);
  large.limitations.push('x'.repeat(1500));
  assert.throws(() => retainReports([], large), /report_limit/);
});

test('rehydration drops malformed rows, duplicates and stale selections', async () => {
  const { store } = setup({}, JSON.stringify({ reports: [null, report(), report()], saved: ['stale', 'apk-1-0', 'apk-1-0'], samplesVisible: false, selectedAppId: 'atlas' }));
  await store.load();
  assert.equal(store.getState().reports.length, 1);
  assert.equal(store.getState().selectedAppId, 'apk-1');
  assert.deepEqual(store.getState().saved, ['apk-1-0']);
});

test('damaged JSON stays untouched even after a temporary scan', async () => {
  const { store, persisted } = setup({}, 'bad json');
  await store.load();
  assert.ok(store.getState().storageError);
  store.continueWithoutSaving();
  assert.ok(await store.inspectApk());
  await store.flush();
  assert.equal(persisted(), 'bad json');
});

test('write errors are visible and do not break later saves', async () => {
  const { store, storage } = setup();
  await store.load();
  const write = storage.setItem;
  storage.setItem = async () => { throw Error('disk full'); };
  await store.inspectApk();
  await store.flush();
  assert.ok(store.getState().storageError);
  storage.setItem = write;
  store.saveFinding('apk-1-0');
  await store.flush();
  assert.equal(store.getState().storageError, false);
});

test('instruction rows expose the edit kinds the engine supports', () => {
  const row = (t, d, o = 0) => ({ o, t, d });
  assert.deepEqual(opsForRow(row('const/4', 'const/4 0x0 (0)')), ['setValue']);
  assert.deepEqual(opsForRow(row('const-string', 'const-string "abc"')), ['setValue']);
  assert.deepEqual(opsForRow(row('invoke-virtual', 'invoke-virtual LA;->finish()V')), ['nopCall']);
  assert.deepEqual(opsForRow(row('if-eqz', 'if-eqz -> 0x6')), ['flipBranch']);
  assert.deepEqual(opsForRow(row('sget-boolean', 'sget-boolean')), []);
  assert.equal(valueError(row('const/4', ''), '8'), 'const/4 holds -8 through 7.');
  assert.equal(valueError(row('const/4', ''), '-9'), 'const/4 holds -8 through 7.');
  assert.equal(valueError(row('const/4', ''), '-8'), null);
  assert.equal(valueError(row('const/4', ''), '0x2'), null);
  assert.equal(valueError(row('const/high16', ''), '0x10000'), null);
  assert.equal(valueError(row('const/high16', ''), '1'), 'const/high16 needs a 32-bit multiple of 0x10000.');
  assert.equal(valueError(row('const-string', ''), ''), 'Replacement text must be 1-512 characters.');
  assert.equal(valueError(row('sget', ''), '1'), 'This instruction kind cannot be re-valued.');
  assert.equal(valueError(row('const/4', ''), 'NaN'), 'The new value is not a number.');
  assert.equal(replacementCaption(row('const/4', 'const/4 0x0 (0)'), 'setValue', '2'), 'const/4 0x2 (2)');
  assert.equal(replacementCaption(row('const-string', 'const-string "abc"'), 'setValue', 'xyz'), 'const-string "xyz"');
  assert.equal(replacementCaption(row('invoke-virtual', 'invoke-virtual LA;->finish()V'), 'nopCall'), 'nop');
  assert.equal(replacementCaption(row('if-eqz', 'if-eqz -> 0x6'), 'flipBranch'), 'if-nez -> 0x6');
  const finding = { id: 'apk-1-0', dexEntry: 'apk[0]/classes.dex', owner: 'LMain;', signature: 'LMain;->close()V' };
  const edit = buildEdit(finding, row('const/4', 'const/4 0x0 (0)'), 'setValue', '1');
  assert.deepEqual(edit, { id: 'apk-1-0:0:setValue', dexEntry: 'apk[0]/classes.dex', owner: 'LMain;',
    signature: 'LMain;->close()V', instructionOffset: 0, op: 'setValue', value: '1' });
  assert.equal(buildEdit({ ...finding, dexEntry: undefined }, row('const/4', ''), 'setValue', '1'), null);
  assert.equal(editSummary(edit, [row('const/4', 'const/4 0x0 (0)')]), 'const/4 0x0 (0) → const/4 0x1 (1)');
  assert.equal(validateEdits([edit]), null);
  assert.equal(validateEdits([]), 'Add at least one edit before building a patched APK.');
  assert.equal(validateEdits([edit, edit]), 'Two edits target the same instruction.');
  assert.equal(validateEdits(Array(17).fill(edit).map((e, i) => ({ ...e, id: 'e' + i, instructionOffset: i }))),
    'At most 16 edits can be applied at once.');
});

function patchedVerification(baseId = 'apk-1') {
  const verification = report(baseId + '-patched');
  verification.app.name = 'Fixture (patched)';
  verification.findings = verification.findings.map(f => ({ ...f, appId: baseId + '-patched', id: baseId + '-patched-0' }));
  return verification;
}

function patchResult(baseId = 'apk-1') {
  return {
    artifact: { name: 'patched.apk', path: '/data/patched.apk', sizeBytes: 1048576,
      sha256: 'a'.repeat(64), signedWith: 'Method Trace test key' },
    applied: [{ id: 'e1', op: 'setValue', dexEntry: 'apk[0]/classes.dex', method: 'LMain;->close()V',
      offset: 0, before: 'const/4 0x0 (0)', after: 'const/4 0x1 (1)' }],
    verification: patchedVerification(baseId),
  };
}

test('applyPatch stores the artifact, adds the verification report and persists the record', async () => {
  const { store, calls, persisted } = setup({ patch: async (source, installed, edits, reportId) => {
    calls.push(['patch', source, installed, JSON.parse(edits), reportId]);
    return patchResult();
  } });
  await store.load();
  assert.equal(await store.inspectApk(), true);
  const baseId = store.getState().reports[0].app.id;
  const edit = { id: baseId + '-0:0:setValue', dexEntry: 'apk[0]/classes.dex', owner: 'LMain;',
    signature: 'LMain;->close()V', instructionOffset: 0, op: 'setValue', value: '1' };
  const building = store.applyPatch(baseId, [edit]);
  assert.equal(store.getState().patching, true);
  assert.equal(await store.inspectPluginFile('mp:queued'), false);
  assert.ok(!calls.some(c => c[0] === 'mp:queued'));
  assert.equal(await building, true);
  const state = store.getState();
  assert.equal(state.patching, false);
  assert.equal(state.patchError, null);
  assert.deepEqual(state.patches.map(p => p.baseReportId), [baseId]);
  assert.equal(state.reports[0].app.id, baseId + '-patched');
  assert.match(state.reports[0].app.name, /\(patched\)$/);
  assert.ok(calls.some(c => Array.isArray(c) && c[0] === 'patch' && c[2] === false && c[3][0].id === edit.id));
  assert.equal(state.saved, store.getState().saved);
  await store.flush();
  const restored = setup({}, persisted()).store;
  await restored.load();
  assert.deepEqual(restored.getState().patches.map(p => p.verificationReportId), [baseId + '-patched']);
  assert.ok(isPatchRecord(restored.getState().patches[0]));
});

test('patch failures and invalid results surface messages without touching reports', async () => {
  for (const [override, expected] of [
    [{ patch: async () => { throw Error('edit_not_found'); } }, 'edit_not_found'],
    [{ patch: async () => ({ artifact: {} }) }, 'invalid_report'],
    [{ patch: async () => ({ ...patchResult(), verification: undefined }) }, 'invalid_report'],
    [{ patch: async () => patchResult('apk-9') }, 'invalid_report'],
  ]) {
    const { store } = setup(override);
    await store.load();
    await store.inspectApk();
    const before = store.getState().reports;
    const edit = { id: 'e1', dexEntry: 'apk[0]/classes.dex', owner: 'LMain;',
      signature: 'LMain;->close()V', instructionOffset: 0, op: 'setValue', value: '1' };
    assert.equal(await store.applyPatch('apk-1', [edit]), false);
    assert.equal(store.getState().patchError, expected);
    assert.equal(store.getState().reports, before);
    assert.deepEqual(store.getState().patches, []);
  }
});

test('patches are blocked while scanning, without an engine, and for reports without a source', async () => {
  const noSource = report();
  delete noSource.app.sourceUri;
  const { store, engine } = setup({ analyze: async () => noSource });
  await store.load();
  await store.inspectApk();
  const edit = { id: 'e1', dexEntry: 'apk[0]/classes.dex', owner: 'LMain;',
    signature: 'LMain;->close()V', instructionOffset: 0, op: 'setValue', value: '1' };
  assert.equal(await store.applyPatch('apk-1', [edit]), false);
  assert.equal(store.getState().patchError, 'apk_unreadable');
  const missing = setup(null).store;
  await missing.load();
  assert.equal(await missing.applyPatch('apk-1', [edit]), false);
  assert.equal(missing.getState().patchError, 'missing engine');
  const deferred = Promise.withResolvers();
  const busy = setup({ analyze: () => deferred.promise, patch: async (source, installed, edits, reportId) => patchResult(reportId) }).store;
  await busy.load();
  const scan = busy.inspectApk();
  assert.equal(await busy.applyPatch('apk-1', [edit]), false);
  busy.cancelScan();
  deferred.resolve(report('apk-2', true));
  assert.equal(await scan, false);
  // The cancelled scan stored nothing; a normal installed scan then enables patching.
  assert.equal(await busy.inspectApk('app.methodtrace.fixture'), true);
  assert.equal(await busy.applyPatch('apk-2', [{ ...edit, id: 'e2' }]), true);
});

test('damaged patch records are dropped on rehydration and oversized lists are capped', async () => {
  const good = { baseReportId: 'apk-1', verificationReportId: 'apk-1-patched', at: '2026-12-25T00:00:00Z',
    artifact: { name: 'p.apk', sizeBytes: 10, sha256: 'b'.repeat(64), signedWith: 'Method Trace test key' },
    applied: [{ id: 'e1', op: 'nopCall', dexEntry: 'apk[0]/classes.dex', method: 'm', offset: 0, before: 'a', after: 'nop' }] };
  const damaged = { ...good, sha256: undefined, artifact: { ...good.artifact, sha256: 'nope' } };
  const sixteen = Array.from({ length: 16 }, (_, i) => ({ ...good, verificationReportId: 'apk-1-patched-' + i }));
  const { store } = setup({}, JSON.stringify({ reports: [report()], patches: [good, damaged, null, ...sixteen] }));
  await store.load();
  assert.equal(store.getState().patches.length, 8);
  assert.equal(store.getState().patches[0].verificationReportId, 'apk-1-patched');
  assert.equal(store.getState().patches[7].verificationReportId, 'apk-1-patched-6');
});

test('reports with instruction rows and source URIs validate; malformed ones do not', () => {
  assert.ok(isScanReport(report()));
  const withUri = report();
  withUri.app.sourceUri = 'content://downloads/fixture';
  assert.ok(isScanReport(withUri));
  const badUri = report();
  badUri.app.sourceUri = 'javascript:alert(1)';
  assert.equal(isScanReport(badUri), false);
  for (const change of [
    { instructions: [{ o: -1, t: 'const/4', d: 'const/4 0x0 (0)' }] },
    { instructions: [{ o: 0, t: '', d: 'const/4 0x0 (0)' }] },
    { instructions: [{ o: 0, t: 'const/4' }] },
    { instructions: Array.from({ length: 65 }, (_, o) => ({ o, t: 'nop', d: 'nop' })) },
  ]) {
    const r = report();
    Object.assign(r.findings[0], change);
    assert.equal(isScanReport(r), false);
  }
});

test('a fresh workspace starts with scan actions, examples remain opt-in across restart', async () => {
  const { store, persisted } = setup();
  await store.load();
  assert.deepEqual(visiblePackages(store.getState()), []);
  store.setSamplesVisible(true);
  store.choosePackage('tempo');
  await store.flush();
  const restored = setup({}, persisted()).store;
  await restored.load();
  assert.equal(restored.getState().selectedAppId, 'tempo');
  assert.equal(restored.getState().samplesVisible, true);
});

test('a transient startup read failure cannot overwrite reports before retry', async () => {
  const data = JSON.stringify({ reports: [report()], saved: ['apk-1-0'], samplesVisible: false });
  const { store, storage, persisted } = setup({}, data);
  const read = storage.getItem;
  storage.getItem = async () => { throw Error('locked'); };
  await store.load();
  store.setSamplesVisible(true);
  await store.flush();
  assert.equal(persisted(), data);
  assert.equal(store.getState().loaded, false);
  assert.equal(store.getState().storageError, true);
  storage.getItem = read;
  await store.retryLoad();
  assert.equal(store.getState().loaded, true);
  assert.equal(store.getState().storageError, false);
  assert.equal(store.getState().selectedAppId, 'apk-1');
  assert.deepEqual(store.getState().saved, ['apk-1-0']);
});

test('temporary scans after an unreadable workspace never replace the stored copy', async () => {
  const data = JSON.stringify({ reports: [report('apk-old')] });
  const { store, storage, persisted } = setup({}, data);
  storage.getItem = async () => { throw Error('locked'); };
  await store.load();
  store.continueWithoutSaving();
  assert.ok(await store.inspectApk());
  store.saveFinding('apk-1-0');
  assert.deepEqual(store.getState().saved, ['apk-1-0']);
  await store.flush();
  assert.equal(persisted(), data);
  assert.equal(store.getState().temporary, true);
});

test('a stale progress callback cannot replace the progress of a new scan', async () => {
  const listeners = [];
  const { store, engine } = setup({ addListener(_, fn) {
    listeners.push(fn);
    return { remove() { throw Error('already detached'); } };
  } });
  await store.load();
  await store.inspectApk();
  const deferred = Promise.withResolvers();
  engine.analyze = () => deferred.promise;
  const next = store.inspectApk('app.methodtrace.fixture');
  listeners[1]({ stage: 'Current', current: 1, total: 2 });
  listeners[0]({ stage: 'Stale', current: 2, total: 2 });
  deferred.resolve(report('apk-2', true));
  assert.equal(store.getState().progress.stage, 'Current');
  assert.equal(await next, true);
});

test('MP file action uses the report pipeline without the picker, an installed scan or root', async () => {
  const { store, calls, engine } = setup();
  await store.load();
  assert.equal(await store.inspectPluginFile('file:///untrusted'), false);
  const shared = report();
  delete shared.app.sourceUri;
  const analyze = engine.analyze;
  engine.analyze = async (...args) => { await analyze(...args); return shared; };
  assert.equal(await store.inspectPluginFile('mp:test'), true);
  assert.equal(store.getState().reports[0].app.sourceUri, undefined);
  assert.deepEqual(calls[0], ['mp:test', false]);
  assert.equal(store.getState().selectedAppId, 'apk-1');
  assert.equal(store.getState().reports[0].installed, false);
  const previous = store.getState().reports;
  engine.analyze = async () => report('apk-unexpected', true);
  assert.equal(await store.inspectPluginFile('mp:second'), false);
  assert.equal(store.getState().reports, previous);
  assert.equal(store.getState().scanError, 'invalid_report');
  assert.ok(!calls.includes('picker') && !calls.includes('root'));
});

test('cancel releases an unresolved picker and its late result cannot replace another scan', async () => {
  const picker = Promise.withResolvers();
  const { store, calls } = setup({ pickApk: () => picker.promise });
  await store.load();
  const first = store.inspectApk();
  store.cancelScan();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(store.getState().scanning, false);
  assert.equal(await first, false);
  assert.equal(await store.inspectApk('app.methodtrace.fixture'), true);
  picker.resolve('content://old');
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(!calls.some(c => c[0] === 'content://old'));
  assert.equal(store.getState().reports.length, 1);
  assert.equal(store.getState().reports[0].installed, true);
});

test('partial recovery protects damaged reports and bookmarks until explicitly accepted', async () => {
  const bad = report('apk-damaged');
  bad.findings[0].source = [];
  const original = JSON.stringify({ reports: [bad, report()], saved: ['apk-damaged-0', 'apk-1-0'], samplesVisible: false });
  const { store, persisted } = setup({}, original);
  await store.load();
  store.choosePackage('apk-1');
  store.saveFinding('apk-1-0');
  await store.flush();
  assert.equal(persisted(), original);
  assert.equal(store.getState().skippedReports, 1);
  assert.equal(store.getState().loaded, false);
  assert.equal(store.getState().storageError, true);
  assert.deepEqual(store.getState().saved, ['apk-1-0']);
  store.acceptRecovery();
  await store.flush();
  assert.equal(store.getState().loaded, true);
  assert.deepEqual(JSON.parse(persisted()).reports, [report()]);
  assert.deepEqual(JSON.parse(persisted()).saved, ['apk-1-0']);
});

test('temporary recovery never overwrites the original, even if all reports are unreadable', async () => {
  for (const reports of [[null], [report(), null], 'broken']) {
    const original = JSON.stringify({ reports });
    const { store, persisted } = setup({}, original);
    await store.load();
    assert.ok(store.getState().storageError);
    store.continueWithoutSaving();
    store.acceptRecovery();
    assert.ok(await store.inspectApk());
    await store.flush();
    assert.equal(persisted(), original);
  }
});

test('an MP file that failed before consumption can be retried exactly once without a picker', async () => {
  let pending = 'mp:retry';
  const { store, calls, engine } = setup({ pendingPluginFile: () => pending });
  await store.load();
  const register = engine.addListener;
  engine.addListener = () => { throw Error('listener'); };
  assert.equal(await store.inspectPluginFile(pending), false);
  assert.equal(store.getState().retryPlugin, pending);
  engine.addListener = register;
  engine.analyze = async source => {
    assert.equal(source, pending);
    pending = null;
    return report();
  };
  assert.ok(await store.inspectPluginFile('mp:retry'));
  assert.equal(store.getState().retryPlugin, null);
  assert.ok(!calls.includes('picker'));
  assert.equal(store.getState().reports.length, 1);
});

test('scanner display names round-trip to the native owner and inconsistent records are rejected', () => {
  const owner = 'app.methodtrace.fixture.Fixture';
  const descriptor = 'Lapp/methodtrace/fixture/Fixture;';
  const target = { id: 'apk-1-0', dexEntry: 'apk[0]/classes.dex', owner, signature: descriptor + '->closeFixture()V' };
  const row = { o: 0, t: 'const/4', d: 'const/4 0x1 (1)' };
  const edit = buildEdit(target, row, 'setValue', '2');
  assert.equal(edit?.owner, descriptor);
  assert.equal(target.owner, owner);
  assert.equal(buildEdit({ ...target, owner: 'Different' }, row, 'setValue', '2'), null);
});
