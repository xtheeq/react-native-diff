/**
 * Legend List integration (GUIDE §14).
 *
 * The list owns virtualization: it measures what it renders, so we only describe
 * our rows to it. This module is the **only** place that knows the Legend List
 * API, and it is pure — `buildDiffListProps` maps our rows onto list props and
 * is unit-tested without rendering anything; `DiffLegendList` is the JSX shell.
 *
 * Four list behaviours are load-bearing here:
 *
 * - `getFixedItemSize` — a number is a claim the list trusts instead of
 *   measuring, so only heights we can keep are reported: separators (they set
 *   their own) and line rows that cannot grow. Wrapped rows, annotated rows and
 *   no-EOF rows return `undefined` (see `layout.ts`).
 * - `keyExtractor` — rows are keyed by content, not position: the list anchors
 *   scroll and caches measured sizes by key, so position keys would restore the
 *   wrong row after expansion and carry one file's sizes into the next
 *   (see `diffRowKey`).
 * - `extraData` — the list memoizes each row container on
 *   `[itemKey, data, extraData]`, and our row objects are stable across renders,
 *   so changed token segments, selection or theme must travel through
 *   `extraData` or recycled rows render stale content.
 * - `onViewableItemsChanged` — reports the visible and read-ahead ends, which
 *   drive the tokenization prefix (see `advanceListWindow`).
 */

import type { ReactElement, ReactNode } from "react";
import type {
  LegendListProps,
  LegendListRenderItemProps,
  OnViewableItemsChanged,
} from "@legendapp/list/react-native";

import { diffRowKey, type DiffRow } from "../rows";
import { fixedRowSize, type RowMetrics } from "./layout";

/** Row kinds the list pools separately when recycling items. */
export type DiffRowType = DiffRow["kind"];

/** What the list reports about its viewport, as exclusive row ends. */
export interface ListViewportReport {
  /** First row the list considers visible. */
  start: number;
  /** Exclusive end of the rows the list says are visible. */
  visibleEnd: number;
  /** Exclusive end of the read-ahead range; never before `visibleEnd`. */
  end: number;
}

/** The tokenization prefix: rows `[0, end)` carry highlighted content. */
export interface ListWindow {
  /** First row the list considers visible. */
  start: number;
  /** Exclusive end of the tokenized prefix. */
  end: number;
}

export interface DiffListConfig {
  /** Row metrics that drive the fixed sizes we can predict. */
  metrics: RowMetrics;
  /** Annotation blocks rendered under a row (separators always report 0). */
  annotationCount: (row: DiffRow) => number;
  /**
   * Whether rows wrap. Repeating it here keeps every number `getFixedItemSize`
   * reports honest, so the list only measures what it has to.
   */
  wrapLines: boolean;
  /** Hides `undefined` for unmeasured rows; defaults to the row height. */
  estimatedItemSize?: number;
  /** Pixels rendered beyond the viewport; defaults to 250. */
  drawDistance?: number;
  /** Reuse row components across indexes; defaults to true. */
  recycleItems?: boolean;
  /** Anchor visible content while rows resize; defaults to `{ data: true }`. */
  maintainVisibleContentPosition?: LegendListProps<DiffRow>["maintainVisibleContentPosition"];
  /**
   * Identity of the *dataset* behind the rows. Set it when the rows start
   * describing a different file: it both resets the list's caches and scopes the
   * row keys, so the previous file's measured heights cannot be reused for a row
   * that happens to share an index. Leave it alone while the same file updates
   * (streaming patches, expansion) so scroll position can be preserved.
   */
  datasetKey?: LegendListProps<DiffRow>["dataKey"];
}

/** Rows tokenized before the list has measured anything. */
export const DEFAULT_INITIAL_WINDOW_ROWS = 50;
/** Default pre-render distance in pixels (matches the library default). */
export const DEFAULT_DRAW_DISTANCE = 250;

export interface BuildDiffListPropsInput {
  rows: DiffRow[];
  /** Renders one row; the list supplies identity, not us. */
  renderRow: (row: DiffRow, index: number) => ReactNode;
  /** Receives the list's viewport report whenever it changes. */
  onWindowChange: (report: ListViewportReport) => void;
  /** Identity token for everything rendered inside a row (see above). */
  extraData: unknown;
  ListHeaderComponent?: ReactElement | null;
  config: DiffListConfig;
}

/**
 * The props this integration sets on the list — every one of them, so the
 * mapping can't omit one by accident, and callers can read the contract without
 * opening `LegendListProps`.
 */
export interface DiffListProps {
  data: DiffRow[];
  renderItem: (info: LegendListRenderItemProps<DiffRow>) => ReactNode;
  keyExtractor: (row: DiffRow, index: number) => string;
  getItemType: (row: DiffRow, index: number) => DiffRowType;
  getFixedItemSize: (row: DiffRow, index: number, type: string | undefined) => number | undefined;
  estimatedItemSize: number;
  drawDistance: number;
  recycleItems: boolean;
  maintainVisibleContentPosition: LegendListProps<DiffRow>["maintainVisibleContentPosition"];
  extraData: unknown;
  dataKey: LegendListProps<DiffRow>["dataKey"];
  onViewableItemsChanged: OnViewableItemsChanged<DiffRow>;
  ListHeaderComponent: ReactElement | null | undefined;
}

/** Rows of headroom the prefix keeps ahead of the visible rows. */
export const DEFAULT_TOKEN_WINDOW_STEP = 25;

/**
 * Extends the tokenization prefix for a new viewport report.
 *
 * Tokenizing re-runs Shiki from the file start on every change (a mid-file slice
 * has no grammar state), so this cannot follow the viewport row by row. It does
 * two things, in this order of priority:
 *
 * 1. A row the list says is **visible** must never sit outside the prefix, or it
 *    renders un-highlighted until the user scrolls — so the prefix jumps past
 *    `visibleEnd` immediately, with at least `step` rows of headroom.
 * 2. Growth for read-ahead alone waits until the report moves `step` rows past
 *    the prefix, which bounds re-tokenizing to roughly one run per `step` rows.
 *
 * The prefix never shrinks: those rows are already tokenized, and dropping them
 * would only pay for them again on the way back.
 */
export function advanceListWindow(
  current: ListWindow,
  report: ListViewportReport,
  step: number = DEFAULT_TOKEN_WINDOW_STEP,
): ListWindow {
  if (report.visibleEnd > current.end) {
    return { start: report.start, end: Math.max(report.end, report.visibleEnd + step) };
  }
  if (report.end > current.end + step) {
    return { start: report.start, end: report.end };
  }
  return current;
}

/**
 * The rows to tokenize for a prefix end.
 *
 * Returns the array itself when the prefix covers it, so the common
 * "everything is visible" case allocates nothing.
 */
export function prefixRows<T>(rows: readonly T[], end: number): readonly T[] {
  if (end >= rows.length) {
    return rows;
  }
  return end <= 0 ? EMPTY_ROWS : rows.slice(0, end);
}

const EMPTY_ROWS: readonly never[] = [];

/**
 * Normalizes a list viewport report: the library's edges are inclusive and are
 * `-1` before the first layout, so both are clamped to `[0, rowCount]`.
 */
export function windowFromViewport(
  viewport: { start: number; end: number; endBuffered: number },
  rowCount: number,
): ListViewportReport {
  const clamp = (inclusiveEnd: number) => Math.max(0, Math.min(rowCount, inclusiveEnd + 1));
  const start = Math.max(0, Math.min(rowCount, viewport.start));
  const visibleEnd = Math.max(start, clamp(viewport.end));
  return { start, visibleEnd, end: Math.max(visibleEnd, clamp(viewport.endBuffered)) };
}

/**
 * Maps our rows onto Legend List props. Pure: given the same input it produces
 * the same props, so the mapping is unit-tested instead of the rendered list.
 */
export function buildDiffListProps({
  rows,
  renderRow,
  onWindowChange,
  extraData,
  ListHeaderComponent,
  config,
}: BuildDiffListPropsInput): DiffListProps {
  const {
    metrics,
    annotationCount,
    wrapLines,
    estimatedItemSize,
    drawDistance = DEFAULT_DRAW_DISTANCE,
    recycleItems = true,
    maintainVisibleContentPosition = { data: true },
    datasetKey,
  } = config;

  return {
    data: rows,
    keyExtractor: (row) =>
      datasetKey == null ? diffRowKey(row) : `${datasetKey}|${diffRowKey(row)}`,
    renderItem: ({ item, index }: LegendListRenderItemProps<DiffRow>) => renderRow(item, index),
    getItemType: (row) => row.kind,
    getFixedItemSize: (row) =>
      fixedRowSize(row, metrics, { wrapLines, annotationCount: annotationCount(row) }),
    estimatedItemSize: estimatedItemSize ?? metrics.rowHeight,
    drawDistance,
    recycleItems,
    maintainVisibleContentPosition,
    extraData,
    dataKey: datasetKey,
    onViewableItemsChanged: (info) => onWindowChange(windowFromViewport(info, rows.length)),
    ListHeaderComponent,
  };
}
