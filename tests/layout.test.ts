import { describe, expect, test } from "vite-plus/test";

import type { DiffLineRow, DiffSeparatorRow } from "../src/rows";
import {
  DEFAULT_ROW_METRICS,
  computeRowLayout,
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

describe("row layout (pure)", () => {
  test("rowHeightFor returns the per-kind heights", () => {
    const metrics: RowMetrics = DEFAULT_ROW_METRICS;
    expect(rowHeightFor(line(), metrics)).toBe(20);
    expect(rowHeightFor(separator(), metrics)).toBe(28);
    const noEof = line();
    noEof.deletion!.noEOFCR = true;
    expect(rowHeightFor(noEof, metrics)).toBe(36);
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

  test("annotation extras are added per row", () => {
    const rows = [line(), line()];
    const { heights, total } = computeRowLayout(
      rows,
      DEFAULT_ROW_METRICS,
      (row, index) => (index === 0 ? 40 : 0), // two annotations on row 0
    );
    expect(heights).toEqual([60, 20]);
    expect(total).toBe(80);
  });

  test("prefix sums stay valid with zero rows", () => {
    const { heights, prefix, total } = computeRowLayout([]);
    expect(heights).toEqual([]);
    expect(prefix).toEqual([0]);
    expect(total).toBe(0);
  });
});
