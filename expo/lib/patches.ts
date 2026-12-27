// Value-edit planning for the patch engine. These checks mirror the native DexPatcher
// pre-conditions so the UI can explain problems before a build; the native side remains
// authoritative and re-validates every edit when the patched APK is actually written.

import type { InstructionRow } from './inspection-data';

export type { InstructionRow };

export type PatchOp = 'setValue' | 'nopCall' | 'flipBranch';
export type PatchEdit = {
  id: string; dexEntry: string; owner: string; signature: string;
  instructionOffset: number; op: PatchOp; value?: string;
};
export type PatchArtifact = { name: string; path?: string; sizeBytes: number; sha256: string; signedWith: string };
export type AppliedEdit = { id: string; op: PatchOp; dexEntry: string; method: string; offset: number; before: string; after: string };

export const MAX_EDITS = 16;

const CONST_OPCODES = new Set([
  'const', 'const/4', 'const/16', 'const/high16',
  'const-wide', 'const-wide/16', 'const-wide/32', 'const-wide/high16',
  'const-string', 'const-string/jumbo',
]);

const FLIPPED: Record<string, string> = {
  'if-eqz': 'if-nez', 'if-nez': 'if-eqz', 'if-eq': 'if-ne', 'if-ne': 'if-eq',
  'if-ltz': 'if-gez', 'if-gez': 'if-ltz', 'if-gtz': 'if-lez', 'if-lez': 'if-gtz',
  'if-lt': 'if-ge', 'if-ge': 'if-lt', 'if-gt': 'if-le', 'if-le': 'if-gt',
};

const isConstString = (opcode: string) => opcode === 'const-string' || opcode === 'const-string/jumbo';

/** Which edit kinds the engine accepts for one instruction row. */
export function opsForRow(row: InstructionRow): PatchOp[] {
  if (isConstString(row.t)) return ['setValue'];
  if (CONST_OPCODES.has(row.t)) return ['setValue'];
  if (row.t.startsWith('invoke-')) return ['nopCall'];
  if (FLIPPED[row.t]) return ['flipBranch'];
  return [];
}

/** Why the value cannot be used with this row, or null when it fits. */
export function valueError(row: InstructionRow, value: string | undefined): string | null {
  if (isConstString(row.t)) {
    const text = value ?? '';
    return text.length >= 1 && text.length <= 512 ? null : 'Replacement text must be 1-512 characters.';
  }
  if (!CONST_OPCODES.has(row.t)) return 'This instruction kind cannot be re-valued.';
  const trimmed = (value ?? '').trim();
  let parsed: bigint;
  try {
    parsed = trimmed.startsWith('-0x') || trimmed.startsWith('-0X') ? -BigInt(trimmed.slice(1)) : BigInt(trimmed);
  } catch {
    return 'The new value is not a number.';
  }
  switch (row.t) {
    case 'const/4': return parsed >= -8n && parsed <= 7n ? null : 'const/4 holds -8 through 7.';
    case 'const/16': case 'const-wide/16': return parsed >= -32768n && parsed <= 32767n ? null : 'This slot holds -32768 through 32767.';
    case 'const/high16': return (parsed & 0xffffn) === 0n && parsed >= -2147483648n && parsed <= 2147483647n ? null : 'const/high16 needs a 32-bit multiple of 0x10000.';
    case 'const-wide/high16': return (parsed & 0xffffffffn) === 0n && parsed >= -(2n ** 63n) && parsed <= 2n ** 63n - 1n ? null : 'const-wide/high16 needs a multiple of 0x100000000.';
    case 'const': case 'const-wide/32': return parsed >= -2147483648n && parsed <= 2147483647n ? null : 'This slot holds a 32-bit value.';
    case 'const-wide': return parsed >= -(2n ** 63n) && parsed <= 2n ** 63n - 1n ? null : 'This slot holds a 64-bit value.';
    default: return 'This instruction kind cannot be re-valued.';
  }
}

/** Canonical numeric string the native parser accepts: plain decimal, sign preserved. */
export function canonicalValue(row: InstructionRow, value: string): string {
  if (isConstString(row.t)) return value;
  const trimmed = value.trim();
  return (trimmed.startsWith('-0x') ? -BigInt(trimmed.slice(1)) : BigInt(trimmed)).toString();
}

/** Caption of the rebuilt instruction, mirroring DexText.describe on the native side. */
export function replacementCaption(row: InstructionRow, op: PatchOp, value?: string): string {
  if (op === 'nopCall') return 'nop';
  if (op === 'flipBranch') return `${FLIPPED[row.t] ?? row.t}${row.d.slice(row.t.length)}`;
  if (isConstString(row.t)) return `${row.t} "${value}"`;
  const parsed = BigInt(canonicalValue(row, value ?? '0'));
  return `${row.t} 0x${parsed.toString(16)} (${parsed})`;
}

export function buildEdit(finding: { id: string; dexEntry?: string; owner: string; signature: string }, row: InstructionRow, op: PatchOp, value?: string): PatchEdit | null {
  if (!finding.dexEntry) return null;
  // Scanner results use dotted names for display. Native identity is the
  // descriptor in the signature. Both representations must agree.
  const owner = /^(L[^;]+;)->/.exec(finding.signature)?.[1];
  if (!owner || (finding.owner !== owner && finding.owner !== owner.slice(1, -1).replace(/\//g, '.'))) return null;
  return {
    id: `${finding.id}:${row.o}:${op}`,
    dexEntry: finding.dexEntry,
    owner,
    signature: finding.signature,
    instructionOffset: row.o,
    op,
    value,
  };
}

/** One-line human summary of a pending or applied edit. */
export function editSummary(edit: { op: PatchOp; instructionOffset: number; before?: string; after?: string; value?: string }, rows: InstructionRow[] | undefined): string {
  const row = rows?.find(candidate => candidate.o === edit.instructionOffset);
  if (edit.before && edit.after) return `${edit.before} → ${edit.after}`;
  if (!row) return `0x${edit.instructionOffset.toString(16)} ${edit.op}`;
  return `${row.d} → ${replacementCaption(row, edit.op, edit.value)}`;
}

/** Client-side gate mirroring the native limits; null when the batch can be sent. */
export function validateEdits(edits: PatchEdit[]): string | null {
  if (edits.length < 1) return 'Add at least one edit before building a patched APK.';
  if (edits.length > MAX_EDITS) return `At most ${MAX_EDITS} edits can be applied at once.`;
  const seen = new Set<string>();
  for (const edit of edits) {
    const key = `${edit.signature}@${edit.instructionOffset}`;
    if (seen.has(key)) return 'Two edits target the same instruction.';
    seen.add(key);
  }
  return null;
}
