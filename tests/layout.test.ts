import { describe, expect, test } from "vite-plus/test";

import type { DiffLineRow, DiffSeparatorRow } from "../src/rows";
import {
  DEFAULT_ROW_METRICS,
  annotationBlockHeight,
  computeRowLayout,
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
  test("rowHeightFor returns the per-kind heights", () => {
    const metrics: RowMetrics = DEFAULT_ROW_METRICS;
    expect(rowHeightFor(line(), metrics)).toBe(20);
    expect(rowHeightFor(separator(), metrics)).toBe(28);
    const noEof = line();
    noEof.deletion!.noEOFCR = true;
    expect(rowHeightFor(noEof, metrics)).toBe(36);
  });

  test("annotationBlockHeight stacks the per-annotation estimate", () => {
    expect(annotationBlockHeight(0, DEFAULT_ROW_METRICS)).toBe(0);
    expect(annotationBlockHeight(2, DEFAULT_ROW_METRICS)).toBe(40);
    expect(annotationBlockHeight(2, { ...DEFAULT_ROW_METRICS, annotationHeight: 32 })).toBe(64);
  });

  test("computeRowLayout builds exact heights and prefix sums", () => {
    const rows = [
      line(),
      separator(),
      (() => {
        const noEof = line();
        noEof.deletion!.noEOFCR = true;
        return noEof;
      })(),
      line(),
    ];
    const { heights, prefix, total } = computeRowLayout(rows);
    expect(heights).toEqual([20, 28, 36, 20]);
    expect(prefix).toEqual([0, 20, 48, 84, 104]);
    expect(total).toBe(104);
  });

  test("fixedRowSize reports an exact size for rows without annotations", () => {
    expect(fixedRowSize(line(), DEFAULT_ROW_METRICS)).toBe(20);
    expect(fixedRowSize(separator(), DEFAULT_ROW_METRICS)).toBe(28);
  });

  test("fixedRowSize defers annotated rows to the list's measurement", () => {
    // The host's rendered annotation block has an unknown height, so the list
    // must measure the row rather than trust the `annotationHeight` estimate.
    expect(fixedRowSize(line(), DEFAULT_ROW_METRICS, 1)).toBeUndefined();
    expect(fixedRowSize(separator(), DEFAULT_ROW_METRICS, 3)).toBeUndefined();
  });
});
