import { describe, expect, test } from "vite-plus/test";

import { parseDiffFromFile } from "../src/from-content";
import { parsePatchFiles } from "../src/parse-patch";
import {
  computeDiffRows,
  diffRowKey,
  type DiffLineRow,
  type DiffRow,
  type HunkExpansionRegion,
} from "../src/rows";
import type { DiffFile, FileContents } from "../src/model";
import { expectValidDiff } from "./helpers/invariant";

const contents = (name: string, lines: string[]): FileContents => ({
  name,
  contents: lines.join(""),
});

function patchFile(patch: string, index = 0): DiffFile {
  return parsePatchFiles(patch)[index]?.files[0] as DiffFile;
}

/**
 * Fixture × option matrix for the row walker. The walker has no cursor state
 * (windowing lives in `startRow` / `rowCount`), so every produced row array must
 * satisfy the same structural invariants — this is the regression net for
 * collapse/expand bookkeeping across styles, thresholds and expansion states.
 */
const FILES: Record<string, DiffFile> = {
  simple: parseDiffFromFile(
    contents("a.ts", ["one\n", "two\n", "three\n"]),
    contents("a.ts", ["one\n", "TWO\n", "three\n"]),
  ),
  spaced: parseDiffFromFile(
    contents("s.txt", ["a\n", "b\n", "c\n", "d\n", "e\n", "f\n", "g\n", "h\n", "i\n", "j\n"]),
    contents("s.txt", ["a\n", "X\n", "c\n", "d\n", "e\n", "Y\n", "g\n", "h\n", "i\n", "j\n"]),
    { context: 0 },
  ),
  uneven: parseDiffFromFile(
    contents("b.ts", ["a\n", "b\n"]),
    contents("b.ts", ["a\n", "X\n", "Y\n"]),
  ),
  appended: parseDiffFromFile(
    contents("c.ts", ["a\n", "b\n"]),
    contents("c.ts", ["a\n", "b\n", "c\n", "d\n"]),
  ),
  blankSlide: parseDiffFromFile(
    contents("d.ts", ["a\n", "\n", "\n", "b\n"]),
    contents("d.ts", ["a\n", "\n", "\n", "\n", "b\n"]),
  ),
  noEof: parseDiffFromFile(contents("e.ts", ["a\n", "b"]), contents("e.ts", ["a\n", "B"])),
  crlf: parseDiffFromFile(
    contents("f.ts", ["a\r\n", "b\r\n"]),
    contents("f.ts", ["a\r\n", "B\r\n"]),
  ),
  renamed: patchFile(
    [
      "diff --git a/old.js b/new.ts\n",
      "similarity index 60%\n",
      "rename from old.js\n",
      "rename to new.ts\n",
      "index 111..222 100644\n",
      "--- a/old.js\n",
      "+++ b/new.ts\n",
      "@@ -1,3 +1,3 @@\n",
      " keep\n",
      "-var x = 1;\n",
      "+const x = 1;\n",
      " end\n",
    ].join(""),
  ),
  partial: patchFile(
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
  ),
  multiHunk: patchFile(
    [
      "diff --git a/m.ts b/m.ts\n",
      "index 111..222 100644\n",
      "--- a/m.ts\n",
      "+++ b/m.ts\n",
      "@@ -1,4 +1,4 @@\n",
      " a\n",
      "-b\n",
      "+B\n",
      " c\n",
      " d\n",
      "@@ -20,4 +20,5 @@ ctx\n",
      " t\n",
      "-u\n",
      "+U\n",
      "+V\n",
      " w\n",
      " x\n",
    ].join(""),
  ),
  newFile: patchFile(
    [
      "diff --git a/n.ts b/n.ts\n",
      "new file mode 100644\n",
      "index 000..222\n",
      "--- /dev/null\n",
      "+++ b/n.ts\n",
      "@@ -0,0 +1,3 @@\n",
      "+one\n",
      "+two\n",
      "+three\n",
    ].join(""),
  ),
  deleted: parseDiffFromFile(contents("g.ts", ["a\n", "b\n"]), null),
};

const EXPANSIONS: Record<string, Map<number, HunkExpansionRegion> | true | undefined> = {
  none: undefined,
  up: new Map([[0, { fromStart: 2, fromEnd: 0 }]]),
  down: new Map([[0, { fromStart: 0, fromEnd: 1 }]]),
  both: new Map([
    [0, { fromStart: 1, fromEnd: 1 }],
    [1, { fromStart: 2, fromEnd: 3 }],
  ]),
  all: new Map([
    [0, { fromStart: 2, fromEnd: 2 }],
    [1, { fromStart: 1, fromEnd: 1 }],
    [2, { fromStart: 0, fromEnd: 4 }],
  ]),
};

const lineRows = (rows: DiffRow[]): DiffLineRow[] =>
  rows.filter((r): r is DiffLineRow => r.kind === "line");

describe("row walker invariants across the fixture matrix", () => {
  for (const [name, file] of Object.entries(FILES)) {
    test(`${name} keeps row structure consistent`, () => {
      expectValidDiff(file);

      for (const diffStyle of ["unified", "split"] as const) {
        for (const expandUnchanged of [true, false]) {
          for (const collapsedContextThreshold of [0, 1, 3]) {
            for (const [regionsName, expandedRegions] of Object.entries(EXPANSIONS)) {
              const rows = computeDiffRows(file, {
                diffStyle,
                expandUnchanged,
                collapsedContextThreshold,
                expandedRegions,
              });
              const where = `${name}/${diffStyle}/expand=${expandUnchanged}/thr=${collapsedContextThreshold}/regions=${regionsName}`;

              const lines = lineRows(rows);
              expect(lines.length, where).toBeGreaterThan(0);

              // A leading/trailing gap is reported on the row it attaches to,
              // and `computeDiffRows` places the matching separator beside it.
              for (let index = 0; index < rows.length; index++) {
                const row = rows[index];
                if (row.kind !== "line") {
                  continue;
                }
                if (row.collapsedBefore > 0) {
                  const previous = rows[index - 1];
                  expect(previous?.kind, `${where} row ${index}`).toBe("separator");
                  expect(previous?.kind === "separator" && previous.collapsedUp, where).toBe(
                    row.collapsedBefore,
                  );
                } else {
                  const previous = rows[index - 1];
                  expect(previous?.kind === "separator" ? previous.collapsedUp : 0, where).toBe(0);
                }
                if (row.collapsedAfter > 0) {
                  const next = rows[index + 1];
                  expect(next?.kind, `${where} row ${index}`).toBe("separator");
                  expect(next?.kind === "separator" && next.collapsedDown, where).toBe(
                    row.collapsedAfter,
                  );
                }
              }

              // Every separator hides at least one line and can only expand for
              // a diff that carries whole-file context.
              for (const row of rows) {
                if (row.kind !== "separator") {
                  continue;
                }
                expect(row.collapsedUp + row.collapsedDown, where).toBeGreaterThan(0);
                expect(row.expandable, where).toBe(!file.isPartial);
              }

              // The style-relative dense index advances strictly, so a row's
              // position in the rendered list is arithmetic and a mid-file
              // window stays addressable. (The other space is non-decreasing
              // only: unified rows are the flattened form of split pairs.)
              const primaryRow = lines.map(
                (row) =>
                  (diffStyle === "unified"
                    ? (row.deletion?.unifiedRow ?? row.addition?.unifiedRow)
                    : (row.deletion?.splitRow ?? row.addition?.splitRow)) ?? -1,
              );
              for (let index = 1; index < primaryRow.length; index++) {
                expect(primaryRow[index]!, where).toBeGreaterThan(primaryRow[index - 1]!);
              }

              // Cells stay inside the side arrays they index.
              for (const row of lines) {
                for (const cell of [row.deletion, row.addition]) {
                  if (cell == null) {
                    continue;
                  }
                  const source =
                    cell.side === "deletions" ? file.deletionLines : file.additionLines;
                  expect(cell.lineIndex, where).toBeGreaterThanOrEqual(0);
                  expect(cell.lineIndex, where).toBeLessThan(source.length);
                  if (!file.isPartial && file.type !== "new" && file.type !== "deleted") {
                    // Full-file diffs index from the file start, so the 1-based
                    // file line number is the 0-based index plus one.
                    expect(cell.lineNumber, where).toBe(cell.lineIndex + 1);
                  }
                }
              }

              // Fully expanded, the walk emits exactly the geometry the parser
              // precomputed — no row invented or lost.
              if (expandUnchanged && !file.isPartial) {
                expect(lines.length, where).toBe(
                  diffStyle === "unified" ? file.unifiedLineCount : file.splitLineCount,
                );
                expect(
                  rows.filter((row) => row.kind === "separator"),
                  where,
                ).toEqual([]);
              }
            }
          }
        }
      }
    });
  }
});

describe("diffRowKey", () => {
  for (const [name, file] of Object.entries(FILES)) {
    test(`${name} keys every rendered row uniquely`, () => {
      for (const diffStyle of ["unified", "split"] as const) {
        for (const expandUnchanged of [true, false]) {
          for (const [regionsName, expandedRegions] of Object.entries(EXPANSIONS)) {
            const rows = computeDiffRows(file, {
              diffStyle,
              expandUnchanged,
              collapsedContextThreshold: 0,
              expandedRegions,
            });
            const keys = rows.map(diffRowKey);
            const where = `${name}/${diffStyle}/expand=${expandUnchanged}/regions=${regionsName}`;
            expect(new Set(keys).size, where).toBe(keys.length);
          }
        }
      }
    });
  }

  test("a row keeps its key when expansion moves it", () => {
    const file = FILES.spaced;
    const collapsed = computeDiffRows(file, {
      diffStyle: "unified",
      expandUnchanged: false,
      collapsedContextThreshold: 0,
    });
    const expanded = computeDiffRows(file, {
      diffStyle: "unified",
      expandUnchanged: false,
      collapsedContextThreshold: 0,
      expandedRegions: new Map([[1, { fromStart: 1, fromEnd: 1 }]]),
    });
    // The changed lines keep their identity; only the row positions move.
    const changedKeys = collapsed
      .map(diffRowKey)
      .filter((key) => key.startsWith("d") || key.startsWith("a"));
    expect(changedKeys.length).toBeGreaterThan(0);
    for (const key of changedKeys) {
      expect(expanded.map(diffRowKey)).toContain(key);
    }
  });
});
