import { describe, expect, test } from 'bun:test';
import { selectFindings, toggleSaved } from './inspection-data';
import { migrateLegacyReport } from './scan-report';
describe('method inspection', () => {
  test('legacy Self-closing reports migrate to the split categories', () => {
    const report: { findings: { category: string; evidence: string }[] } = { findings: [
      { category: 'Self-closing', evidence: 'The containing method directly invokes Landroid/app/Activity;->finish()V at DEX code-unit offset 0x0.' },
      { category: 'Self-closing', evidence: 'The containing method directly invokes Ljava/lang/System;->exit(I)V at DEX code-unit offset 0x0.' },
    ] };
    migrateLegacyReport(report);
    expect(report.findings[0].category).toBe('Activity close');
    expect(report.findings[1].category).toBe('Process exit');
  });
  test('traces an activity close to an exact method and source location', () => {
    const matches = selectFindings('atlas', 'Activity close');
    expect(matches).toHaveLength(2);
    expect(matches[0].method).toBe('closeIfSessionEnded()');
    expect(matches[0].file).toBe('dev/example/atlas/SessionActivity.java');
    expect(matches[0].line).toBe(84);
    expect(matches[0].callers.at(-1)?.method).toBe('closeIfSessionEnded()');
  });
  test('process exits are separated from activity-close noise', () => {
    const matches = selectFindings('atlas', 'Process exit');
    expect(matches).toHaveLength(1);
    expect(matches[0].method).toBe('terminateIfTampered()');
    expect(matches[0].category).toBe('Process exit');
  });
  test('licensing filter returns only the selected app’s licensing findings', () => {
    const matches = selectFindings('atlas', 'Licensing');
    expect(matches).toHaveLength(2);
    expect(matches.every(f => f.category === 'Licensing' && f.appId === 'atlas')).toBe(true);
  });
  test('method search ignores letter case and outer spaces', () => {
    expect(selectFindings('atlas', 'All', '  EVALUATEPLAN  ').map(f => f.id)).toEqual(['atlas-plan']);
  });
  test('saved filter does not include findings from another package', () => {
    expect(selectFindings('atlas', 'Saved', '', ['atlas-plan', 'tempo-plan']).map(f => f.id)).toEqual(['atlas-plan']);
  });
  test('saving and removing a method is reversible without duplicates', () => {
    expect(toggleSaved(['atlas-exit'], 'atlas-plan')).toEqual(['atlas-exit', 'atlas-plan']);
    expect(toggleSaved(['atlas-exit', 'atlas-plan'], 'atlas-plan')).toEqual(['atlas-exit']);
  });
});
