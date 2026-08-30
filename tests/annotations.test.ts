import { describe, expect, test } from "vite-plus/test";

import type { DiffLineRow } from "../src/rows";
import {
  annotationKey,
  annotationsForRow,
  fileLevelAnnotations,
  type DiffLineAnnotation,
} from "../src/annotations";

function row(overrides?: Partial<DiffLineRow>): DiffLineRow {
  return {
    kind: "line",
    hunkIndex: 0,
    lineType: "change-deletion",
    deletion: {
      side: "deletions",
      lineNumber: 5,
      lineIndex: 4,
      lineType: "change-deletion",
      unifiedRow: 0,
      splitRow: 0,
      noEOFCR: false,
    },
    addition: undefined,
    collapsedBefore: 0,
    collapsedAfter: 0,
    ...overrides,
  };
}

const ANNOTATIONS: DiffLineAnnotation[] = [
  { side: "deletions", lineNumber: 5, key: "del-5" },
  { side: "additions", lineNumber: 9 },
  { side: "deletions", lineNumber: 0 },
];

describe("line annotations", () => {
  test("matches annotations anchored to the row cells", () => {
    const onDeletion = annotationsForRow(row(), ANNOTATIONS);
    expect(onDeletion.map((a) => a.key ?? a.lineNumber)).toEqual(["del-5"]);

    const additionRow = row({
      lineType: "change-addition",
      deletion: undefined,
      addition: {
        ...row().deletion!,
        side: "additions",
        lineNumber: 9,
        lineType: "change-addition",
      },
    });
    const onAddition = annotationsForRow(additionRow, ANNOTATIONS);
    // Line 9 on additions matches; line 5 on deletions does not (side differs).
    expect(onAddition.map((a) => a.lineNumber)).toEqual([9]);
  });

  test("does not match wrong line or wrong side", () => {
    const annotations: DiffLineAnnotation[] = [
      { side: "deletions", lineNumber: 6 },
      { side: "additions", lineNumber: 5 },
    ];
    expect(annotationsForRow(row(), annotations)).toEqual([]);
  });

  test("file-level annotations (line 0) are collected separately", () => {
    expect(fileLevelAnnotations(ANNOTATIONS).map((a) => a.lineNumber)).toEqual([0]);
  });

  test("annotationKey prefers the host key and falls back deterministically", () => {
    expect(annotationKey({ side: "deletions", lineNumber: 5, key: "k" }, 0)).toBe("k");
    expect(annotationKey({ side: "additions", lineNumber: 9 }, 3)).toBe("additions:9:3");
  });
});
