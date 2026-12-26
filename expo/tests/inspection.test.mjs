import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createInspectionStore, visiblePackages } from '../lib/inspection-store.ts';
import { filterFindings, isScanReport, locationLabel, MAX_REPORT_CHARACTERS, retainReports } from '../lib/scan-report.ts';

function report(id = 'apk-1', installed = false) {
  const dexEntry = 'apk[0]/classes.dex';
  return {
    app: { id, packageName: 'app.methodtrace.fixture', name: 'Fixture', origin: 'apk', version: '1',
      size: '1 MB', icon: 'shippingbox', date: '2026-12-24T00:00:00Z', file: 'fixture.apk' },
    installed, methodsScanned: 3, elapsedMs: 10, dexEntries: [dexEntry], limitations: [],
    device: { model: 'Test', apiLevel: 35 },
    findings: [{ id: id + '-0', appId: id, category: 'Self-closing', method: 'close()', owner: 'Main',
      signature: 'LMain;->close()V', file: 'Main.java', line: null, source: ['close()'], origin: 'apk',
      instructionOffset: 0, dexEntry, explanation: 'Example', evidence: 'Activity.finish()',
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
  assert.equal(await store.inspectPluginFile('mp:test'), true);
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
