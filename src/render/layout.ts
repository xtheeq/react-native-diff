/**
 * Row sizing for the virtualized list (GUIDE §14).
 *
 * The list measures what it renders, so this module only supplies the sizes we
 * can predict exactly: line and separator heights come from `RowMetrics`, and a
 * row carrying host-rendered annotation blocks reports `undefined` so the list
 * measures it instead of trusting an estimate.
 */

import type { DiffRow } from "../rows";

export interface RowMetrics {
  /** Height of a single line row (reference default: 20). */
  rowHeight: number;
  /** Height of a hunk/separator row. */
  hunkHeight: number;
  /** Estimated height per line annotation, used only to size an unmeasured row. */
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

/** Pixel height of a row's own content, excluding annotation blocks. */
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
 * Per-row pixel heights + prefix sums, used by the FlatList path for
 * `getItemLayout` until the list swap lands.
 */
export interface RowLayout {
  /** Pixel height per DiffRow index. */
  heights: number[];
  /** `prefix[i]` = sum of heights[0..i); `total = prefix[rows.length]`. */
  prefix: number[];
  total: number;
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

/** Total height of `count` stacked annotation blocks under one row. */
export function annotationBlockHeight(count: number, metrics: RowMetrics): number {
  return count > 0 ? count * metrics.annotationHeight : 0;
}

/**
 * Exact pixel height of a row, or `undefined` when the row's height depends on
 * host-rendered content.
 *
 * The list's `getFixedItemSize` returns this: a known number lets the list
 * compute offsets without measuring, and `undefined` tells it to measure — which
 * is what an annotation block needs, since only the host knows how tall its
 * rendered content is.
 */
export function fixedRowSize(
  row: DiffRow,
  metrics: RowMetrics,
  annotationCount = 0,
): number | undefined {
  if (annotationCount > 0) {
    return undefined;
  }
  return rowHeightFor(row, metrics);
}
