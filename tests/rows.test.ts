import { describe, expect, test } from "vite-plus/test";

import { parseDiffFromFile } from "../src/from-content";
import { parsePatchFiles } from "../src/parse-patch";
import { computeDiffRows, type DiffRow, type DiffSeparatorRow } from "../src/rows";
import type { DiffFile, FileContents } from "../src/model";
import { expectValidDiff } from "./helpers/invariant";

function contents(name: string, lines: string[]): FileContents {
  return { name, contents: lines.join("") };
}

/** Renders the text of each line row (deletion column preferred). */
function rowTexts(file: DiffFile, rows: DiffRow[]): (string | null)[] {
  return rows.map((row) => {
    if (row.kind !== "line") {
      return null;
    }
    const cell = row.deletion ?? row.addition;
    if (cell == null) {
      return null;
    }
    const source = cell.side === "deletions" ? file.deletionLines : file.additionLines;
    return source[cell.lineIndex];
  });
}

function separators(rows: DiffRow[]): DiffSeparatorRow[] {
  return rows.filter((row): row is DiffSeparatorRow => row.kind === "separator");
}

/** Old/new files differing at line 2 (b→X) and line 6 (f→Y), context 0. */
function spacedDiff(): DiffFile {
  const oldLines = ["a\n", "b\n", "c\n", "d\n", "e\n", "f\n", "g\n", "h\n", "i\n", "j\n"];
  const newLines = ["a\n", "X\n", "c\n", "d\n", "e\n", "Y\n", "g\n", "h\n", "i\n", "j\n"];
  return parseDiffFromFile(contents("spaced.txt", oldLines), contents("spaced.txt", newLines), {
    context: 0,
  });
}

describe("computeDiffRows: simple change, expand-all", () => {
  const oldFile = contents("f.ts", ["line one\n", "line two\n", "line three\n"]);
  const newFile = contents("f.ts", ["line one\n", "line TWO\n", "line three\n"]);
  const file = parseDiffFromFile(oldFile, newFile);
  expectValidDiff(file);

  test("unified emits context rows then deletion/addition rows", () => {
    const rows = computeDiffRows(file, { diffStyle: "unified" });
    expect(rowTexts(file, rows)).toEqual([
      "line one\n",
      "line two\n",
      "line TWO\n",
      "line three\n",
    ]);
    const types = rows.map((r) => (r.kind === "line" ? r.lineType : null));
    expect(types).toEqual(["context", "change-deletion", "change-addition", "context"]);
    // Cells carry per-side line numbers and dense row indices.
    const deletionRow = rows[1];
    const additionRow = rows[2];
    if (deletionRow.kind !== "line" || additionRow.kind !== "line") {
      throw new Error("expected line rows");
    }
    expect(deletionRow.deletion?.lineNumber).toBe(2);
    expect(deletionRow.addition).toBeUndefined();
    expect(additionRow.addition?.lineNumber).toBe(2);
    expect(additionRow.deletion).toBeUndefined();
    expect(deletionRow.deletion?.unifiedRow).toBe(1);
    expect(deletionRow.deletion?.splitRow).toBe(1);
    expect(additionRow.addition?.unifiedRow).toBe(2);
    expect(additionRow.addition?.splitRow).toBe(1);
    expect(separators(rows)).toHaveLength(0);
  });

  test("split pairs the replaced line onto one row with both cells", () => {
    const rows = computeDiffRows(file, { diffStyle: "split" });
    expect(rowTexts(file, rows)).toEqual(["line one\n", "line two\n", "line three\n"]);
    const changeRow = rows[1];
    if (changeRow.kind !== "line") {
      throw new Error("expected line row");
    }
    expect(changeRow.deletion?.lineType).toBe("change-deletion");
    expect(changeRow.addition?.lineType).toBe("change-addition");
    expect(changeRow.deletion?.splitRow).toBe(1);
    expect(changeRow.addition?.splitRow).toBe(1);
  });
});

describe("computeDiffRows: uneven change blocks (buffer rows)", () => {
  const file = parseDiffFromFile(
    contents("buf.ts", ["a\n", "b\n"]),
    contents("buf.ts", ["a\n", "X\n", "Y\n"]),
  );

  test("unified emits one row per touched line", () => {
    const rows = computeDiffRows(file, { diffStyle: "unified" });
    expect(rows.filter((r) => r.kind === "line").map((r) => r.lineType)).toEqual([
      "context",
      "change-deletion",
      "change-addition",
      "change-addition",
    ]);
  });

  test("split pairs max(additions, deletions) rows; the short side is a buffer", () => {
    const rows = computeDiffRows(file, { diffStyle: "split" });
    const lineRows = rows.filter((r) => r.kind === "line");
    expect(lineRows).toHaveLength(3);

    const firstChange = lineRows[1];
    if (firstChange.kind !== "line") throw new Error("expected line row");
    // deletion + addition pair on row 1.
    expect(firstChange.deletion?.lineNumber).toBe(2);
    expect(firstChange.addition?.lineNumber).toBe(2);

    const bufferRow = lineRows[2];
    if (bufferRow.kind !== "line") throw new Error("expected line row");
    expect(bufferRow.deletion).toBeUndefined(); // empty deletion column
    expect(bufferRow.addition?.lineNumber).toBe(3);
    expect(bufferRow.addition?.splitRow).toBe(2);
  });
});

describe("computeDiffRows: collapse / expand bookkeeping", () => {
  const file = spacedDiff();
  expectValidDiff(file);

  test("expandUnchanged renders the full file as context", () => {
    const rows = computeDiffRows(file, { diffStyle: "unified" });
    expect(separators(rows)).toHaveLength(0);
    expect(rows.filter((r) => r.kind === "line")).toHaveLength(12);
    expect(rowTexts(file, rows)).toEqual([
      "a\n",
      "b\n",
      "X\n",
      "c\n",
      "d\n",
      "e\n",
      "f\n",
      "Y\n",
      "g\n",
      "h\n",
      "i\n",
      "j\n",
    ]);
  });

  test("collapse mode replaces gaps with separators", () => {
    const rows = computeDiffRows(file, {
      diffStyle: "unified",
      expandUnchanged: false,
      collapsedContextThreshold: 0,
    });
    const sep = separators(rows);
    expect(sep.map((s) => [s.collapsedUp, s.collapsedDown, s.expandable])).toEqual([
      [1, 0, true],
      [3, 0, true],
      [0, 4, true],
    ]);
    expect(rowTexts(file, rows).filter((t) => t != null)).toEqual(["b\n", "X\n", "f\n", "Y\n"]);
  });

  test("split collapse mode emits one separator per gap", () => {
    const rows = computeDiffRows(file, {
      diffStyle: "split",
      expandUnchanged: false,
      collapsedContextThreshold: 0,
    });
    const sep = separators(rows);
    expect(sep.map((s) => [s.collapsedUp, s.collapsedDown])).toEqual([
      [1, 0],
      [3, 0],
      [0, 4],
    ]);
    // Split pairs each replacement onto one row (deletion text shown).
    expect(rowTexts(file, rows).filter((t) => t != null)).toEqual(["b\n", "f\n"]);
  });

  test("partial expansion slices render context-expanded lines around a seam", () => {
    const rows = computeDiffRows(file, {
      diffStyle: "unified",
      expandUnchanged: false,
      collapsedContextThreshold: 0,
      expandedRegions: new Map([[1, { fromStart: 1, fromEnd: 1 }]]),
    });
    // Hunk 2's gap (lines c d e) expands to: c | seam(d) | e.
    const texts = rowTexts(file, rows);
    expect(texts).toEqual([
      null, // sep (hunk 1)
      "b\n",
      "X\n",
      // hunk 2 gap slices + seam
      "c\n",
      null, // seam (line d hidden)
      "e\n",
      "f\n",
      "Y\n",
      null, // trailing sep
    ]);
    const sep = separators(rows);
    expect(sep[1]?.collapsedUp).toBe(1);
    expect(sep[1]?.hunkIndex).toBe(1);
  });
});

describe("computeDiffRows: windowing", () => {
  const file = spacedDiff();
  expectValidDiff(file);

  test("startRow/rowCount slice in dense rendered-row space", () => {
    const full = computeDiffRows(file, {
      diffStyle: "unified",
      expandUnchanged: false,
      collapsedContextThreshold: 0,
    });
    const windowed = computeDiffRows(file, {
      diffStyle: "unified",
      expandUnchanged: false,
      collapsedContextThreshold: 0,
      startRow: 2,
      rowCount: 3,
    });
    expect(windowed).toEqual(full.slice(2, 5));

    const atEnd = computeDiffRows(file, {
      diffStyle: "unified",
      expandUnchanged: false,
      collapsedContextThreshold: 0,
      startRow: 5,
      rowCount: 100,
    });
    expect(atEnd).toEqual(full.slice(5));
  });
});

describe("computeDiffRows: partial patches", () => {
  const file = parsePatchFiles(
    [
      "diff --git a/p.ts b/p.ts\n",
      "index 111..222 100644\n",
      "--- a/p.ts\n",
      "+++ b/p.ts\n",
      "@@ -5,3 +5,3 @@\n",
      " keep1\n",
      "-gone\n",
      "+added\n",
      " keep2\n",
    ].join(""),
  )[0].files[0];
  expectValidDiff(file);

  test("partial diffs render separators that are not expandable", () => {
    const rows = computeDiffRows(file, {
      diffStyle: "unified",
      expandUnchanged: false,
      collapsedContextThreshold: 0,
    });
    const sep = separators(rows);
    expect(sep.map((s) => [s.collapsedUp, s.expandable])).toEqual([[4, false]]);
  });

  test("partial diff with expandUnchanged still collapses gaps (no full content)", () => {
    const rows = computeDiffRows(file, { diffStyle: "unified" });
    // The 4-line offset gap before line 5 collapses; patch context renders.
    expect(rowTexts(file, rows)).toEqual([null, "keep1\n", "gone\n", "added\n", "keep2\n"]);
    expect(separators(rows)).toHaveLength(1);
  });
});
