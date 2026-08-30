import { useMemo } from "react";

import { LruCache } from "../cache";
import type { DiffFile } from "../model";
import { parsePatchFiles } from "../parse-patch";
import { computeDiffRows, type ComputeDiffRowsOptions, type DiffRow } from "../rows";

/** Parse cache for string diffs (guide §6: LRU, cap 16–32). */
const parseCache = new LruCache<string, DiffFile[]>(16);

/**
 * Resolves `DiffFile | string` to a cached model. String diffs are parsed
 * once and cached on first use.
 */
export function useDiffModel(diff: DiffFile | string): DiffFile | undefined {
  return useMemo(() => {
    if (typeof diff !== "string") {
      return diff;
    }
    const cached = parseCache.get(diff);
    if (cached != null) {
      return cached[0];
    }
    const files = parsePatchFiles(diff)[0]?.files ?? [];
    if (files.length > 0) {
      parseCache.set(diff, files);
    }
    return files[0];
  }, [diff]);
}

/**
 * Memoized row derivation keyed on the model and the render-relevant options
 * (stability by identity, guide §3/#4). Callers must keep `expandedRegions`
 * (a Map) stable across renders.
 */
export function useDiffRows(
  file: DiffFile | undefined,
  options: ComputeDiffRowsOptions,
): DiffRow[] {
  const {
    diffStyle = "unified",
    expandUnchanged = true,
    collapsedContextThreshold = 1,
    expandedRegions,
    startRow = 0,
    rowCount = Infinity,
  } = options;

  return useMemo(() => {
    if (file == null) {
      return [];
    }
    return computeDiffRows(file, {
      diffStyle,
      expandUnchanged,
      collapsedContextThreshold,
      expandedRegions,
      startRow,
      rowCount,
    });
  }, [
    file,
    diffStyle,
    expandUnchanged,
    collapsedContextThreshold,
    expandedRegions,
    startRow,
    rowCount,
  ]);
}
