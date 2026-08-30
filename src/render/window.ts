/**
 * Viewport windowing for virtualized diffs (GUIDE §14).
 *
 * Pure math: from the set of currently-visible row indexes (from FlatList's
 * `onViewableItemsChanged`) produce a clamped tokenization window with a
 * surrounding margin.
 */

export interface ViewportWindow {
  /** Inclusive start row index. */
  start: number;
  /** Exclusive end row index. */
  end: number;
}

/** Clamps a window around a contiguous visible range, padded by `margin`. */
export function computeViewportWindow(
  visibleStart: number,
  visibleEndExclusive: number,
  total: number,
  margin = 40,
): ViewportWindow {
  return {
    start: Math.max(0, visibleStart - margin),
    end: Math.min(total, visibleEndExclusive + margin),
  };
}

/** Builds a window from a set of visible row indexes (empty -> empty window). */
export function viewportWindowFromIndexes(
  indexes: readonly number[],
  total: number,
  margin = 40,
): ViewportWindow {
  if (indexes.length === 0) {
    return { start: 0, end: 0 };
  }
  let min = indexes[0];
  let max = indexes[0];
  for (const index of indexes) {
    if (index < min) {
      min = index;
    }
    if (index > max) {
      max = index;
    }
  }
  return computeViewportWindow(min, max + 1, total, margin);
}
