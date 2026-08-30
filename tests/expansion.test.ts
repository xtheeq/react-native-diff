import { describe, expect, test } from "vite-plus/test";

import { parseDiffFromFile } from "../src/from-content";
import { computeDiffRows, type DiffRow, type DiffSeparatorRow } from "../src/rows";
import {
  DEFAULT_EXPAND_STEP,
  collapseAllRegions,
  expandRegion,
  fullyExpandRegion,
} from "../src/expansion";
import { expectValidDiff } from "./helpers/invariant";

function separators(rows: DiffRow[]): DiffSeparatorRow[] {
  return rows.filter((row): row is DiffSeparatorRow => row.kind === "separator");
}

function spacedDiff() {
  const oldLines: string[] = [];
  const newLines: string[] = [];
  for (let i = 1; i <= 300; i++) {
    oldLines.push(`line ${i} = alpha\n`);
    newLines.push(i % 50 === 0 ? `line ${i} = beta\n` : `line ${i} = alpha\n`);
  }
  const diff = parseDiffFromFile(
    { name: "s.ts", contents: oldLines.join("") },
    { name: "s.ts", contents: newLines.join("") },
    { context: 0 },
  );
  expectValidDiff(diff);
  return diff;
}

describe("expansion bookkeeping", () => {
  test("expandRegion returns a new map and never mutates the input", () => {
    const input = new Map([[1, { fromStart: 0, fromEnd: 0 }]]);
    const next = expandRegion(input, 1, "up");
    expect(next).not.toBe(input);
    expect(input.get(1)).toEqual({ fromStart: 0, fromEnd: 0 });
    expect(next.get(1)).toEqual({ fromStart: DEFAULT_EXPAND_STEP, fromEnd: 0 });
  });

  test("expanding up and down accumulates independently", () => {
    let regions = new Map<number, { fromStart: number; fromEnd: number }>();
    regions = expandRegion(regions, 0, "up", 10);
    regions = expandRegion(regions, 0, "down", 25);
    expect(regions.get(0)).toEqual({ fromStart: 10, fromEnd: 25 });
  });

  test("collapseAllRegions resets all expansion", () => {
    const next = collapseAllRegions();
    expect(next.size).toBe(0);
  });

  test("fullyExpandRegion reveals a whole gap (seam disappears)", () => {
    const diff = spacedDiff();
    const collapsed = computeDiffRows(diff, {
      diffStyle: "unified",
      expandUnchanged: false,
      collapsedContextThreshold: 0,
    });
    const collapsedSeams = separators(collapsed).length;
    expect(collapsedSeams).toBeGreaterThan(1);

    const expanded = computeDiffRows(diff, {
      diffStyle: "unified",
      expandUnchanged: false,
      collapsedContextThreshold: 0,
      expandedRegions: fullyExpandRegion(new Map(), 0),
    });
    // Hunk 0's leading gap is fully revealed -> one fewer seam.
    expect(separators(expanded).length).toBe(collapsedSeams - 1);
  });
});
