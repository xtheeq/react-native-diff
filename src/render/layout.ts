/**
 * Row layout math for virtualization (GUIDE §14).
 *
 * RN's FlatList needs deterministic per-item heights for `getItemLayout`.
 * We precompute a per-row pixel-height array + prefix sums so any row index
 * maps to an exact offset. All numeric, pure, unit-tested.
 */

import type { DiffRow } from "../rows";

export interface RowMetrics {
  /** Height of a single line row (reference default: 20). */
  rowHeight: number;
  /** Height of a hunk/separator row. */
  hunkHeight: number;
  /** Estimated extra height per line annotation (GUIDE §13 caveat). */
  annotationHeight: number;
  /** Extra height for the `\ No newline at end of file` marker. */
  noEofHeight: number;
}

export const DEFAULT_ROW_METRICS: RowMetrics = {
  rowHeight: 20,
  hunkHeight: 28,
  annotationHeight: 20,
  noEofHeight: 16,
};

export interface RowLayout {
  /** Pixel height per DiffRow index. */
  heights: number[];
  /** `prefix[i]` = sum of heights[0..i); `total = prefix[rows.length]`. */
  prefix: number[];
  total: number;
}

/** Pixel height of a single row (excluding caller-provided extras). */
export function rowHeightFor(row: DiffRow, metrics: RowMetrics): number {
  if (row.kind !== "line") {
    // separators (and any reserved expansion rows) use the hunk height
    return metrics.hunkHeight;
  }
  const base = metrics.rowHeight;
  const noEof =
    (row.deletion?.noEOFCR ?? false) || (row.addition?.noEOFCR ?? false) ? metrics.noEofHeight : 0;
  return base + noEof;
}

/**
 * Computes the per-row heights + prefix sums for a row array.
 *
 * @param extraHeight Optional per-row extra (e.g. annotation blocks).
 */
export function computeRowLayout(
  rows: readonly DiffRow[],
  metrics: RowMetrics = DEFAULT_ROW_METRICS,
  extraHeight?: (row: DiffRow, index: number) => number,
): RowLayout {
  const heights = rows.map((row, index) => {
    const extras = extraHeight?.(row, index) ?? 0;
    return rowHeightFor(row, metrics) + extras;
  });
  const prefix = Array.from({ length: rows.length + 1 }, () => 0);
  prefix[0] = 0;
  for (let index = 0; index < rows.length; index++) {
    prefix[index + 1] = prefix[index] + heights[index];
  }
  return { heights, prefix, total: prefix[rows.length] };
}
