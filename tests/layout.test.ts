import { describe, expect, test } from "vite-plus/test";

import type { DiffLineRow, DiffSeparatorRow } from "../src/rows";
import {
  DEFAULT_ROW_METRICS,
  fixedRowSize,
  rowHeightFor,
  type RowMetrics,
} from "../src/render/layout";

function line(overrides?: Partial<DiffLineRow>): DiffLineRow {
  const deletion = {
    side: "deletions" as const,
    lineNumber: 1,
    lineIndex: 0,
    lineType: "context" as const,
    unifiedRow: 0,
    splitRow: 0,
    noEOFCR: false,
  };
  return {
    kind: "line",
    hunkIndex: 0,
    lineType: "context",
    deletion,
    addition: { ...deletion, side: "additions" },
    collapsedBefore: 0,
    collapsedAfter: 0,
    ...overrides,
  };
}

function separator(overrides?: Partial<DiffSeparatorRow>): DiffSeparatorRow {
  return {
    kind: "separator",
    hunkIndex: 0,
    hunkSpecs: "@@ -1,1 +1,1 @@",
    collapsedUp: 2,
    collapsedDown: 0,
    expandable: true,
    ...overrides,
  };
}

describe("row metrics (pure)", () => {
  const UNWRAPPED = { wrapLines: false };

  test("rowHeightFor returns the per-kind heights", () => {
    const metrics: RowMetrics = DEFAULT_ROW_METRICS;
    expect(rowHeightFor(line(), metrics)).toBe(20);
    expect(rowHeightFor(separator(), metrics)).toBe(28);
  });

  test("a separator's height is exact: the component sets it", () => {
    expect(fixedRowSize(separator(), DEFAULT_ROW_METRICS, UNWRAPPED)).toBe(28);
    expect(fixedRowSize(separator(), DEFAULT_ROW_METRICS, { wrapLines: true })).toBe(28);
  });

  test("an unwrapped line row is exactly one line tall", () => {
    expect(fixedRowSize(line(), DEFAULT_ROW_METRICS, UNWRAPPED)).toBe(20);
  });

  test("wrapped rows are measured, not guessed", () => {
    // Wrapping makes the height content-dependent; a numeric claim would be a
    // lie the list skips measuring against.
    expect(fixedRowSize(line(), DEFAULT_ROW_METRICS, { wrapLines: true })).toBeUndefined();
  });

  test("rows whose height we cannot promise are measured", () => {
    const annotated = { wrapLines: false, annotationCount: 1 };
    expect(fixedRowSize(line(), DEFAULT_ROW_METRICS, annotated)).toBeUndefined();

    const noEof = line();
    noEof.deletion!.noEOFCR = true;
    expect(fixedRowSize(noEof, DEFAULT_ROW_METRICS, UNWRAPPED)).toBeUndefined();
  });
});
