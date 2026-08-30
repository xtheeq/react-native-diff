/**
 * Word/char-level change decorations (GUIDE §8).
 *
 * Ported from the reference's `computeLineDiffDecorations` +
 * `parseDiffDecorations`. For each changed line pair, computes a jsdiff run and
 * produces **plain char ranges** (`{ start, length }`) marking the changed
 * spans on each side. No Shiki involvement here — the renderer intersects
 * these ranges with token offsets (§10.4).
 *
 * `word-alt` joins spans separated by a single neutral character for coarser,
 * prettier marks (see `pushOrJoinSpan`).
 */

import { diffChars, diffWordsWithSpace } from "diff";

import { cleanLastNewline } from "./lines";

export type LineDiffType = "word-alt" | "word" | "char" | "none";

/** A decorative char range within a single line (`start` is 0-based). */
export interface DecorativeRange {
  start: number;
  length: number;
}

/** Per-side marked ranges for one changed (deletion, addition) line pair. */
export interface LineDiffDecoration {
  /** Ranges marking changed spans of the deletion (old) line. */
  deletions: DecorativeRange[];
  /** Ranges marking changed spans of the addition (new) line. */
  additions: DecorativeRange[];
}

export interface ComputeLineDiffDecorationsOptions {
  /** Diff granularity. `'word-alt'` is the reference default. */
  lineDiffType?: LineDiffType;
  /** Skip computation when either line exceeds this length (default 1000). */
  maxLineDiffLength?: number;
}

const DEFAULT_MAX_LINE_DIFF_LENGTH = 1000;

/**
 * Computes decoration ranges for a changed line pair. Returns `null` when the
 * computation is skipped (`lineDiffType: 'none'` or a line exceeds
 * `maxLineDiffLength`).
 */
export function computeLineDiffDecorations(
  deletionLine: string,
  additionLine: string,
  options: ComputeLineDiffDecorationsOptions = {},
): LineDiffDecoration | null {
  const { lineDiffType = "word-alt", maxLineDiffLength = DEFAULT_MAX_LINE_DIFF_LENGTH } = options;
  if (lineDiffType === "none") {
    return null;
  }

  // Trailing newlines are visually trimmed when rendering, so they must not
  // participate in the diff.
  deletionLine = cleanLastNewline(deletionLine);
  additionLine = cleanLastNewline(additionLine);
  if (deletionLine.length > maxLineDiffLength || additionLine.length > maxLineDiffLength) {
    return null;
  }

  const lineDiff =
    lineDiffType === "char"
      ? diffChars(deletionLine, additionLine)
      : diffWordsWithSpace(deletionLine, additionLine);

  const deletionSpans: [0 | 1, string][] = [];
  const additionSpans: [0 | 1, string][] = [];
  const enableJoin = lineDiffType === "word-alt";
  const lastItem = lineDiff[lineDiff.length - 1];
  for (const item of lineDiff) {
    const isLastItem = item === lastItem;
    if (!item.added && !item.removed) {
      pushOrJoinSpan({ item, arr: deletionSpans, enableJoin, isNeutral: true, isLastItem });
      pushOrJoinSpan({ item, arr: additionSpans, enableJoin, isNeutral: true, isLastItem });
    } else if (item.removed) {
      pushOrJoinSpan({ item, arr: deletionSpans, enableJoin, isLastItem });
    } else {
      pushOrJoinSpan({ item, arr: additionSpans, enableJoin, isLastItem });
    }
  }

  return {
    deletions: spansToRanges(deletionSpans),
    additions: spansToRanges(additionSpans),
  };
}

/** Converts `[flag, text]` spans into char ranges where the flag is 1. */
function spansToRanges(spans: [0 | 1, string][]): DecorativeRange[] {
  const ranges: DecorativeRange[] = [];
  let spanIndex = 0;
  for (const span of spans) {
    if (span[0] === 1) {
      ranges.push({ start: spanIndex, length: span[1].length });
    }
    spanIndex += span[1].length;
  }
  return ranges;
}

interface PushOrJoinSpanProps {
  item: { value: string };
  arr: [0 | 1, string][];
  enableJoin: boolean;
  isNeutral?: boolean;
  isLastItem?: boolean;
}

/**
 * For diff decoration spans, a single whitespace gap between diffs is joined
 * into a longer diff span. A span is a tuple — 1 means the content is marked,
 * 0 means it is not; the tuple data still tracks span positions.
 */
export function pushOrJoinSpan({
  item,
  arr,
  enableJoin,
  isNeutral = false,
  isLastItem = false,
}: PushOrJoinSpanProps): void {
  const lastItem = arr[arr.length - 1];
  if (lastItem == null || isLastItem || !enableJoin) {
    arr.push([isNeutral ? 0 : 1, item.value]);
    return;
  }
  const isLastItemNeutral = lastItem[0] === 0;
  if (
    isNeutral === isLastItemNeutral ||
    // A single neutral character joins a previous non-neutral item to avoid
    // single-space gaps.
    (isNeutral && item.value.length === 1 && !isLastItemNeutral)
  ) {
    lastItem[1] += item.value;
    return;
  }
  arr.push([isNeutral ? 0 : 1, item.value]);
}
