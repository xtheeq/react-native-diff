/**
 * Legend List integration (GUIDE §14).
 *
 * The list owns virtualization: it measures what it renders, so we only describe
 * our rows to it. This module is the **only** place that knows the Legend List
 * API, and it is pure — `buildDiffListProps` maps our rows onto list props and
 * is unit-tested without rendering anything; `DiffLegendList` is the JSX shell.
 *
 * Three list behaviours are load-bearing here:
 *
 * - `getFixedItemSize` — we know most row heights, so offsets need no measuring.
 *   Rows with host-rendered annotations return `undefined` and get measured.
 * - `extraData` — the list memoizes each row container on
 *   `[itemKey, data, extraData]`, and our row objects are stable across renders,
 *   so changed token segments, selection or theme must travel through
 *   `extraData` or recycled rows render stale content.
 * - `onViewableItemsChanged` — reports `start`/`end` plus buffered edges, which
 *   is the tokenization window (a prefix, see `tokenize-pipeline.ts`).
 */

import type { ReactElement, ReactNode } from "react";
import type {
  LegendListProps,
  LegendListRenderItemProps,
  OnViewableItemsChanged,
} from "@legendapp/list/react-native";

import type { DiffRow } from "../rows";
import { fixedRowSize, type RowMetrics } from "./layout";

/** Row kinds the list pools separately when recycling items. */
export type DiffRowType = DiffRow["kind"];

/** Rows the list wants content for; tokenization covers `[0, end)`. */
export interface ListWindow {
  /** First row the list considers visible. */
  start: number;
  /** Exclusive end of the buffered range. */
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
   * describing a different file so the list drops its measurement caches; leave
   * it alone while the same file updates (streaming patches, expansion) so
   * `maintainVisibleContentPosition` can hold the reader's place.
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
  /** Receives the tokenization window whenever it changes. */
  onWindowChange: (window: ListWindow) => void;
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

/** Rows the list must move past before the tokenization prefix is extended. */
export const DEFAULT_TOKEN_WINDOW_STEP = 25;

/**
 * Decides when to extend the tokenization prefix.
 *
 * Tokenizing re-runs Shiki from the file start on every change (a mid-file slice
 * has no grammar state), so following the viewport row by row would re-tokenize
 * on every scroll tick. The prefix therefore only grows once the list has moved
 * `step` rows past it, and never shrinks: those rows are already tokenized, and
 * dropping them would only pay for them again on the way back.
 */
export function advanceListWindow(
  current: ListWindow,
  next: ListWindow,
  step: number = DEFAULT_TOKEN_WINDOW_STEP,
): ListWindow {
  if (next.end > current.end + step) {
    return { start: next.start, end: next.end };
  }
  return current;
}

/** Converts a list viewport report into the window we tokenize. */
export function windowFromViewport(
  viewport: { start: number; endBuffered: number },
  rowCount: number,
): ListWindow {
  // Before the first layout the list reports -1 for both edges.
  const start = Math.max(0, viewport.start);
  const end = Math.max(start, Math.min(rowCount, viewport.endBuffered + 1));
  return { start, end };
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
    keyExtractor: (_row, index) => String(index),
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
