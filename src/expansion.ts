/**
 * Hunk-expansion bookkeeping (GUIDE §9, §13 interactivity).
 *
 * `computeDiffRows` reads an `expandedRegions` map; these helpers produce new
 * maps as separators expand. Pure — maps are never mutated in place.
 */

import type { HunkExpansionRegion } from "./rows";

export type ExpansionDirection = "up" | "down";

/** Default number of unchanged lines revealed per expand tap. */
export const DEFAULT_EXPAND_STEP = 100;

/** Expands a hunk's collapsed gap upward or downward by `count` lines. */
export function expandRegion(
  regions: Map<number, HunkExpansionRegion>,
  hunkIndex: number,
  direction: ExpansionDirection,
  count: number = DEFAULT_EXPAND_STEP,
): Map<number, HunkExpansionRegion> {
  const next = new Map(regions);
  const current = next.get(hunkIndex) ?? { fromStart: 0, fromEnd: 0 };
  next.set(
    hunkIndex,
    direction === "up"
      ? { fromStart: current.fromStart + count, fromEnd: current.fromEnd }
      : { fromStart: current.fromStart, fromEnd: current.fromEnd + count },
  );
  return next;
}

/**
 * Reveals an entire collapsed gap. `computeDiffRows` clamps the slice to the
 * gap size and collapses the trailing seam once rendered fully.
 */
export function fullyExpandRegion(
  regions: Map<number, HunkExpansionRegion>,
  hunkIndex: number,
): Map<number, HunkExpansionRegion> {
  const next = new Map(regions);
  next.set(hunkIndex, {
    fromStart: Number.MAX_SAFE_INTEGER,
    fromEnd: Number.MAX_SAFE_INTEGER,
  });
  return next;
}

/** Removes all expansion state (full collapse). */
export function collapseAllRegions(): Map<number, HunkExpansionRegion> {
  return new Map();
}
