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
  test("rowHeightFor returns the per-kind heights", () => {
    const metrics: RowMetrics = DEFAULT_ROW_METRICS;
    expect(rowHeightFor(line(), metrics)).toBe(20);
    expect(rowHeightFor(separator(), metrics)).toBe(28);
    const noEof = line();
    noEof.deletion!.noEOFCR = true;
    expect(rowHeightFor(noEof, metrics)).toBe(36);
  });

  test("fixedRowSize reports an exact size for rows without annotations", () => {
    expect(fixedRowSize(line(), DEFAULT_ROW_METRICS)).toBe(20);
    expect(fixedRowSize(separator(), DEFAULT_ROW_METRICS)).toBe(28);
  });

  test("fixedRowSize defers annotated rows to the list's measurement", () => {
    // The host's rendered annotation block has an unknown height, so the list
    // measures the row instead of trusting an estimate.
    expect(fixedRowSize(line(), DEFAULT_ROW_METRICS, 1)).toBeUndefined();
    expect(fixedRowSize(separator(), DEFAULT_ROW_METRICS, 3)).toBeUndefined();
  });
});
