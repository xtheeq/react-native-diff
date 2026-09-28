import { describe, expect, test, vi } from "vite-plus/test";

import type { DiffLineRow, DiffRow, DiffSeparatorRow } from "../src/rows";
import { DEFAULT_ROW_METRICS } from "../src/render/layout";
import {
  advanceListWindow,
  buildDiffListProps,
  DEFAULT_DRAW_DISTANCE,
  DEFAULT_INITIAL_WINDOW_ROWS,
  windowFromViewport,
  type BuildDiffListPropsInput,
  type ListWindow,
} from "../src/render/legend-list";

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

function separator(): DiffSeparatorRow {
  return {
    kind: "separator",
    hunkIndex: 0,
    hunkSpecs: "@@ -1,1 +1,1 @@",
    collapsedUp: 2,
    collapsedDown: 0,
    expandable: true,
  };
}

const ROWS: DiffRow[] = [separator(), line(), line()];

function input(overrides: Partial<BuildDiffListPropsInput> = {}): BuildDiffListPropsInput {
  return {
    rows: ROWS,
    renderRow: vi.fn((_row: DiffRow, index: number) => `row-${index}`),
    onWindowChange: vi.fn(),
    extraData: { token: "segments" },
    ListHeaderComponent: null,
    config: {
      metrics: DEFAULT_ROW_METRICS,
      annotationCount: () => 0,
      wrapLines: false,
    },
    ...overrides,
  };
}

describe("windowFromViewport", () => {
  test("turns the buffered viewport into an exclusive prefix end", () => {
    expect(windowFromViewport({ start: 4, endBuffered: 9 }, 100)).toEqual({ start: 4, end: 10 });
  });

  test("clamps the pre-layout sentinel and overrun", () => {
    // Before the first layout the list reports -1 for both edges.
    expect(windowFromViewport({ start: -1, endBuffered: -1 }, 100)).toEqual({ start: 0, end: 0 });
    expect(windowFromViewport({ start: 0, endBuffered: 500 }, 10)).toEqual({ start: 0, end: 10 });
  });
});

describe("buildDiffListProps", () => {
  test("maps rows and identity without touching legend-list internals", () => {
    const props = buildDiffListProps(input());
    expect(props.data).toBe(ROWS);
    expect(props.extraData).toEqual({ token: "segments" });
    // Index keys keep a row's container across data changes: rows are derived
    // and position-stable per model + expansion state.
    expect(props.keyExtractor?.(ROWS[1], 1)).toBe("1");
    expect(props.getItemType?.(separator(), 0)).toBe("separator");
    expect(props.getItemType?.(line(), 1)).toBe("line");
  });

  test("renders through the caller's row renderer with the list index", () => {
    const renderRow = vi.fn((_row: DiffRow, index: number) => `row-${index}`);
    const props = buildDiffListProps(input({ renderRow }));
    const rendered = props.renderItem({
      item: ROWS[2],
      index: 2,
      data: ROWS,
      extraData: undefined,
      type: undefined,
    });
    expect(rendered).toBe("row-2");
    expect(renderRow).toHaveBeenCalledWith(ROWS[2], 2);
  });

  test("gives known row sizes and defers the rest to measurement", () => {
    const annotationCount = (row: DiffRow) => (row.kind === "line" ? 1 : 0);
    const annotated = buildDiffListProps(
      input({ config: { metrics: DEFAULT_ROW_METRICS, annotationCount, wrapLines: false } }),
    );
    expect(annotated.getFixedItemSize?.(separator(), 0, "separator")).toBe(28);
    // A rendered annotation block has an unknown height, so the list measures.
    expect(annotated.getFixedItemSize?.(line(), 1, "line")).toBeUndefined();

    const wrapped = buildDiffListProps(input({ config: { ...input().config, wrapLines: true } }));
    expect(wrapped.getFixedItemSize?.(separator(), 0, "separator")).toBe(28);
    expect(wrapped.getFixedItemSize?.(line(), 1, "line")).toBeUndefined();
  });

  test("applies the documented defaults", () => {
    const props = buildDiffListProps(input());
    expect(props.estimatedItemSize).toBe(DEFAULT_ROW_METRICS.rowHeight);
    expect(props.drawDistance).toBe(DEFAULT_DRAW_DISTANCE);
    expect(props.recycleItems).toBe(true);
    expect(props.maintainVisibleContentPosition).toEqual({ data: true });
  });

  test("passes the dataset identity through for cache resets", () => {
    expect(buildDiffListProps(input()).dataKey).toBeUndefined();
    expect(
      buildDiffListProps(
        input({
          config: {
            metrics: DEFAULT_ROW_METRICS,
            annotationCount: () => 0,
            wrapLines: false,
            datasetKey: "src/a.ts",
          },
        }),
      ).dataKey,
    ).toBe("src/a.ts");
  });

  test("honours config overrides", () => {
    const props = buildDiffListProps(
      input({
        config: {
          metrics: DEFAULT_ROW_METRICS,
          annotationCount: () => 0,
          wrapLines: false,
          estimatedItemSize: 24,
          drawDistance: 800,
          recycleItems: false,
          maintainVisibleContentPosition: false,
        },
      }),
    );
    expect(props.estimatedItemSize).toBe(24);
    expect(props.drawDistance).toBe(800);
    expect(props.recycleItems).toBe(false);
    expect(props.maintainVisibleContentPosition).toBe(false);
  });

  test("reports the tokenization window from the buffered viewport", () => {
    const onWindowChange = vi.fn<(window: ListWindow) => void>();
    const props = buildDiffListProps(input({ onWindowChange }));
    props.onViewableItemsChanged?.({
      changed: [],
      end: 2,
      endBuffered: 3,
      start: 1,
      startBuffered: 0,
      viewableItems: [],
    });
    // `endBuffered` is inclusive; the row count clamps the exclusive end.
    expect(onWindowChange).toHaveBeenCalledWith({ start: 1, end: 3 });
  });

  test("exposes the initial window so the first frame is pre-tokenized", () => {
    expect(DEFAULT_INITIAL_WINDOW_ROWS).toBeGreaterThan(0);
  });
});

describe("advanceListWindow", () => {
  test("extends the prefix once the list moves past the step", () => {
    const current = { start: 0, end: 50 };
    expect(advanceListWindow(current, { start: 40, end: 80 }, 25)).toEqual({ start: 40, end: 80 });
  });

  test("holds the prefix for small movements (no re-tokenize per tick)", () => {
    const current = { start: 0, end: 50 };
    expect(advanceListWindow(current, { start: 20, end: 70 }, 25)).toBe(current);
  });

  test("never shrinks, so scrolling back is already paid for", () => {
    const current = { start: 0, end: 200 };
    expect(advanceListWindow(current, { start: 0, end: 40 }, 25)).toBe(current);
  });
});
