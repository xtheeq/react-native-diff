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

/**
 * Stable identity for a rendered row.
 *
 * Derived from what the row *shows* — the file lines in its cells, or the hunk
 * and side of a collapsed seam — rather than its position. A virtualized list
 * needs this to tell a row that moved (expansion inserted rows above it) from a
 * row that was replaced: position keys cannot, because index `i` is a different
 * row after any change, which defeats both scroll anchoring and the reuse of a
 * row's measured size.
 *
 * Unique within a rendered row array: each side's line index appears in exactly
 * one row per style, and a hunk contributes at most one seam per direction.
 */
export function diffRowKey(row: DiffRow): string {
  if (row.kind === "separator") {
    return row.collapsedUp > 0 ? `s${row.hunkIndex}:up` : `s${row.hunkIndex}:down`;
  }
  if (row.kind === "line") {
    const { deletion, addition } = row;
    if (deletion != null && addition != null) {
      return `d${deletion.lineIndex}+a${addition.lineIndex}`;
    }
    if (deletion != null) {
      return `d${deletion.lineIndex}`;
    }
    if (addition != null) {
      return `a${addition.lineIndex}`;
    }
    // Only reachable for a cell-less line row; keep it stable by hunk.
    return `l${row.hunkIndex}`;
  }
  return "expansion";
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
  iterateOverDiff(file, diffStyle, expanded, collapsedContextThreshold, (props) => {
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
// Iteration (ported from iterateOverDiff.ts)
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

/**
 * Walks a diff once in render order, emitting one callback per line row.
 *
 * The walk always covers the whole diff: collapsed gaps are reported through
 * `collapsedBefore` / `collapsedAfter` on the rows they attach to, and
 * `computeDiffRows` turns those into separator rows. Windowing belongs to the
 * render list (`startRow` / `rowCount` slice the emitted array), so the walker
 * keeps no cursor state — this is the reference's `iterateOverDiff` with its
 * windowed-highlighting branches removed.
 */
function iterateOverDiff(
  diff: DiffFile,
  diffStyle: DiffStyle,
  expandedHunks: Map<number, HunkExpansionRegion> | true | undefined,
  collapsedContextThreshold: number,
  callback: RowEmitCallback,
): void {
  for (let hunkIndex = 0; hunkIndex < diff.hunks.length; hunkIndex++) {
    const hunk = diff.hunks[hunkIndex];
    if (hunk == null) {
      throw new Error("iterateOverDiff: invalid hunk index");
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

    // A file's trailing collapsed gap rides on the final row of the last hunk.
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

    // A hunk's leading gap becomes one separator, attached to the first row the
    // hunk emits (whatever kind it is), so `consumePendingCollapsed` is
    // consumed on first use.
    let collapsedConsumed = leadingRegion.collapsedLines === 0;
    const consumePendingCollapsed = () => {
      if (collapsedConsumed) {
        return 0;
      }
      collapsedConsumed = true;
      return leadingRegion.collapsedLines;
    };

    // Leading expanded region: context slices at the edges of a collapsed gap.
    {
      let unifiedRow = hunk.unifiedLineStart - leadingRegion.rangeSize;
      let splitRow = hunk.splitLineStart - leadingRegion.rangeSize;

      let deletionLineIndex = deletionStartIndex - leadingRegion.rangeSize;
      let additionLineIndex = additionStartIndex - leadingRegion.rangeSize;
      let deletionLineNumber = deletionBoundary + 1 - leadingRegion.rangeSize;
      let additionLineNumber = additionBoundary + 1 - leadingRegion.rangeSize;

      // The top slice renders above the (still collapsed) gap.
      for (let index = 0; index < leadingRegion.fromStart; index++) {
        callback({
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
      }

      // The bottom slice renders below the gap, so it carries the separator.
      unifiedRow = hunk.unifiedLineStart - leadingRegion.fromEnd;
      splitRow = hunk.splitLineStart - leadingRegion.fromEnd;

      deletionLineIndex = deletionStartIndex - leadingRegion.fromEnd;
      additionLineIndex = additionStartIndex - leadingRegion.fromEnd;
      deletionLineNumber = deletionBoundary + 1 - leadingRegion.fromEnd;
      additionLineNumber = additionBoundary + 1 - leadingRegion.fromEnd;
      for (let index = 0; index < leadingRegion.fromEnd; index++) {
        callback({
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
      }
    }

    let unifiedRow = hunk.unifiedLineStart;
    let splitRow = hunk.splitLineStart;

    let deletionLineIndex = deletionStartIndex;
    let additionLineIndex = additionStartIndex;
    let deletionLineNumber = deletionBoundary + 1;
    let additionLineNumber = additionBoundary + 1;
    const lastContent = hunk.hunkContent[hunk.hunkContent.length - 1];

    for (const content of hunk.hunkContent) {
      const isLastContent = content === lastContent;

      // Hunk context content.
      if (content.type === "context") {
        for (let index = 0; index < content.lines; index++) {
          const isLastLine = isLastContent && index === content.lines - 1;
          const unifiedRowIndex = unifiedRow + index;
          const splitRowIndex = splitRow + index;
          callback({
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
        const rowCount = diffStyle === "unified" ? unifiedCount : splitCount;

        for (let index = 0; index < rowCount; index++) {
          const unifiedRowIndex = unifiedRow + index;
          const splitRowIndex =
            diffStyle === "unified"
              ? splitRow + (index < content.deletions ? index : index - content.deletions)
              : splitRow + index;
          callback(
            getChangeLineData({
              hunkIndex,
              hunk,
              collapsedBefore: consumePendingCollapsed(),
              collapsedAfter: getTrailingCollapsedAfter(unifiedRowIndex, splitRowIndex),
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
          );
        }

        consumePendingCollapsed();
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
      for (let index = 0; index < len; index++) {
        const isLastLine = index === len - 1;
        callback({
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
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Change-row data
// ---------------------------------------------------------------------------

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
