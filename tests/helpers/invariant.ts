/**
 * Hunk-geometry invariant checker, ported from the reference test utilities.
 *
 * Cross-checks per-hunk counts (`additionCount`, `splitLineCount`,
 * `unifiedLineCount`, ...) against what the `hunkContent` blocks declare, and
 * verifies the cumulative `split/unifiedLineStart` + `collapsedBefore`
 * bookkeeping chains correctly across hunks. It intentionally looks like a
 * second implementation of the parser's arithmetic — it validates that
 * independently-written fields stay in sync.
 */

import type { DiffFile, ParsedPatch } from "../../src/model";

export interface VerifyResult {
  valid: boolean;
  errors: string[];
}

export function verifyHunkLineValues(file: DiffFile, prefix: string = "file"): string[] {
  const errors: string[] = [];

  let currentSplitLineTotal = 0;
  let currentUnifiedLineTotal = 0;
  let lastHunkAdditionEnd = 0;

  for (const [hunkIndex, hunk] of file.hunks.entries()) {
    const hunkPrefix = `${prefix}.hunks[${hunkIndex}]`;

    // Count lines from hunkContent.
    let contextLines = 0;
    let additionLines = 0;
    let deletionLines = 0;

    for (const content of hunk.hunkContent) {
      if (content.type === "context") {
        contextLines += content.lines;
      } else {
        additionLines += content.additions;
        deletionLines += content.deletions;
      }
    }

    // additionCount = additionLines + contextLines.
    const expectedAdditionCount = additionLines + contextLines;
    if (hunk.additionCount !== expectedAdditionCount) {
      errors.push(
        `${hunkPrefix}: additionCount (${hunk.additionCount}) !== additionLines + context (${expectedAdditionCount})`,
      );
    }

    // deletionCount = deletionLines + contextLines.
    const expectedDeletionCount = deletionLines + contextLines;
    if (hunk.deletionCount !== expectedDeletionCount) {
      errors.push(
        `${hunkPrefix}: deletionCount (${hunk.deletionCount}) !== deletionLines + context (${expectedDeletionCount})`,
      );
    }

    if (hunk.additionLines !== additionLines) {
      errors.push(
        `${hunkPrefix}: additionLines (${hunk.additionLines}) !== counted additions (${additionLines})`,
      );
    }
    if (hunk.deletionLines !== deletionLines) {
      errors.push(
        `${hunkPrefix}: deletionLines (${hunk.deletionLines}) !== counted deletions (${deletionLines})`,
      );
    }

    // splitLineCount = sum of (context lines + max(additions, deletions)).
    const expectedSplitLineCount = hunk.hunkContent.reduce((acc, content) => {
      if (content.type === "context") {
        return acc + content.lines;
      }
      return acc + Math.max(content.additions, content.deletions);
    }, 0);
    if (hunk.splitLineCount !== expectedSplitLineCount) {
      errors.push(
        `${hunkPrefix}: splitLineCount (${hunk.splitLineCount}) !== calculated from hunkContent (${expectedSplitLineCount})`,
      );
    }

    // unifiedLineCount = sum of (context lines + additions + deletions).
    const expectedUnifiedLineCount = hunk.hunkContent.reduce((acc, content) => {
      if (content.type === "context") {
        return acc + content.lines;
      }
      return acc + content.additions + content.deletions;
    }, 0);
    if (hunk.unifiedLineCount !== expectedUnifiedLineCount) {
      errors.push(
        `${hunkPrefix}: unifiedLineCount (${hunk.unifiedLineCount}) !== calculated from hunkContent (${expectedUnifiedLineCount})`,
      );
    }

    const expectedSplitLineStart = currentSplitLineTotal + hunk.collapsedBefore;
    if (hunk.splitLineStart !== expectedSplitLineStart) {
      errors.push(
        `${hunkPrefix}: splitLineStart (${hunk.splitLineStart}) !== expected cumulative (${expectedSplitLineStart})`,
      );
    }
    currentSplitLineTotal += hunk.collapsedBefore + hunk.splitLineCount;

    const expectedUnifiedLineStart = currentUnifiedLineTotal + hunk.collapsedBefore;
    if (hunk.unifiedLineStart !== expectedUnifiedLineStart) {
      errors.push(
        `${hunkPrefix}: unifiedLineStart (${hunk.unifiedLineStart}) !== expected cumulative (${expectedUnifiedLineStart})`,
      );
    }
    currentUnifiedLineTotal += hunk.collapsedBefore + hunk.unifiedLineCount;

    // A zero-count range starts after additionStart instead of on it.
    const expectedCollapsedBefore = Math.max(
      hunk.additionStart - (hunk.additionCount === 0 ? 0 : 1) - lastHunkAdditionEnd,
      0,
    );
    if (hunk.collapsedBefore !== expectedCollapsedBefore) {
      errors.push(
        `${hunkPrefix}: collapsedBefore (${hunk.collapsedBefore}) !== expected (${expectedCollapsedBefore})`,
      );
    }
    lastHunkAdditionEnd =
      hunk.additionCount === 0 ? hunk.additionStart : hunk.additionStart + hunk.additionCount - 1;
  }

  // File-level totals.
  let expectedTotalSplitLines = file.hunks.reduce(
    (sum, h) => sum + h.collapsedBefore + h.splitLineCount,
    0,
  );
  let expectedTotalUnifiedLines = file.hunks.reduce(
    (sum, h) => sum + h.collapsedBefore + h.unifiedLineCount,
    0,
  );

  // Trailing collapsed lines only for non-partial diffs.
  if (file.hunks.length > 0 && !file.isPartial) {
    const lastHunk = file.hunks[file.hunks.length - 1];
    const lastHunkEnd = Math.max(
      lastHunk.additionCount === 0
        ? lastHunk.additionStart
        : lastHunk.additionStart + lastHunk.additionCount - 1,
      0,
    );
    const totalFileLines = file.additionLines.length;
    const collapsedAfter = Math.max(totalFileLines - lastHunkEnd, 0);

    expectedTotalSplitLines += collapsedAfter;
    expectedTotalUnifiedLines += collapsedAfter;
  }

  if (file.splitLineCount !== expectedTotalSplitLines) {
    errors.push(
      `${prefix}: splitLineCount (${file.splitLineCount}) !== sum of hunk splitLineCounts (${expectedTotalSplitLines})`,
    );
  }
  if (file.unifiedLineCount !== expectedTotalUnifiedLines) {
    errors.push(
      `${prefix}: unifiedLineCount (${file.unifiedLineCount}) !== sum of hunk unifiedLineCounts (${expectedTotalUnifiedLines})`,
    );
  }

  return errors;
}

export function verifyPatchHunkValues(patches: ParsedPatch[]): VerifyResult {
  const errors: string[] = [];

  for (const [patchIndex, patch] of patches.entries()) {
    for (const [fileIndex, file] of patch.files.entries()) {
      const prefix = `patch[${patchIndex}].files[${fileIndex}] (${file.name})`;
      errors.push(...verifyHunkLineValues(file, prefix));
    }
  }

  return { valid: errors.length === 0, errors };
}

export function verifyFileDiffHunkValues(diff: DiffFile): VerifyResult {
  const errors = verifyHunkLineValues(diff);
  return { valid: errors.length === 0, errors };
}

/** Convenience for tests: assert zero errors or throw with them listed. */
export function expectValidDiff(diff: DiffFile | ParsedPatch[]): void {
  const errors = Array.isArray(diff)
    ? verifyPatchHunkValues(diff).errors
    : verifyHunkLineValues(diff);
  if (errors.length > 0) {
    throw new Error(`diff invariants violated:\n- ${errors.join("\n- ")}`);
  }
}
