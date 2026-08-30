/**
 * Row iteration model (GUIDE §9).
 *
 * Transforms a parsed `DiffFile` into a flat, dense array of `DiffRow`s — the
 * single contract a virtualized render list consumes. Ports the reference
 * implementation's `iterateOverDiff` walker (collapsed/expanded region
 * bookkeeping, split pairing, unified stacking, dense row indices) plus its
 * layout decisions.
 *
 * Coordinate spaces:
 * - `LineCell.unifiedRow` / `LineCell.splitRow` are **dense rendered-row
 *   indices** for the given `diffStyle` (context + change rows, including
 *   auto-expanded context runs; collapsed gaps are represented by separator
 *   rows instead of hidden line rows).
 * - `LineCell.lineNumber` is the 1-based real file line number; `lineIndex`
 *   is the 0-based index into `DiffFile.deletionLines`/`additionLines`.
 */

import type { ChangeBlock, DiffFile, Hunk, RenderedLineType } from "./model";
import { getHunkSideEndBoundary, getHunkSideStartBoundary } from "./parse-patch";

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

/** A user-expanded slice of a collapsed unchanged region (GUIDE §9). */
export interface HunkExpansionRegion {
  fromStart: number;
  fromEnd: number;
}

/** One rendered column of a line row (deletion column or addition column). */
export interface LineCell {
  side: "deletions" | "additions";
  /** 1-based real file line number. */
  lineNumber: number;
  /** 0-based index into `DiffFile.deletionLines` / `additionLines`. */
  lineIndex: number;
  lineType: RenderedLineType;
  /** Dense rendered-row index in unified view. */
  unifiedRow: number;
  /** Dense rendered-row index in split view. */
  splitRow: number;
  /** True when this line has no trailing newline at end of file. */
  noEOFCR: boolean;
}

/**
 * A line row.
 *
 * Unified view: one code column; `addition`/`deletion` both carry the shared
 * text row with their respective file numbers (context), or just one side on
 * added/removed rows.
 *
 * Split view: each column renders one cell; a change row with unequal sides
 * leaves the shorter side's cell undefined — an empty buffer column.
 */
export interface DiffLineRow {
  kind: "line";
  hunkIndex: number;
  lineType: RenderedLineType;
  deletion?: LineCell;
  addition?: LineCell;
  /** Hidden unchanged lines represented by the separator directly above
   * (0 unless a collapsed gap precedes this row). */
  collapsedBefore: number;
  /** Hidden trailing unchanged lines (only set on the final row of a
   * collapsed trailing region). */
  collapsedAfter: number;
}

/** A collapsed-unchanged-context separator: a seam replacing hidden lines. */
export interface DiffSeparatorRow {
  kind: "separator";
  hunkIndex: number;
  /** Raw `@@ -a,b +c,d @@` header of the following hunk. */
  hunkSpecs?: string;
  hunkContext?: string;
  /** Hidden unchanged lines above the seam (a hunk's collapsed leading gap;
   * expanding "up" reveals these). */
  collapsedUp: number;
  /** Hidden unchanged lines below the seam (a file's collapsed trailing gap;
   * expanding "down" reveals these). */
  collapsedDown: number;
  /** True when the seam can be expanded (non-partial diffs). */
  expandable: boolean;
}

/** Reserved for user-triggered expansion affordances; never emitted by
 * `computeDiffRows`. */
export interface DiffExpansionRow {
  kind: "expansion";
}

export type DiffRow = DiffLineRow | DiffSeparatorRow | DiffExpansionRow;

export interface ComputeDiffRowsOptions {
  /** Render style. Defaults to `'unified'`. */
  diffStyle?: "unified" | "split";
  /**
   * When true, render every unchanged context line. When false, collapsed
   * unchanged gaps render as separators (with `expandedRegions` slices shown
   * as context). Defaults to true.
   */
  expandUnchanged?: boolean;
  /** Unchanged gaps at or below this size render as context even in collapse
   * mode. Reference default is 1. */
  collapsedContextThreshold?: number;
  /** User expansion slices per hunk; `true` expands everything. */
  expandedRegions?: Map<number, HunkExpansionRegion> | true;
  /** Dense rendered-row window start (0-based). */
  startRow?: number;
  /** Maximum number of rendered rows to include. */
  rowCount?: number;
}

// ---------------------------------------------------------------------------
// Row building
// ---------------------------------------------------------------------------

const DEFAULT_COLLAPSED_CONTEXT_THRESHOLD = 1;

/**
 * Computes the flat row array for a diff in the requested style.
 *
 * A collapsed unchanged gap produces exactly one `separator` row (with
 * `collapsedUp` for a hunk's leading gap or `collapsedDown` for a trailing
 * gap). Partial expansion slices render as `context-expanded` lines.
 */
export function computeDiffRows(file: DiffFile, options: ComputeDiffRowsOptions = {}): DiffRow[] {
  const {
    diffStyle = "unified",
    expandUnchanged = true,
    collapsedContextThreshold = DEFAULT_COLLAPSED_CONTEXT_THRESHOLD,
    expandedRegions,
    startRow = 0,
    rowCount = Infinity,
  } = options;

  const rows: DiffRow[] = [];
  const expanded = expandUnchanged ? true : expandedRegions;

  // Indices are in final-row space (separators included), so drive the walker
  // over the full range and slice the result. The ported walker's own
  // `startingLine`/`totalLines` window (line-row space) is retained for the
  // later virtualization pass (GUIDE §14).
  iterateOverDiff(file, diffStyle, 0, Infinity, expanded, collapsedContextThreshold, (props) => {
    const { hunkIndex, hunk, collapsedBefore, collapsedAfter, type, deletion, addition } = props;
    if (collapsedBefore > 0) {
      rows.push({
        kind: "separator",
        hunkIndex,
        hunkSpecs: hunk?.hunkSpecs,
        hunkContext: hunk?.hunkContext,
        collapsedUp: collapsedBefore,
        collapsedDown: 0,
        expandable: !file.isPartial,
      });
    }

    const cells = makeCells(type, deletion, addition);
    rows.push({
      kind: "line",
      hunkIndex,
      lineType: rowsLineType(cells),
      deletion: cells.deletion,
      addition: cells.addition,
      collapsedBefore,
      collapsedAfter,
    });

    if (collapsedAfter > 0) {
      rows.push({
        kind: "separator",
        hunkIndex,
        hunkSpecs: hunk?.hunkSpecs,
        hunkContext: hunk?.hunkContext,
        collapsedUp: 0,
        collapsedDown: collapsedAfter,
        expandable: !file.isPartial,
      });
    }
  });

  if (startRow === 0 && rowCount === Infinity) {
    return rows;
  }
  const end = rowCount === Infinity ? undefined : startRow + rowCount;
  return rows.slice(startRow, end);
}

interface LineCells {
  deletion?: LineCell;
  addition?: LineCell;
}

function makeCells(
  type: "context" | "context-expanded" | "change",
  deletion?: RowLineMetadata,
  addition?: RowLineMetadata,
): LineCells {
  const cells: LineCells = {};
  if (deletion != null) {
    cells.deletion = {
      side: "deletions",
      lineNumber: deletion.lineNumber,
      lineIndex: deletion.lineIndex,
      lineType: type === "change" ? "change-deletion" : type,
      unifiedRow: deletion.unifiedRow,
      splitRow: deletion.splitRow,
      noEOFCR: deletion.noEOFCR,
    };
  }
  if (addition != null) {
    cells.addition = {
      side: "additions",
      lineNumber: addition.lineNumber,
      lineIndex: addition.lineIndex,
      lineType: type === "change" ? "change-addition" : type,
      unifiedRow: addition.unifiedRow,
      splitRow: addition.splitRow,
      noEOFCR: addition.noEOFCR,
    };
  }
  return cells;
}

function rowsLineType(cells: LineCells): RenderedLineType {
  return cells.deletion?.lineType ?? cells.addition?.lineType ?? ("context" as const);
}

// ---------------------------------------------------------------------------
// Iteration internals (ported from iterateOverDiff.ts)
// ---------------------------------------------------------------------------

interface RowLineMetadata {
  lineNumber: number;
  lineIndex: number;
  noEOFCR: boolean;
  unifiedRow: number;
  splitRow: number;
}

interface RowEmitProps {
  hunkIndex: number;
  hunk: Hunk | undefined;
  collapsedBefore: number;
  collapsedAfter: number;
  type: "context" | "context-expanded" | "change";
  deletion?: RowLineMetadata;
  addition?: RowLineMetadata;
}

type RowEmitCallback = (props: RowEmitProps) => void;

type DiffStyle = "unified" | "split";

interface IterationState {
  isWindowedHighlight: boolean;
  viewportStart: number;
  viewportEnd: number;
  splitCount: number;
  unifiedCount: number;
  shouldBreak(): boolean;
  shouldSkip(unifiedHeight: number, splitHeight: number): boolean;
  incrementCounts(unifiedValue: number, splitValue: number): void;
  isInWindow(unifiedHeight: number, splitHeight: number): boolean;
  isInUnifiedWindow(height: number): boolean;
  isInSplitWindow(height: number): boolean;
  emit(props: RowEmitProps, silent?: boolean): boolean;
  callback: RowEmitCallback;
}

function iterateOverDiff(
  diff: DiffFile,
  diffStyle: DiffStyle,
  startingLine: number,
  totalLines: number,
  expandedHunks: Map<number, HunkExpansionRegion> | true | undefined,
  collapsedContextThreshold: number,
  callback: RowEmitCallback,
): void {
  const iterationStart = getIterationStartState({
    diff,
    diffStyle,
    startingLine,
    expandedHunks,
    collapsedContextThreshold,
  });
  const state: IterationState = {
    viewportStart: startingLine,
    viewportEnd: startingLine + totalLines,
    isWindowedHighlight: startingLine > 0 || totalLines < Infinity,
    splitCount: iterationStart.splitCount,
    unifiedCount: iterationStart.unifiedCount,
    callback,
    shouldBreak() {
      if (!state.isWindowedHighlight) {
        return false;
      }
      const breakUnified = state.unifiedCount >= startingLine + totalLines;
      const breakSplit = state.splitCount >= startingLine + totalLines;
      return diffStyle === "unified" ? breakUnified : breakSplit;
    },
    shouldSkip(unifiedCount: number, splitCount: number) {
      if (!state.isWindowedHighlight) {
        return false;
      }
      const skipUnified = unifiedCount > 0 && state.unifiedCount + unifiedCount <= startingLine;
      const skipSplit = splitCount > 0 && state.splitCount + splitCount <= startingLine;
      return diffStyle === "unified" ? skipUnified : skipSplit;
    },
    incrementCounts(unifiedValue: number, splitValue: number) {
      if (diffStyle === "unified") {
        state.unifiedCount += unifiedValue;
      } else {
        state.splitCount += splitValue;
      }
    },
    isInWindow(unifiedHeight: number, splitHeight: number) {
      if (!state.isWindowedHighlight) {
        return true;
      }
      const unifiedInWindow = state.isInUnifiedWindow(unifiedHeight);
      const splitInWindow = state.isInSplitWindow(splitHeight);
      return diffStyle === "unified" ? unifiedInWindow : splitInWindow;
    },
    isInUnifiedWindow(unifiedHeight: number) {
      return (
        !state.isWindowedHighlight ||
        (state.unifiedCount >= startingLine - unifiedHeight &&
          state.unifiedCount < startingLine + totalLines)
      );
    },
    isInSplitWindow(splitHeight: number) {
      return (
        !state.isWindowedHighlight ||
        (state.splitCount >= startingLine - splitHeight &&
          state.splitCount < startingLine + totalLines)
      );
    },
    emit(props: RowEmitProps, silent = false): boolean {
      if (!silent) {
        if (diffStyle === "unified") {
          state.unifiedCount += 1;
        } else {
          state.splitCount += 1;
        }
      }
      state.callback(props);
      return false;
    },
  };

  hunkIterator: for (
    let hunkIndex = iterationStart.hunkIndex;
    hunkIndex < diff.hunks.length;
    hunkIndex++
  ) {
    const hunk = diff.hunks[hunkIndex];
    if (hunk == null) {
      throw new Error("iterateOverDiff: invalid hunk index");
    }
    if (state.shouldBreak()) {
      break;
    }

    const deletionBoundary = getHunkSideStartBoundary(hunk.deletionStart, hunk.deletionCount);
    const additionBoundary = getHunkSideStartBoundary(hunk.additionStart, hunk.additionCount);
    const deletionStartIndex =
      !diff.isPartial && hunk.deletionCount === 0 ? deletionBoundary : hunk.deletionLineIndex;
    const additionStartIndex =
      !diff.isPartial && hunk.additionCount === 0 ? additionBoundary : hunk.additionLineIndex;

    const leadingRegion = getExpandedRegion({
      isPartial: diff.isPartial,
      rangeSize: hunk.collapsedBefore,
      expandedHunks,
      hunkIndex,
      collapsedContextThreshold,
    });
    const trailingRegion =
      hunkIndex === diff.hunks.length - 1
        ? getTrailingExpandedRegion({
            fileDiff: diff,
            hunkIndex,
            expandedHunks,
            collapsedContextThreshold,
          })
        : undefined;
    const expandedLineCount = leadingRegion.fromStart + leadingRegion.fromEnd;

    const getTrailingCollapsedAfter = (unifiedRowIndex: number, splitRowIndex: number) => {
      if (
        trailingRegion == null ||
        trailingRegion.collapsedLines <= 0 ||
        trailingRegion.fromStart + trailingRegion.fromEnd > 0
      ) {
        return 0;
      }
      if (diffStyle === "unified") {
        return unifiedRowIndex === hunk.unifiedLineStart + hunk.unifiedLineCount - 1
          ? trailingRegion.collapsedLines
          : 0;
      }
      return splitRowIndex === hunk.splitLineStart + hunk.splitLineCount - 1
        ? trailingRegion.collapsedLines
        : 0;
    };

    let consumedCollapsed = leadingRegion.collapsedLines === 0;
    const consumePendingCollapsed = () => {
      if (consumedCollapsed) {
        return 0;
      }
      consumedCollapsed = true;
      return leadingRegion.collapsedLines;
    };

    // Leading expanded region: context slices at the edges of a collapsed gap.
    if (!state.shouldSkip(expandedLineCount, expandedLineCount)) {
      let unifiedRow = hunk.unifiedLineStart - leadingRegion.rangeSize;
      let splitRow = hunk.splitLineStart - leadingRegion.rangeSize;

      let deletionLineIndex = deletionStartIndex - leadingRegion.rangeSize;
      let additionLineIndex = additionStartIndex - leadingRegion.rangeSize;
      let deletionLineNumber = deletionBoundary + 1 - leadingRegion.rangeSize;
      let additionLineNumber = additionBoundary + 1 - leadingRegion.rangeSize;

      if (
        walkContextLines(state, leadingRegion.fromStart, diffStyle, (index) => {
          return state.emit({
            hunkIndex,
            hunk,
            collapsedBefore: 0,
            collapsedAfter: 0,
            type: "context-expanded",
            deletion: {
              lineNumber: deletionLineNumber + index,
              lineIndex: deletionLineIndex + index,
              noEOFCR: false,
              unifiedRow: unifiedRow + index,
              splitRow: splitRow + index,
            },
            addition: {
              unifiedRow: unifiedRow + index,
              splitRow: splitRow + index,
              lineIndex: additionLineIndex + index,
              lineNumber: additionLineNumber + index,
              noEOFCR: false,
            },
          });
        })
      ) {
        break hunkIterator;
      }

      unifiedRow = hunk.unifiedLineStart - leadingRegion.fromEnd;
      splitRow = hunk.splitLineStart - leadingRegion.fromEnd;

      deletionLineIndex = deletionStartIndex - leadingRegion.fromEnd;
      additionLineIndex = additionStartIndex - leadingRegion.fromEnd;
      deletionLineNumber = deletionBoundary + 1 - leadingRegion.fromEnd;
      additionLineNumber = additionBoundary + 1 - leadingRegion.fromEnd;
      if (
        walkContextLines(
          state,
          leadingRegion.fromEnd,
          diffStyle,
          (index) => {
            return state.emit({
              hunkIndex,
              hunk,
              collapsedBefore: consumePendingCollapsed(),
              collapsedAfter: 0,
              type: "context-expanded",
              deletion: {
                lineNumber: deletionLineNumber + index,
                lineIndex: deletionLineIndex + index,
                noEOFCR: false,
                unifiedRow: unifiedRow + index,
                splitRow: splitRow + index,
              },
              addition: {
                unifiedRow: unifiedRow + index,
                splitRow: splitRow + index,
                lineIndex: additionLineIndex + index,
                lineNumber: additionLineNumber + index,
                noEOFCR: false,
              },
            });
          },
          () => {
            // The collapsed separator belongs before this fromEnd slice. If
            // the render window starts inside the slice, consume it with the
            // skipped rows so it is not attached to the first emitted row.
            consumePendingCollapsed();
          },
        )
      ) {
        break hunkIterator;
      }
    } else {
      state.incrementCounts(expandedLineCount, expandedLineCount);
      consumePendingCollapsed();
    }

    let unifiedRow = hunk.unifiedLineStart;
    let splitRow = hunk.splitLineStart;

    let deletionLineIndex = deletionStartIndex;
    let additionLineIndex = additionStartIndex;
    let deletionLineNumber = deletionBoundary + 1;
    let additionLineNumber = additionBoundary + 1;
    const lastContent = hunk.hunkContent[hunk.hunkContent.length - 1];

    for (const content of hunk.hunkContent) {
      if (state.shouldBreak()) {
        break hunkIterator;
      }

      const isLastContent = content === lastContent;

      // Hunk context content.
      if (content.type === "context") {
        if (!state.shouldSkip(content.lines, content.lines)) {
          if (
            walkContextLines(
              state,
              content.lines,
              diffStyle,
              (index) => {
                const isLastLine = isLastContent && index === content.lines - 1;
                const unifiedRowIndex = unifiedRow + index;
                const splitRowIndex = splitRow + index;
                return state.emit({
                  hunkIndex,
                  hunk,
                  collapsedBefore: consumePendingCollapsed(),
                  collapsedAfter: getTrailingCollapsedAfter(unifiedRowIndex, splitRowIndex),
                  type: "context",
                  deletion: {
                    lineNumber: deletionLineNumber + index,
                    lineIndex: deletionLineIndex + index,
                    noEOFCR: isLastLine && hunk.noEOFCRDeletions,
                    unifiedRow: unifiedRowIndex,
                    splitRow: splitRowIndex,
                  },
                  addition: {
                    unifiedRow: unifiedRowIndex,
                    splitRow: splitRowIndex,
                    lineIndex: additionLineIndex + index,
                    lineNumber: additionLineNumber + index,
                    noEOFCR: isLastLine && hunk.noEOFCRAdditions,
                  },
                });
              },
              () => {
                // When windowing starts inside context content, the leading
                // separator was above the visible range and should not be
                // emitted on the first rendered context line.
                consumePendingCollapsed();
              },
            )
          ) {
            break hunkIterator;
          }
        } else {
          state.incrementCounts(content.lines, content.lines);
          consumePendingCollapsed();
        }
        unifiedRow += content.lines;
        splitRow += content.lines;

        deletionLineIndex += content.lines;
        additionLineIndex += content.lines;
        deletionLineNumber += content.lines;
        additionLineNumber += content.lines;
      }
      // Hunk change content.
      else {
        const splitCount = Math.max(content.deletions, content.additions);
        const unifiedCount = content.deletions + content.additions;
        const shouldSkipChange = state.shouldSkip(unifiedCount, splitCount);
        if (!shouldSkipChange) {
          const iterationRanges = getChangeIterationRanges(state, content, diffStyle);
          const firstRangeStart = iterationRanges[0]?.[0] ?? 0;
          if (firstRangeStart > 0) {
            // Change rows can be windowed from the middle of the block too;
            // in that case the leading separator belongs to skipped rows.
            consumePendingCollapsed();
          }
          for (const [rangeStart, rangeEnd] of iterationRanges) {
            for (let index = rangeStart; index < rangeEnd; index++) {
              const unifiedRowIndex = unifiedRow + index;
              const splitRowIndex =
                diffStyle === "unified"
                  ? splitRow + (index < content.deletions ? index : index - content.deletions)
                  : splitRow + index;
              const collapsedAfter = getTrailingCollapsedAfter(unifiedRowIndex, splitRowIndex);
              state.emit(
                getChangeLineData({
                  hunkIndex,
                  hunk,
                  collapsedBefore: consumePendingCollapsed(),
                  collapsedAfter,
                  diffStyle,
                  index,
                  unifiedRow,
                  splitRow,
                  additionLineIndex,
                  deletionLineIndex,
                  additionLineNumber,
                  deletionLineNumber,
                  content,
                  isLastContent,
                  unifiedCount,
                  splitCount,
                }),
                true,
              );
            }
          }
        }

        consumePendingCollapsed();
        state.incrementCounts(unifiedCount, splitCount);
        unifiedRow += unifiedCount;
        splitRow += splitCount;
        deletionLineIndex += content.deletions;
        additionLineIndex += content.additions;
        deletionLineNumber += content.deletions;
        additionLineNumber += content.additions;
      }
    }

    if (trailingRegion != null) {
      const { collapsedLines, fromStart, fromEnd } = trailingRegion;
      const len = fromStart + fromEnd;
      if (
        walkContextLines(
          state,
          len,
          diffStyle,
          (index) => {
            const isLastLine = index === len - 1;
            return state.emit({
              hunkIndex: diff.hunks.length,
              hunk: undefined,
              collapsedBefore: 0,
              collapsedAfter: isLastLine ? collapsedLines : 0,
              type: "context-expanded",
              deletion: {
                lineNumber: deletionLineNumber + index,
                lineIndex: deletionLineIndex + index,
                noEOFCR: false,
                unifiedRow: unifiedRow + index,
                splitRow: splitRow + index,
              },
              addition: {
                unifiedRow: unifiedRow + index,
                splitRow: splitRow + index,
                lineIndex: additionLineIndex + index,
                lineNumber: additionLineNumber + index,
                noEOFCR: false,
              },
            });
          },
          undefined,
          () => state.shouldBreak(),
        )
      ) {
        break hunkIterator;
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Window seek
// ---------------------------------------------------------------------------

interface IterationStartStateProps {
  diff: DiffFile;
  diffStyle: DiffStyle;
  startingLine: number;
  collapsedContextThreshold: number;
  expandedHunks: Map<number, HunkExpansionRegion> | true | undefined;
}

interface HunkPrefixCount {
  splitCount: number;
  unifiedCount: number;
}

interface IterationStartState {
  hunkIndex: number;
  splitCount: number;
  unifiedCount: number;
}

/**
 * Seek the iterator to the hunk that contains `startingLine` without changing
 * the public meaning of `startingLine`: it is a dense rendered-row index.
 * Hunk prefix counts are binary-searched to find the first hunk whose
 * rendered rows cross `startingLine`, seeding the running counters as if every
 * prior hunk had already been walked.
 */
function getIterationStartState({
  diff,
  diffStyle,
  startingLine,
  expandedHunks,
  collapsedContextThreshold,
}: IterationStartStateProps): IterationStartState {
  if (startingLine <= 0) {
    return { hunkIndex: 0, splitCount: 0, unifiedCount: 0 };
  }

  const prefixCounts = getHunkPrefixCounts({
    diff,
    expandedHunks,
    collapsedContextThreshold,
  });

  let low = 0;
  let high = diff.hunks.length - 1;
  let result = diff.hunks.length;

  while (low <= high) {
    const mid = (low + high) >> 1;
    const counts = prefixCounts[mid + 1];
    if (counts == null) {
      throw new Error("iterateOverDiff: invalid hunk prefix index");
    }
    const selectedCount = diffStyle === "unified" ? counts.unifiedCount : counts.splitCount;

    if (selectedCount > startingLine) {
      result = mid;
      high = mid - 1;
    } else {
      low = mid + 1;
    }
  }

  if (result >= diff.hunks.length) {
    const counts = prefixCounts[diff.hunks.length];
    if (counts == null) {
      throw new Error("iterateOverDiff: invalid terminal hunk prefix index");
    }
    return {
      hunkIndex: diff.hunks.length,
      splitCount: counts.splitCount,
      unifiedCount: counts.unifiedCount,
    };
  }

  const counts = prefixCounts[result];
  if (counts == null) {
    throw new Error("iterateOverDiff: invalid selected hunk prefix index");
  }
  return {
    hunkIndex: result,
    splitCount: counts.splitCount,
    unifiedCount: counts.unifiedCount,
  };
}

/**
 * Build cumulative rendered-row counts at every hunk boundary for the current
 * expansion state. Entry 0 is zero rows before the first hunk; entry N is the
 * split/unified row count after hunks [0, N).
 */
function getHunkPrefixCounts({
  diff,
  expandedHunks,
  collapsedContextThreshold,
}: Omit<IterationStartStateProps, "diffStyle" | "startingLine">): HunkPrefixCount[] {
  let splitCount = 0;
  let unifiedCount = 0;
  const finalHunkIndex = diff.hunks.length - 1;
  const prefixCounts: HunkPrefixCount[] = [{ splitCount: 0, unifiedCount: 0 }];

  for (let index = 0; index < diff.hunks.length; index++) {
    const hunk = diff.hunks[index];
    if (hunk == null) {
      throw new Error("iterateOverDiff: invalid hunk summary index");
    }

    const leadingRegion = getExpandedRegion({
      isPartial: diff.isPartial,
      rangeSize: hunk.collapsedBefore,
      expandedHunks,
      hunkIndex: index,
      collapsedContextThreshold,
    });
    const leadingCount = leadingRegion.fromStart + leadingRegion.fromEnd;
    splitCount += leadingCount + hunk.splitLineCount;
    unifiedCount += leadingCount + hunk.unifiedLineCount;

    const trailingRegion =
      index === finalHunkIndex
        ? getTrailingExpandedRegion({
            fileDiff: diff,
            hunkIndex: index,
            expandedHunks,
            collapsedContextThreshold,
          })
        : undefined;
    if (trailingRegion != null) {
      const trailingCount = trailingRegion.fromStart + trailingRegion.fromEnd;
      splitCount += trailingCount;
      unifiedCount += trailingCount;
    }

    prefixCounts.push({ splitCount, unifiedCount });
  }

  return prefixCounts;
}

// ---------------------------------------------------------------------------
// Context and change-row walking
// ---------------------------------------------------------------------------

type ChangeContentSide = "deletions" | "additions";
type LineIterationBounds = [startIndex: number, endIndex: number];

/**
 * Clip a run of context rows to a single bounded hull around the active
 * rendered window.
 */
function getContextLineIterationBounds(
  state: IterationState,
  count: number,
  diffStyle: DiffStyle,
): LineIterationBounds {
  if (!state.isWindowedHighlight || count <= 0) {
    return [0, count];
  }

  const viewportStart = state.viewportStart;
  const viewportEnd = state.viewportEnd;
  const ranges: LineIterationBounds[] = [];
  const pushRange = (currentCount: number): void => {
    const start = Math.max(0, viewportStart - currentCount);
    const end = Math.min(count, viewportEnd - currentCount);
    if (end > start) {
      ranges.push([start, end]);
    }
  };

  if (diffStyle !== "split") {
    pushRange(state.unifiedCount);
  }
  if (diffStyle !== "unified") {
    pushRange(state.splitCount);
  }

  if (ranges.length === 0) {
    return [0, 0];
  }

  let start = ranges[0][0];
  let end = ranges[0][1];
  for (let index = 1; index < ranges.length; index++) {
    const range = ranges[index];
    start = Math.min(start, range[0]);
    end = Math.max(end, range[1]);
  }
  return [start, end];
}

/**
 * Walk context rows through the active window, keeping split and unified
 * counters aligned. Returns true when iteration should stop.
 */
function walkContextLines(
  state: IterationState,
  count: number,
  diffStyle: DiffStyle,
  callback: (index: number) => boolean | void,
  onSkippedStart?: () => void,
  shouldBreak?: () => boolean,
): boolean {
  const [startIndex, endIndex] = getContextLineIterationBounds(state, count, diffStyle);
  if (startIndex > 0) {
    state.incrementCounts(startIndex, startIndex);
    onSkippedStart?.();
  }

  let index = startIndex;
  while (index < count) {
    if (shouldBreak?.() === true) {
      return true;
    }
    if (index >= endIndex) {
      state.incrementCounts(count - index, count - index);
      break;
    }
    if (state.isInWindow(0, 0)) {
      if (callback(index) === true) {
        return true;
      }
    } else {
      state.incrementCounts(1, 1);
    }
    index++;
  }

  return false;
}

/**
 * Clip a change block to the rows that can be visible in the active
 * coordinate space.
 */
function getChangeIterationRanges(
  state: IterationState,
  content: ChangeBlock,
  diffStyle: DiffStyle,
): LineIterationBounds[] {
  if (!state.isWindowedHighlight) {
    return [
      [
        0,
        diffStyle === "unified"
          ? content.deletions + content.additions
          : Math.max(content.deletions, content.additions),
      ],
    ];
  }
  const useUnified = diffStyle !== "split";
  const useSplit = diffStyle !== "unified";
  const iterationSpace = diffStyle === "unified" ? "unified" : "split";
  const iterationRanges: LineIterationBounds[] = [];
  const getVisibleRange = (start: number, count: number): LineIterationBounds | undefined => {
    const end = start + count;
    if (end <= state.viewportStart || start >= state.viewportEnd) {
      return undefined;
    }
    const visibleStart = Math.max(0, state.viewportStart - start);
    const visibleEnd = Math.min(count, state.viewportEnd - start);
    return visibleEnd > visibleStart ? [visibleStart, visibleEnd] : undefined;
  };
  const mapRangeToIteration = (
    range: LineIterationBounds,
    kind: ChangeContentSide,
  ): LineIterationBounds => {
    if (iterationSpace === "split") {
      return range;
    }
    return kind === "additions"
      ? [range[0] + content.deletions, range[1] + content.deletions]
      : range;
  };
  const pushRange = (range: LineIterationBounds | undefined, kind: ChangeContentSide) => {
    if (range == null) {
      return;
    }
    const [start, end] = mapRangeToIteration(range, kind);
    if (end > start) {
      iterationRanges.push([start, end]);
    }
  };

  if (useUnified) {
    pushRange(getVisibleRange(state.unifiedCount, content.deletions), "deletions");
    pushRange(
      getVisibleRange(state.unifiedCount + content.deletions, content.additions),
      "additions",
    );
  }

  if (useSplit) {
    pushRange(getVisibleRange(state.splitCount, content.deletions), "deletions");
    pushRange(getVisibleRange(state.splitCount, content.additions), "additions");
  }

  if (iterationRanges.length === 0) {
    return iterationRanges;
  }

  iterationRanges.sort((a, b) => a[0] - b[0]);
  const merged: LineIterationBounds[] = [iterationRanges[0]];
  for (const [start, end] of iterationRanges.slice(1)) {
    const last = merged[merged.length - 1];
    if (start <= last[1]) {
      last[1] = Math.max(last[1], end);
    } else {
      merged.push([start, end]);
    }
  }

  return merged;
}

interface GetChangeLineDataProps {
  hunkIndex: number;
  hunk: Hunk;
  collapsedBefore: number;
  collapsedAfter: number;
  diffStyle: DiffStyle;
  index: number;
  unifiedRow: number;
  splitRow: number;
  additionLineIndex: number;
  deletionLineIndex: number;
  additionLineNumber: number;
  deletionLineNumber: number;
  content: ChangeBlock;
  isLastContent: boolean;
  unifiedCount: number;
  splitCount: number;
}

/**
 * Build the callback payload for one change row, mapping the selected row
 * index into split/unified coordinates and addition/deletion line metadata.
 */
function getChangeLineData({
  hunkIndex,
  hunk,
  collapsedAfter,
  collapsedBefore,
  diffStyle,
  index,
  unifiedRow,
  splitRow,
  additionLineIndex,
  deletionLineIndex,
  additionLineNumber,
  deletionLineNumber,
  content,
  isLastContent,
  unifiedCount,
  splitCount,
}: GetChangeLineDataProps): RowEmitProps {
  const unifiedDeletionRow = index < content.deletions ? unifiedRow + index : undefined;
  const unifiedAdditionRow =
    diffStyle === "unified"
      ? index >= content.deletions
        ? unifiedRow + index
        : undefined
      : index < content.additions
        ? unifiedRow + content.deletions + index
        : undefined;

  const resolvedSplitRow =
    diffStyle === "unified"
      ? splitRow + (index < content.deletions ? index : index - content.deletions)
      : splitRow + index;

  const deletionLineIndexValue = index < content.deletions ? deletionLineIndex + index : undefined;
  const deletionLineNumberValue =
    index < content.deletions ? deletionLineNumber + index : undefined;
  const additionLineIndexValue =
    diffStyle === "unified"
      ? index >= content.deletions
        ? additionLineIndex + (index - content.deletions)
        : undefined
      : index < content.additions
        ? additionLineIndex + index
        : undefined;
  const additionLineNumberValue =
    diffStyle === "unified"
      ? index >= content.deletions
        ? additionLineNumber + (index - content.deletions)
        : undefined
      : index < content.additions
        ? additionLineNumber + index
        : undefined;

  const noEOFCRDeletion =
    diffStyle === "unified"
      ? isLastContent && index === content.deletions - 1 && hunk.noEOFCRDeletions
      : isLastContent && index === splitCount - 1 && hunk.noEOFCRDeletions;
  const noEOFCRAddition =
    diffStyle === "unified"
      ? isLastContent && index === unifiedCount - 1 && hunk.noEOFCRAdditions
      : isLastContent && index === splitCount - 1 && hunk.noEOFCRAdditions;

  const deletion: RowLineMetadata | undefined =
    deletionLineIndexValue != null && deletionLineNumberValue != null && unifiedDeletionRow != null
      ? {
          lineNumber: deletionLineNumberValue,
          lineIndex: deletionLineIndexValue,
          noEOFCR: noEOFCRDeletion,
          unifiedRow: unifiedDeletionRow,
          splitRow: resolvedSplitRow,
        }
      : undefined;
  const addition: RowLineMetadata | undefined =
    additionLineIndexValue != null && additionLineNumberValue != null && unifiedAdditionRow != null
      ? {
          unifiedRow: unifiedAdditionRow,
          splitRow: resolvedSplitRow,
          lineIndex: additionLineIndexValue,
          lineNumber: additionLineNumberValue,
          noEOFCR: noEOFCRAddition,
        }
      : undefined;

  if (deletion == null && addition != null) {
    return {
      type: "change",
      hunkIndex,
      hunk,
      collapsedBefore,
      collapsedAfter,
      deletion: undefined,
      addition,
    };
  }
  if (deletion != null && addition == null) {
    return {
      type: "change",
      hunkIndex,
      hunk,
      collapsedBefore,
      collapsedAfter,
      deletion,
      addition: undefined,
    };
  }

  if (deletion == null || addition == null) {
    throw new Error("iterateOverDiff: missing change line data");
  }

  return {
    type: "change",
    hunkIndex,
    hunk,
    collapsedBefore,
    collapsedAfter,
    deletion,
    addition,
  };
}

// ---------------------------------------------------------------------------
// Expanded / collapsed region bookkeeping (ported from virtualDiffLayout.ts)
// ---------------------------------------------------------------------------

interface ExpandedRegionResult {
  fromStart: number;
  fromEnd: number;
  rangeSize: number;
  collapsedLines: number;
  renderAll: boolean;
}

interface GetExpandedRegionProps {
  isPartial: boolean;
  rangeSize: number;
  expandedHunks: Map<number, HunkExpansionRegion> | true | undefined;
  hunkIndex: number;
  collapsedContextThreshold: number;
}

/** Converts a collapsed unchanged range into the slices that should render
 * near the start and end of that range for the active expansion state. */
function getExpandedRegion({
  isPartial,
  rangeSize,
  expandedHunks,
  hunkIndex,
  collapsedContextThreshold,
}: GetExpandedRegionProps): ExpandedRegionResult {
  const normalizedRangeSize = Math.max(rangeSize, 0);
  if (normalizedRangeSize === 0 || isPartial) {
    return {
      fromStart: 0,
      fromEnd: 0,
      rangeSize: normalizedRangeSize,
      collapsedLines: normalizedRangeSize,
      renderAll: false,
    };
  }

  if (expandedHunks === true || normalizedRangeSize <= collapsedContextThreshold) {
    return {
      fromStart: normalizedRangeSize,
      fromEnd: 0,
      rangeSize: normalizedRangeSize,
      collapsedLines: 0,
      renderAll: true,
    };
  }

  const region = expandedHunks?.get(hunkIndex);
  const fromStart = Math.min(Math.max(region?.fromStart ?? 0, 0), normalizedRangeSize);
  const fromEnd = Math.min(Math.max(region?.fromEnd ?? 0, 0), normalizedRangeSize);
  const expandedCount = fromStart + fromEnd;
  const renderAll = expandedCount >= normalizedRangeSize;
  return {
    fromStart: renderAll ? normalizedRangeSize : fromStart,
    fromEnd: renderAll ? 0 : fromEnd,
    rangeSize: normalizedRangeSize,
    collapsedLines: Math.max(normalizedRangeSize - expandedCount, 0),
    renderAll,
  };
}

/** Measures the unchanged tail after the final hunk. Both sides must have the
 * same remaining length because trailing context represents paired lines. */
function getTrailingContextRangeSize(fileDiff: DiffFile): number {
  const lastHunk = fileDiff.hunks[fileDiff.hunks.length - 1];
  if (
    lastHunk == null ||
    fileDiff.isPartial ||
    fileDiff.additionLines.length === 0 ||
    fileDiff.deletionLines.length === 0
  ) {
    return 0;
  }

  const additionRemaining =
    fileDiff.additionLines.length -
    getHunkSideEndBoundary(lastHunk.additionStart, lastHunk.additionCount);
  const deletionRemaining =
    fileDiff.deletionLines.length -
    getHunkSideEndBoundary(lastHunk.deletionStart, lastHunk.deletionCount);

  if (additionRemaining <= 0 && deletionRemaining <= 0) {
    return 0;
  }

  if (additionRemaining !== deletionRemaining) {
    throw new Error(
      `getTrailingContextRangeSize: trailing context mismatch (additions=${additionRemaining}, deletions=${deletionRemaining}) for ${fileDiff.name}`,
    );
  }
  return Math.min(additionRemaining, deletionRemaining);
}

interface GetTrailingExpandedRegionProps {
  fileDiff: DiffFile;
  hunkIndex: number;
  expandedHunks: Map<number, HunkExpansionRegion> | true | undefined;
  collapsedContextThreshold: number;
}

function getTrailingExpandedRegion({
  fileDiff,
  hunkIndex,
  expandedHunks,
  collapsedContextThreshold,
}: GetTrailingExpandedRegionProps): ExpandedRegionResult | undefined {
  if (hunkIndex !== fileDiff.hunks.length - 1) {
    return undefined;
  }

  const trailingRangeSize = getTrailingContextRangeSize(fileDiff);
  if (trailingRangeSize <= 0) {
    return undefined;
  }

  if (expandedHunks === true || trailingRangeSize <= collapsedContextThreshold) {
    return {
      fromStart: trailingRangeSize,
      fromEnd: 0,
      rangeSize: trailingRangeSize,
      collapsedLines: 0,
      renderAll: true,
    };
  }

  // The final trailing separator only exposes upward partial expansion; treat
  // it as a bottom-only pseudo-hunk and ignore unsupported downward expansion.
  const region = expandedHunks?.get(fileDiff.hunks.length);
  const fromStart = Math.min(Math.max(region?.fromStart ?? 0, 0), trailingRangeSize);
  return {
    fromStart,
    fromEnd: 0,
    rangeSize: trailingRangeSize,
    collapsedLines: trailingRangeSize - fromStart,
    renderAll: fromStart >= trailingRangeSize,
  };
}
