import { describe, expect, test, vi } from "vite-plus/test";

import { diffRowKey, type DiffLineRow, type DiffRow, type DiffSeparatorRow } from "../src/rows";
import { DEFAULT_ROW_METRICS } from "../src/render/layout";
import {
  advanceListWindow,
  buildDiffListProps,
  prefixRows,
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
  test("turns inclusive viewport edges into exclusive ends", () => {
    expect(windowFromViewport({ start: 4, end: 6, endBuffered: 9 }, 100)).toEqual({
      start: 4,
      visibleEnd: 7,
      end: 10,
    });
  });

  test("clamps the pre-layout sentinel and overrun", () => {
    // Before the first layout the list reports -1 for every edge.
    expect(windowFromViewport({ start: -1, end: -1, endBuffered: -1 }, 100)).toEqual({
      start: 0,
      visibleEnd: 0,
      end: 0,
    });
    expect(windowFromViewport({ start: 0, end: 3, endBuffered: 500 }, 10)).toEqual({
      start: 0,
      visibleEnd: 4,
      end: 10,
    });
  });

  test("read-ahead never precedes the visible end", () => {
    expect(windowFromViewport({ start: 0, end: 5, endBuffered: 2 }, 100)).toEqual({
      start: 0,
      visibleEnd: 6,
      end: 6,
    });
  });
});

describe("buildDiffListProps", () => {
  test("maps rows and identity without touching legend-list internals", () => {
    const props = buildDiffListProps(input());
    expect(props.data).toBe(ROWS);
    expect(props.extraData).toEqual({ token: "segments" });
    // Keys identify the row's content, so a row that merely moved keeps its
    // container (and its measured size); index keys could not.
    expect(props.keyExtractor?.(ROWS[1], 1)).toBe(diffRowKey(ROWS[1]));
    expect(props.keyExtractor?.(ROWS[1], 99)).toBe(diffRowKey(ROWS[1]));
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

  test("scopes row keys to the dataset so sizes cannot cross files", () => {
    const shared = input({
      config: { metrics: DEFAULT_ROW_METRICS, annotationCount: () => 0, wrapLines: false },
    });
    const scoped = input({
      config: {
        metrics: DEFAULT_ROW_METRICS,
        annotationCount: () => 0,
        wrapLines: false,
        datasetKey: "src/a.ts",
      },
    });
    expect(buildDiffListProps(shared).keyExtractor?.(ROWS[1], 1)).toBe(diffRowKey(ROWS[1]));
    expect(buildDiffListProps(scoped).keyExtractor?.(ROWS[1], 1)).toBe(
      `src/a.ts|${diffRowKey(ROWS[1])}`,
    );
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
    // The library's edges are inclusive; the row count clamps the exclusive ends.
    expect(onWindowChange).toHaveBeenCalledWith({ start: 1, visibleEnd: 3, end: 3 });
  });

  test("the initial window is what the first frame tokenizes", () => {
    // DiffView seeds its window from this, so the first render is highlighted
    // before the list has reported a viewport.
    expect(DEFAULT_INITIAL_WINDOW_ROWS).toBeGreaterThanOrEqual(25);
  });
});

describe("advanceListWindow", () => {
  const report = (visibleEnd: number, end: number, start = 0) => ({ start, visibleEnd, end });

  test("covers visible rows immediately, with headroom", () => {
    const grown = advanceListWindow({ start: 0, end: 50 }, report(60, 62), 25);
    expect(grown).toEqual({ start: 0, end: 85 });
  });

  test("covers a short diff whose viewport runs past the initial window", () => {
    // A 60-row diff in a viewport taller than the 50-row initial window, never
    // scrolled: only a viewport report can extend the prefix, so it must.
    expect(advanceListWindow({ start: 0, end: 50 }, report(60, 60), 25).end).toBeGreaterThanOrEqual(
      60,
    );
  });

  test("holds for read-ahead-only movement inside the step", () => {
    const current = { start: 0, end: 50 };
    expect(advanceListWindow(current, report(40, 70), 25)).toBe(current);
  });

  test("grows when read-ahead alone passes the step", () => {
    expect(advanceListWindow({ start: 0, end: 50 }, report(45, 95), 25)).toEqual({
      start: 0,
      end: 95,
    });
  });

  test("never shrinks, so scrolling back is already paid for", () => {
    const current = { start: 0, end: 200 };
    expect(advanceListWindow(current, report(0, 40), 25)).toBe(current);
  });
});

describe("prefixRows", () => {
  const rows = [1, 2, 3];

  test("returns the array itself once the prefix covers it", () => {
    expect(prefixRows(rows, 3)).toBe(rows);
    expect(prefixRows(rows, 10)).toBe(rows);
  });

  test("slices below the end and clamps junk input", () => {
    expect(prefixRows(rows, 2)).toEqual([1, 2]);
    expect(prefixRows(rows, 0)).toEqual([]);
    expect(prefixRows(rows, -5)).toEqual([]);
  });
});
