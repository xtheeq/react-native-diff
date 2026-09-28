/**
 * Row sizing for the virtualized list (GUIDE §14).
 *
 * The list measures what it renders, so this module only makes claims it can
 * keep: a separator sets its own height, and a one-line row is exactly one line
 * tall. Anything whose height depends on content or on wrapping is reported as
 * `undefined` so the list measures it instead of trusting a guess.
 */

import type { DiffRow } from "../rows";
import type { DiffThemeTypography } from "../themes";

export interface RowMetrics {
  /** Height of a single, unwrapped line row (reference default: 20). */
  rowHeight: number;
  /** Height of a hunk/separator row. */
  hunkHeight: number;
}

export const DEFAULT_ROW_METRICS: RowMetrics = {
  rowHeight: 20,
  hunkHeight: 28,
};

export interface RowMetricOverrides {
  /** Caller's line-row height, if given. */
  rowHeight?: number;
  /** Caller's separator height, if given. */
  hunkHeight?: number;
}

/**
 * Row metrics from the caller's overrides and the theme.
 *
 * A line row is never shorter than the text it holds, so its height is raised to
 * the theme's line height — the number we hand the list has to be the number
 * that renders, or the offsets after it are wrong.
 */
export function resolveRowMetrics(
  { rowHeight, hunkHeight }: RowMetricOverrides,
  typography: DiffThemeTypography,
): RowMetrics {
  return {
    rowHeight: Math.max(rowHeight ?? typography.codeLineHeight, typography.codeLineHeight),
    hunkHeight: hunkHeight ?? DEFAULT_ROW_METRICS.hunkHeight,
  };
}

/** Pixel height of a row's own content, excluding annotation blocks. */
export function rowHeightFor(row: DiffRow, metrics: RowMetrics): number {
  if (row.kind !== "line") {
    // A separator renders at exactly this height (`DiffSeparatorRow`).
    return metrics.hunkHeight;
  }
  return metrics.rowHeight;
}

export interface FixedRowSizeOptions {
  /** Wrapped rows grow with their content and must be measured. */
  wrapLines: boolean;
  /** Annotation blocks rendered under the row (host content). */
  annotationCount?: number;
}

/**
 * The height to tell the list, or `undefined` when it must measure.
 *
 * A number is a *claim*: the list caches it as a known size and skips measuring,
 * so it is only returned when the rendered height is certain —
 *
 * - separators, which set `height: metrics.hunkHeight`;
 * - line rows that cannot grow: not wrapped, no annotation blocks and no
 *   no-end-of-file marker.
 *
 * Everything else returns `undefined`. Guessing here is worse than measuring:
 * a wrong claim desyncs every offset after it.
 */
export function fixedRowSize(
  row: DiffRow,
  metrics: RowMetrics,
  { wrapLines, annotationCount = 0 }: FixedRowSizeOptions,
): number | undefined {
  if (row.kind !== "line") {
    return metrics.hunkHeight;
  }
  if (wrapLines || annotationCount > 0) {
    return undefined;
  }
  if ((row.deletion?.noEOFCR ?? false) || (row.addition?.noEOFCR ?? false)) {
    return undefined;
  }
  return rowHeightFor(row, metrics);
}
