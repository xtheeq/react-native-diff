/**
 * Compact, reviewable summaries of a parsed diff for snapshots. Each hunk
 * renders as one line — additions/deletions as `count@start`, then the
 * split/unified row counts and the collapsed run preceding the hunk.
 */

import type { DiffFile, ParsedPatch } from "../../src/model";

export function hunkDigest(file: DiffFile): {
  name: string;
  prevName: string | undefined;
  type: string;
  hunks: string[];
  totals: string;
} {
  return {
    name: file.name,
    prevName: file.prevName,
    type: file.type,
    hunks: file.hunks.map(
      (hunk) =>
        `a${hunk.additionCount}@${hunk.additionStart} d${hunk.deletionCount}@${hunk.deletionStart} split:${hunk.splitLineCount} unified:${hunk.unifiedLineCount} collapsedBefore:${hunk.collapsedBefore}`,
    ),
    totals: `split:${file.splitLineCount} unified:${file.unifiedLineCount} additionLines:${file.additionLines.length} deletionLines:${file.deletionLines.length}`,
  };
}

export function patchDigest(
  patches: ParsedPatch[],
): Array<{ patchIndex: number; files: ReturnType<typeof hunkDigest>[] }> {
  return patches.map((patch, patchIndex) => ({
    patchIndex,
    files: patch.files.map(hunkDigest),
  }));
}
