/**
 * Pure per-side computation for one render pass (GUIDE §10.4, §11).
 *
 * Input: the diff, the row array, and render options — output: the line
 * indexes each side must render, and the per-side word-decoration ranges for
 * changed line pairs. The RN hook feeds these into `tokenizeSideLines`.
 */

import type { DiffFile } from "../model";
import type { DiffRow } from "../rows";
import type { DecorativeRange, LineDiffType } from "../word-diff";
import { computeLineDiffDecorations } from "../word-diff";

export interface SideRenderOptions {
  lineDiffType?: LineDiffType;
  maxLineDiffLength?: number;
}

/** The source line indexes a side must render (in row order, deduplicated). */
export function collectSideIndexes(rows: readonly DiffRow[]): {
  deletions: number[];
  additions: number[];
} {
  const deletions = new Set<number>();
  const additions = new Set<number>();
  for (const row of rows) {
    if (row.kind !== "line") {
      continue;
    }
    if (row.deletion != null) {
      deletions.add(row.deletion.lineIndex);
    }
    if (row.addition != null) {
      additions.add(row.addition.lineIndex);
    }
  }
  return {
    deletions: [...deletions],
    additions: [...additions],
  };
}

/** Word-decoration ranges per source line, per side, for changed pairs. */
export function computeDecorationMaps(
  file: DiffFile,
  rows: readonly DiffRow[],
  options: SideRenderOptions = {},
): {
  deletions: Map<number, DecorativeRange[]>;
  additions: Map<number, DecorativeRange[]>;
} {
  const deletions = new Map<number, DecorativeRange[]>();
  const additions = new Map<number, DecorativeRange[]>();
  const lineDiffType = options.lineDiffType ?? "word-alt";

  for (const row of rows) {
    if (row.kind !== "line" || row.lineType === "context" || row.lineType === "context-expanded") {
      continue;
    }
    const deletion = row.deletion;
    const addition = row.addition;
    if (deletion == null || addition == null) {
      continue;
    }
    const deletionText = file.deletionLines[deletion.lineIndex] ?? "";
    const additionText = file.additionLines[addition.lineIndex] ?? "";
    const result = computeLineDiffDecorations(deletionText, additionText, {
      lineDiffType,
      maxLineDiffLength: options.maxLineDiffLength,
    });
    if (result == null) {
      continue;
    }
    if (result.deletions.length > 0) {
      deletions.set(deletion.lineIndex, result.deletions);
    }
    if (result.additions.length > 0) {
      additions.set(addition.lineIndex, result.additions);
    }
  }

  return { deletions, additions };
}
