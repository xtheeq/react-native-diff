import { describe, expect, test } from "vite-plus/test";

import { computeViewportWindow, viewportWindowFromIndexes } from "../src/render/window";

describe("viewport windowing (pure)", () => {
  test("expands the visible range by margin and clamps at both ends", () => {
    expect(computeViewportWindow(100, 120, 500, 40)).toEqual({ start: 60, end: 160 });
    expect(computeViewportWindow(0, 10, 500, 40)).toEqual({ start: 0, end: 50 });
    expect(computeViewportWindow(405, 420, 500, 40)).toEqual({ start: 365, end: 460 });
    expect(computeViewportWindow(480, 495, 500, 40)).toEqual({ start: 440, end: 500 });
  });

  test("defaults margin to 40", () => {
    expect(computeViewportWindow(50, 60, 1000)).toEqual({ start: 10, end: 100 });
  });

  test("viewportWindowFromIndexes uses min/max of the visible set", () => {
    expect(viewportWindowFromIndexes([100, 101, 105], 500, 40)).toEqual({
      start: 60,
      end: 146,
    });
  });

  test("empty visible set yields an empty window", () => {
    expect(viewportWindowFromIndexes([], 500, 40)).toEqual({ start: 0, end: 0 });
  });
});
