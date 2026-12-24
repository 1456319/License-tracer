import { describe, expect, test } from 'bun:test';
import { selectFindings, toggleSaved } from './inspection-data';
describe('method inspection', () => {
  test('traces an exit to an exact method and source location', () => {
    const matches = selectFindings('atlas', 'Self-closing');
    expect(matches).toHaveLength(3);
    expect(matches[0].method).toBe('closeIfSessionEnded()');
    expect(matches[0].file).toBe('dev/example/atlas/SessionActivity.java');
    expect(matches[0].line).toBe(84);
    expect(matches[0].callers.at(-1)?.method).toBe('closeIfSessionEnded()');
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
