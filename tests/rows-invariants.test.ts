import { describe, expect, test } from "vite-plus/test";

import { parseDiffFromFile } from "../src/from-content";
import { parsePatchFiles } from "../src/parse-patch";
import { getHunkSideEndBoundary } from "../src/parse-patch";
import { computeDiffRows, type DiffRow, type LineCell } from "../src/rows";
import type { DiffFile, FileContents } from "../src/model";
import { expectValidDiff } from "./helpers/invariant";

function contents(name: string, lines: string[]): FileContents {
  return { name, contents: lines.join("") };
}

/** Total hidden unchanged lines modeled by a diff (gaps + trailing collapse). */
function totalHidden(file: DiffFile): number {
  let total = file.hunks.reduce((sum, h) => sum + h.collapsedBefore, 0);
  if (!file.isPartial && file.hunks.length > 0) {
    const last = file.hunks[file.hunks.length - 1];
    const end = getHunkSideEndBoundary(last.additionStart, last.additionCount);
    total += Math.max(file.additionLines.length - end, 0);
  }
  return total;
}

function lineRows(rows: DiffRow[]): Extract<DiffRow, { kind: "line" }>[] {
  return rows.filter((r) => r.kind === "line");
}

function primaryCell(row: { deletion?: LineCell; addition?: LineCell }): LineCell {
  const cell = row.deletion ?? row.addition;
  if (cell == null) {
    throw new Error("expected a cell");
  }
  return cell;
}

/** Builds a full-context diff with a few scattered changes. */
function spacedDiff(): DiffFile {
  const oldLines: string[] = [];
  const newLines: string[] = [];
  for (let i = 1; i <= 400; i++) {
    oldLines.push(`line ${i} = alpha\n`);
    newLines.push(i % 50 === 0 ? `line ${i} = beta\n` : `line ${i} = alpha\n`);
  }
  return parseDiffFromFile(contents("spaced.ts", oldLines), contents("spaced.ts", newLines), {
    context: 3,
  });
}

describe("rows ↔ model geometry parity", () => {
  test("expand-all line-row count equals the parsed split/unified totals", () => {
    const diff = spacedDiff();
    expectValidDiff(diff);

    const unified = computeDiffRows(diff, { diffStyle: "unified" });
    expect(lineRows(unified)).toHaveLength(diff.unifiedLineCount);
    expect(unified.filter((r) => r.kind === "separator")).toHaveLength(0);

    const split = computeDiffRows(diff, { diffStyle: "split" });
    expect(lineRows(split)).toHaveLength(diff.splitLineCount);
  });

  test("patch diffs also match their per-hunk row sums", () => {
    const patches = parsePatchFiles(
      [
        "diff --git a/x.ts b/x.ts\n",
        "index 111..222 100644\n",
        "--- a/x.ts\n",
        "+++ b/x.ts\n",
        "@@ -1,3 +1,3 @@ a\n",
        " one\n",
        "-two\n",
        "+TWO\n",
        " three\n",
        "@@ -10,3 +10,3 @@ b\n",
        " keep\n",
        "-gone\n",
        "+added\n",
        " tail\n",
      ].join(""),
    );
    const diff = patches[0].files[0];
    expectValidDiff(diff);
    const sumUnified = diff.hunks.reduce((s, h) => s + h.unifiedLineCount, 0);
    const sumSplit = diff.hunks.reduce((s, h) => s + h.splitLineCount, 0);

    // Partial diffs collapse gaps even in expand mode, so line rows match the
    // per-hunk totals (hidden gaps render as separators instead).
    const unified = computeDiffRows(diff, { diffStyle: "unified" });
    expect(lineRows(unified)).toHaveLength(sumUnified);

    const split = computeDiffRows(diff, { diffStyle: "split" });
    expect(lineRows(split)).toHaveLength(sumSplit);

    // The one hidden gap (6 lines after hunk 1) renders as a separator.
    const s = unified.filter((r) => r.kind === "separator")[0];
    expect(s.collapsedUp).toBe(6);
  });

  test("active-style row indices are dense and 0-based", () => {
    for (const diff of [spacedDiff(), spacedDiff()]) {
      for (const diffStyle of ["unified", "split"] as const) {
        const rows = computeDiffRows(diff, { diffStyle });
        let expected = 0;
        for (const row of lineRows(rows)) {
          const cell = primaryCell(row);
          const idx = diffStyle === "unified" ? cell.unifiedRow : cell.splitRow;
          expect(idx).toBe(expected);
          expected++;
        }
      }
    }
  });

  test("collapse mode: one separator per gap, counts sum to the hidden total", () => {
    const diff = parseDiffFromFile(
      contents("c.ts", ["a\n", "b\n", "c\n", "d\n", "e\n", "f\n", "g\n", "h\n", "i\n", "j\n"]),
      contents("c.ts", ["a\n", "X\n", "c\n", "d\n", "e\n", "Y\n", "g\n", "h\n", "i\n", "j\n"]),
      { context: 0 },
    );
    const rows = computeDiffRows(diff, {
      diffStyle: "unified",
      expandUnchanged: false,
      collapsedContextThreshold: 0,
    });
    const separators = rows.filter((r) => r.kind === "separator");
    // Three gaps: hunk1 leading (1), hunk2 leading (3), trailing (4).
    expect(separators).toHaveLength(3);
    const sum = separators.reduce((acc, s) => acc + s.collapsedUp + s.collapsedDown, 0);
    expect(sum).toBe(totalHidden(diff));
  });

  test("partial expansion adds context rows and shrinks the seam, keeping one", () => {
    const diff = spacedDiff();
    const collapse = computeDiffRows(diff, {
      diffStyle: "unified",
      expandUnchanged: false,
      collapsedContextThreshold: 0,
    });
    // Expand 10 lines (5 top + 5 bottom) of hunk 0's ~46-line leading gap.
    const expanded = computeDiffRows(diff, {
      diffStyle: "unified",
      expandUnchanged: false,
      collapsedContextThreshold: 0,
      expandedRegions: new Map([[0, { fromStart: 5, fromEnd: 5 }]]),
    });
    const collapseLines = collapse.filter((r) => r.kind === "line").length;
    const expandedLines = expanded.filter((r) => r.kind === "line").length;
    expect(expandedLines - collapseLines).toBe(10);

    // The gap is not fully resolved, so exactly one seam remains with the
    // hidden count reduced by 10.
    const firstCollapse = collapse.find((r) => r.kind === "separator");
    const firstExpanded = expanded.find((r) => r.kind === "separator");
    expect(firstExpanded?.collapsedUp).toBe(
      firstCollapse?.collapsedUp ? firstCollapse.collapsedUp - 10 : undefined,
    );
    expect(expanded.filter((r) => r.kind === "separator").length).toBe(
      collapse.filter((r) => r.kind === "separator").length,
    );
  });
});
