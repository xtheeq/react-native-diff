import { describe, expect, test } from "vite-plus/test";

import type { DiffLineRow, LineCell } from "../src/rows";
import {
  containsLine,
  extendSelection,
  isCellSelected,
  isRowSelected,
  normalizeSelection,
  selectedSideOfCell,
  type LineSelection,
} from "../src/selection";

function cell(overrides: Partial<LineCell>): LineCell {
  return {
    side: "deletions",
    lineNumber: 1,
    lineIndex: 0,
    lineType: "context",
    unifiedRow: 0,
    splitRow: 0,
    noEOFCR: false,
    ...overrides,
  };
}

function row(overrides?: Partial<DiffLineRow>): DiffLineRow {
  return {
    kind: "line",
    hunkIndex: 0,
    lineType: "context",
    deletion: cell({ side: "deletions", lineNumber: 3 }),
    addition: cell({ side: "additions", lineNumber: 3 }),
    collapsedBefore: 0,
    collapsedAfter: 0,
    ...overrides,
  };
}

describe("selection model", () => {
  test("normalizeSelection keeps ordered ranges and reverses unordered ones", () => {
    expect(normalizeSelection({ side: "additions", start: 2, end: 5 })).toEqual({
      side: "additions",
      start: 2,
      end: 5,
    });
    expect(normalizeSelection({ side: "deletions", start: 8, end: 3 })).toEqual({
      side: "deletions",
      start: 3,
      end: 8,
    });
  });

  test("extendSelection starts fresh or extends the same side", () => {
    expect(extendSelection(null, "deletions", 4)).toEqual({
      side: "deletions",
      start: 4,
      end: 4,
    });
    const base: LineSelection = { side: "deletions", start: 2, end: 2 };
    expect(extendSelection(base, "deletions", 9)).toEqual({
      side: "deletions",
      start: 2,
      end: 9,
    });
    // Different side starts a new selection.
    expect(extendSelection(base, "additions", 5)).toEqual({
      side: "additions",
      start: 5,
      end: 5,
    });
  });

  test("containsLine is side-specific with inclusive bounds", () => {
    const selection: LineSelection = { side: "additions", start: 2, end: 4 };
    expect(containsLine(selection, "additions", 2)).toBe(true);
    expect(containsLine(selection, "additions", 4)).toBe(true);
    expect(containsLine(selection, "additions", 5)).toBe(false);
    expect(containsLine(selection, "deletions", 3)).toBe(false);
    expect(containsLine(null, "additions", 3)).toBe(false);
  });

  test("isCellSelected ignores buffer columns and mismatched sides", () => {
    const selection: LineSelection = { side: "additions", start: 1, end: 1 };
    expect(isCellSelected(cell({ side: "additions", lineNumber: 1 }), selection)).toBe(true);
    expect(isCellSelected(cell({ side: "deletions", lineNumber: 1 }), selection)).toBe(false);
    expect(isCellSelected(cell({ side: "additions", lineNumber: 0 }), selection)).toBe(false);
    expect(selectedSideOfCell(cell({ side: "additions", lineNumber: 1 }), selection)).toBe(
      "additions",
    );
  });

  test("isRowSelected matches either cell", () => {
    const deletions = { side: "deletions", start: 3, end: 3 } as LineSelection;
    const additions = { side: "additions", start: 3, end: 3 } as LineSelection;
    expect(isRowSelected(row(), deletions)).toBe(true);
    expect(isRowSelected(row(), additions)).toBe(true);
    const onlyAddition = row({ deletion: undefined });
    expect(isRowSelected(onlyAddition, deletions)).toBe(false);
    expect(isRowSelected(onlyAddition, additions)).toBe(true);
    expect(isRowSelected(row(), { side: "additions", start: 99, end: 99 })).toBe(false);
  });
});
