/**
 * Tokens × decorations intersection (GUIDE §10.4).
 *
 * Splits Shiki token lines into renderable segments by intersecting token
 * char offsets with word/char decoration ranges. Each segment carries the
 * token's `color`/`fontStyle` plus a `diffMark` when it falls inside a
 * decorative range.
 *
 * Structural types are used instead of importing `@shikijs/core` so this
 * module stays dependency-free and unit-testable (tokens from
 * `codeToTokensBase` are structurally `{ content, color?, offset?, fontStyle? }`).
 */

import type { DecorativeRange } from "./word-diff";

/** Shiki ThemedToken-compatible structural type. */
export interface TokenLike {
  content: string;
  /** Theme color (undefined inherits the default text color). */
  color?: string;
  /** Theme font-style bitmask (Shiki `FontStyle`). */
  fontStyle?: number;
  /** Char start offset; falls back to accumulation when absent. */
  offset?: number;
}

/** A renderable segment of a tokenized line. */
export interface TokenSegment {
  text: string;
  color?: string;
  fontStyle: number;
  /** Non-null when this segment is inside a decorative change range. */
  diffMark: "added" | "removed" | null;
}

/**
 * Intersects token lines with decoration ranges for one diff side.
 *
 * @param tokens The tokenized line (`ThemedToken[]`).
 * @param decorations Decorative `{ start, length }` ranges for this side.
 * @param diffMark The mark to apply to covered segments (`added` for the
 *   additions side, `removed` for the deletions side).
 */
export function intersectDecorationsWithTokens(
  tokens: readonly TokenLike[],
  decorations: readonly DecorativeRange[],
  diffMark: "added" | "removed",
): TokenSegment[] {
  const ranges = normalizeRanges(decorations);
  const segments: TokenSegment[] = [];

  // Resolve absolute token offsets (fall back to accumulation).
  let cursor = 0;
  for (const token of tokens) {
    const start = token.offset ?? cursor;
    const end = start + token.content.length;
    cursor = end;

    let tokenOffset = 0; // relative position within token.content
    for (const range of ranges) {
      const overlapStart = Math.max(range.start, start);
      const overlapEnd = Math.min(range.start + range.length, end);
      if (overlapStart >= overlapEnd) {
        continue;
      }
      const relStart = overlapStart - start;
      const relEnd = overlapEnd - start;
      if (relStart > tokenOffset) {
        segments.push(makeSegment(token, tokenOffset, relStart - tokenOffset, null));
      }
      segments.push(makeSegment(token, relStart, relEnd - relStart, diffMark));
      tokenOffset = relEnd;
    }
    if (tokenOffset < token.content.length) {
      segments.push(makeSegment(token, tokenOffset, token.content.length - tokenOffset, null));
    }
  }

  return segments;
}

/** Builds one segment slice of a token. */
function makeSegment(
  token: TokenLike,
  start: number,
  length: number,
  diffMark: "added" | "removed" | null,
): TokenSegment {
  return {
    text: token.content.slice(start, start + length),
    color: token.color,
    fontStyle: token.fontStyle ?? 0,
    diffMark,
  };
}

/**
 * Sorts and merges decoration ranges so overlaps never double-emit.
 *
 * Returns fresh objects: callers hand in ranges they cache and re-use across
 * renders, so merging must never write through to an input range.
 */
function normalizeRanges(decorations: readonly DecorativeRange[]): DecorativeRange[] {
  if (decorations.length === 0) {
    return [];
  }
  const sorted = [...decorations].sort((a, b) => a.start - b.start);
  const merged: DecorativeRange[] = [{ ...sorted[0] }];
  for (const range of sorted.slice(1)) {
    const last = merged[merged.length - 1];
    if (range.start <= last.start + last.length) {
      const end = Math.max(range.start + range.length, last.start + last.length);
      last.length = end - last.start;
    } else {
      merged.push({ ...range });
    }
  }
  return merged;
}
