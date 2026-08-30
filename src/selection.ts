/**
 * Line selection model (GUIDE §13).
 *
 * A selection anchors to one side of the diff (`deletions` or `additions`)
 * using **1-based file line numbers**, so consumers can map selections back
 * to real file lines. Pure logic — the RN gesture layer drives it via
 * `useLineSelection`.
 */

import type { DiffLineRow, LineCell } from "./rows";

export type SelectionSide = "deletions" | "additions";

export interface LineSelection {
  side: SelectionSide;
  /** 1-based inclusive start line. */
  start: number;
  /** 1-based inclusive end line. */
  end: number;
}

/** Normalizes a selection so `start <= end` (swap when reversed). */
export function normalizeSelection(selection: LineSelection): LineSelection {
  if (selection.start <= selection.end) {
    return selection;
  }
  return { side: selection.side, start: selection.end, end: selection.start };
}

/**
 * Extends an existing selection to `lineNumber`. When no selection exists (or
 * the side differs) a new single-line selection is started.
 */
export function extendSelection(
  base: LineSelection | null,
  side: SelectionSide,
  lineNumber: number,
): LineSelection {
  if (base == null || base.side !== side) {
    return { side, start: lineNumber, end: lineNumber };
  }
  return { side, start: base.start, end: lineNumber };
}

/** True when `lineNumber` on `side` falls inside the selection range. */
export function containsLine(
  selection: LineSelection | null,
  side: SelectionSide,
  lineNumber: number,
): boolean {
  if (selection == null || selection.side !== side) {
    return false;
  }
  const { start, end } = normalizeSelection(selection);
  return lineNumber >= start && lineNumber <= end;
}

/** True when a cell's side+line fall inside the selection. */
export function isCellSelected(cell: LineCell, selection: LineSelection | null): boolean {
  if (cell.lineNumber <= 0) {
    return false; // buffer columns never select
  }
  return containsLine(selection, cell.side, cell.lineNumber);
}

/** True when either of a row's cells is selected. */
export function isRowSelected(row: DiffLineRow, selection: LineSelection | null): boolean {
  if (selection == null) {
    return false;
  }
  if (row.deletion != null && isCellSelected(row.deletion, selection)) {
    return true;
  }
  if (row.addition != null && isCellSelected(row.addition, selection)) {
    return true;
  }
  return false;
}

/** The side-agnostic selected side of a cell, or null. */
export function selectedSideOfCell(
  cell: LineCell,
  selection: LineSelection | null,
): SelectionSide | null {
  return isCellSelected(cell, selection) ? cell.side : null;
}
