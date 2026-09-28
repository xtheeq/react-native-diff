import { describe, expect, test } from "vite-plus/test";

import { parseDiffFromFile } from "../src/from-content";
import { computeDiffRows, type DiffLineRow } from "../src/rows";
import { lightDiffTheme } from "../src/themes";
import {
  cellSign,
  expandTabs,
  gutterNumbers,
  hasNoEofMarker,
  lineAccessibilityLabel,
  rowBackgroundColor,
  rowForegroundColor,
  segmentsText,
  unifiedSign,
  wordMarkColor,
} from "../src/render/logic";
import { collectSideIndexes, computeDecorationMaps } from "../src/render/rendering";
import { expectValidDiff } from "./helpers/invariant";

function contextRow(): DiffLineRow {
  return {
    kind: "line",
    hunkIndex: 0,
    lineType: "context",
    deletion: {
      side: "deletions",
      lineNumber: 1,
      lineIndex: 0,
      lineType: "context",
      unifiedRow: 0,
      splitRow: 0,
      noEOFCR: false,
    },
    addition: {
      side: "additions",
      lineNumber: 1,
      lineIndex: 0,
      lineType: "context",
      unifiedRow: 0,
      splitRow: 0,
      noEOFCR: false,
    },
    collapsedBefore: 0,
    collapsedAfter: 0,
  };
}

describe("render logic (pure)", () => {
  test("row backgrounds map rendered types to theme tokens", () => {
    expect(rowBackgroundColor("change-deletion", lightDiffTheme)).toBe(
      lightDiffTheme.colors.deletionBg,
    );
    expect(rowBackgroundColor("change-addition", lightDiffTheme)).toBe(
      lightDiffTheme.colors.additionBg,
    );
    expect(rowBackgroundColor("context", lightDiffTheme)).toBe(lightDiffTheme.colors.contextBg);
  });

  test("foreground tints only changed rows (syntax colors are never overridden)", () => {
    expect(rowForegroundColor("context", lightDiffTheme)).toBeUndefined();
    expect(rowForegroundColor("change-addition", lightDiffTheme)).toBe(
      lightDiffTheme.colors.additionFg,
    );
  });

  test("signs", () => {
    expect(unifiedSign("change-addition")).toBe("+");
    expect(unifiedSign("change-deletion")).toBe("-");
    expect(unifiedSign("context")).toBe(" ");
  });

  test("gutter numbers come from the per-side cells", () => {
    const row = contextRow();
    expect(gutterNumbers(row)).toEqual({ old: 1, new: 1 });
    expect(
      gutterNumbers({
        ...row,
        addition: undefined,
        lineType: "change-deletion" as const,
      }),
    ).toEqual({ old: 1, new: undefined });
  });

  test("no-EOF and word-mark helpers", () => {
    expect(hasNoEofMarker(contextRow())).toBe(false);
    const noEof = contextRow();
    noEof.deletion = { ...noEof.deletion!, noEOFCR: true };
    expect(hasNoEofMarker(noEof)).toBe(true);
    expect(wordMarkColor("added", lightDiffTheme)).toBe(lightDiffTheme.colors.addedWordBg);
    expect(wordMarkColor("removed", lightDiffTheme)).toBe(lightDiffTheme.colors.removedWordBg);
  });

  test("segmentsText trims the trailing newline for display", () => {
    expect(segmentsText([{ text: "const x", fontStyle: 0, diffMark: null }])).toBe("const x");
    expect(
      segmentsText([
        { text: "const x", fontStyle: 0, diffMark: null },
        { text: " = 1\n", fontStyle: 0, diffMark: null },
      ]),
    ).toBe("const x = 1");
  });

  test("accessibility labels describe line number, type, and text", () => {
    expect(lineAccessibilityLabel(contextRow(), "const x")).toBe("line 1: context const x");
  });

  test("cellSign reflects the cell line type", () => {
    expect(cellSign({ ...contextRow().deletion!, lineType: "change-deletion" })).toBe("-");
    expect(cellSign({ ...contextRow().addition!, lineType: "change-addition" })).toBe("+");
    expect(cellSign(contextRow().deletion!)).toBe(" ");
  });
});

describe("per-side rendering computation (pure)", () => {
  const file = parseDiffFromFile(
    { name: "c.ts", contents: ["a\n", "b\n", "c\n", "d\n", "e\n", "f\n", "g\n"].join("") },
    { name: "c.ts", contents: ["a\n", "B\n", "c\n", "d\n", "e\n", "F\n", "g\n"].join("") },
    { context: 0 },
  );
  expectValidDiff(file);

  test("collectSideIndexes includes every rendered line of a full-context diff", () => {
    const rows = computeDiffRows(file, { diffStyle: "unified" });
    const { deletions, additions } = collectSideIndexes(rows);
    expect(deletions).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(additions).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });

  test("computeDecorationMaps marks the changed line pair per side", () => {
    const rows = computeDiffRows(file, { diffStyle: "split" });
    const { deletions, additions } = computeDecorationMaps(file, rows);

    // Lines 2 and 6 (0-based 1, 5) are changed.
    expect(deletions.get(1)?.length).toBeGreaterThan(0);
    expect(additions.get(1)?.length).toBeGreaterThan(0);
    expect(deletions.get(5)?.length).toBeGreaterThan(0);
    expect(additions.get(5)?.length).toBeGreaterThan(0);
    // Unchanged lines have no decorations.
    expect(deletions.get(0)).toBeUndefined();
    expect(additions.get(2)).toBeUndefined();
  });
});

describe("expandTabs", () => {
  test("expands tabs to the theme's tab stop width", () => {
    expect(expandTabs("a\tb", 4)).toBe("a    b");
    expect(expandTabs("a\tb", 2)).toBe("a  b");
  });

  test("leaves tab-free text and non-positive widths untouched", () => {
    const text = "no tabs here";
    expect(expandTabs(text, 4)).toBe(text);
    expect(expandTabs("a\tb", 0)).toBe("a\tb");
  });
});
