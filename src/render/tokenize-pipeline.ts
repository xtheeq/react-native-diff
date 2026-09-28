/**
 * Tokenization pipeline for a diff side (GUIDE §2.5, §10.4, §14).
 *
 * Per side, the given lines are joined into their original multi-line form and
 * tokenized **once** (batching the cost and preserving Shiki's multi-line
 * grammar state), then the resulting per-line tokens are sliced back to source
 * line indexes and intersected with word/char decoration ranges.
 *
 * Callers pass a **prefix** — rows from the file start through the visible row
 * window, not the window itself: a slice that begins mid-construct (template
 * literal, block comment) has no grammar state to start from.
 *
 * Guards:
 * - Lines longer than `tokenizeMaxLineLength` render as plain text (fast).
 * - Changed lines longer than `maxLineDiffLength` skip word decorations.
 * - `lineDiffType: 'none'` skips decorations wholesale.
 */

import { cleanLastNewline } from "../lines";
import { intersectDecorationsWithTokens, type TokenLike, type TokenSegment } from "../segments";
import { computeLineDiffDecorations, type DecorativeRange, type LineDiffType } from "../word-diff";

/** Tokenize signature matching `HighlighterManager.tokenizeLine`. */
export type TokenizeFn = (code: string, lang: string, theme: string) => readonly TokenLike[][];

export interface SideRenderConfig {
  lang: string;
  theme: string;
  lineDiffType?: LineDiffType;
  maxLineDiffLength?: number;
  tokenizeMaxLineLength?: number;
  /** Whole-side budget: past this many chars the entire side renders plain. */
  tokenizeMaxLength?: number;
}

export interface RenderedLine {
  /** Index into the side's `deletionLines`/`additionLines` array. */
  sourceIndex: number;
  /** Renderable segments (color/fontStyle + optional diff mark). */
  segments: TokenSegment[];
}

const DEFAULT_TOKENIZE_MAX_LINE_LENGTH = 1000;
const DEFAULT_MAX_LINE_DIFF_LENGTH = 1000;
const DEFAULT_TOKENIZE_MAX_LENGTH = 100_000;

/** True once a side's total characters pass the budget (stops early). */
function exceedsTokenizeBudget(lines: readonly string[], budget: number): boolean {
  let total = 0;
  for (const line of lines) {
    total += line.length;
    if (total > budget) {
      return true;
    }
  }
  return false;
}

/**
 * Renders one line as a single plain (no mark) segment.
 *
 * The line's trailing newline is stripped: tokenized lines never carry it
 * (Shiki drops the terminator), so keeping it here would render an extra line
 * break and make the row taller than the layout math predicts.
 */
export function plainTextSegments(text: string): TokenSegment[] {
  return [{ text: cleanLastNewline(text), color: undefined, fontStyle: 0, diffMark: null }];
}

/**
 * Tokenizes a set of side lines as one batch and slices the result back to
 * per-source-line segments.
 *
 * @param sourceLines The side's full `additionLines`/`deletionLines` array.
 * @param indexes The source line indexes to render, in order.
 * @param tokenize The highlighter's line-tokenize function.
 * @param config Guards + language/theme.
 * @param diffMark Mark applied to decorated segments (`removed` for the
 *   deletion side, `added` for the addition side).
 * @param decorationsFor Optional per-source-line decorative ranges (word marks).
 */
export function tokenizeSideLines(
  sourceLines: readonly string[],
  indexes: readonly number[],
  tokenize: TokenizeFn,
  config: SideRenderConfig,
  diffMark: "added" | "removed" | undefined,
  decorationsFor?: (sourceIndex: number) => DecorativeRange[] | undefined,
): RenderedLine[] {
  const { lang, theme, tokenizeMaxLineLength = DEFAULT_TOKENIZE_MAX_LINE_LENGTH } = config;
  const lineDiffType = config.lineDiffType ?? "word-alt";
  const maxLineDiffLength = config.maxLineDiffLength ?? DEFAULT_MAX_LINE_DIFF_LENGTH;

  // Partition: over-long lines render plain; the rest are batched.
  const batchSlots = new Map<number, number>(); // sourceIndex -> batch slot
  const texts: string[] = [];
  const batchIndexes: number[] = []; // source index per batch slot
  const plain = new Map<number, TokenSegment[]>();
  for (const index of indexes) {
    const text = sourceLines[index] ?? "";
    if (text.length > tokenizeMaxLineLength) {
      plain.set(index, plainTextSegments(text));
    } else {
      batchSlots.set(index, texts.length);
      texts.push(text);
      batchIndexes.push(index);
    }
  }

  // The budget is a property of the *side*, not of this batch. Deciding per
  // batch would make a large diff flip to plain text as the tokenization prefix
  // grows - and since the prefix never shrinks, it would never recover, with
  // highlighting depending on how far the user had scrolled. Deciding per side
  // is stable and matches the reference's whole-diff `isDiffMassive` guard.
  if (exceedsTokenizeBudget(sourceLines, config.tokenizeMaxLength ?? DEFAULT_TOKENIZE_MAX_LENGTH)) {
    // Massive side: degrade to plain text entirely (availability > perfection).
    return indexes.map((index) => ({
      sourceIndex: index,
      segments: plainTextSegments(sourceLines[index] ?? ""),
    }));
  }

  // Tokenize the batch (whole-side grammar state preserved).
  let tokenLines: readonly TokenLike[][] = [];
  if (texts.length > 0) {
    tokenLines = tokenize(texts.join(""), lang, theme);
  }
  const batched = toBatchedSegments(
    texts,
    batchIndexes,
    tokenLines,
    decorationsFor,
    diffMark,
    lineDiffType,
    maxLineDiffLength,
  );

  const results: RenderedLine[] = [];
  for (const index of indexes) {
    const plainSegments = plain.get(index);
    if (plainSegments != null) {
      results.push({ sourceIndex: index, segments: plainSegments });
      continue;
    }
    const slot = batchSlots.get(index);
    results.push({
      sourceIndex: index,
      segments: slot != null ? batched[slot] : plainTextSegments(sourceLines[index] ?? ""),
    });
  }

  return results;
}

/**
 * Splits the batched token output into per-source-line segment arrays.
 * Shiki may emit an extra trailing empty line when the synthetic text ends in
 * a newline; the extra row is dropped so slots stay aligned.
 */
function toBatchedSegments(
  texts: readonly string[],
  sourceIndexes: readonly number[],
  tokenLines: readonly TokenLike[][],
  decorationsFor: ((sourceIndex: number) => DecorativeRange[] | undefined) | undefined,
  diffMark: "added" | "removed" | undefined,
  lineDiffType: LineDiffType,
  maxLineDiffLength: number,
): TokenSegment[][] {
  const trimmed = tokenLines.length > texts.length ? tokenLines.slice(0, texts.length) : tokenLines;
  return texts.map((text, slot) => {
    const tokens = trimmed[slot] ?? [];
    return toSegments(
      text,
      tokens,
      diffMark,
      lineDiffType,
      maxLineDiffLength,
      decorationsFor?.(sourceIndexes[slot]),
    );
  });
}

function toSegments(
  text: string,
  tokens: readonly TokenLike[],
  diffMark: "added" | "removed" | undefined,
  lineDiffType: LineDiffType,
  maxLineDiffLength: number,
  decorations: DecorativeRange[] | undefined,
): TokenSegment[] {
  const base = (mark: TokenSegment["diffMark"]): TokenSegment[] =>
    tokens.map((token) => ({
      text: token.content,
      color: token.color,
      fontStyle: token.fontStyle ?? 0,
      diffMark: mark,
    }));

  if (tokens.length === 0) {
    return plainTextSegments(text);
  }
  if (decorations == null || decorations.length === 0 || lineDiffType === "none") {
    return base(null);
  }
  if (text.length > maxLineDiffLength) {
    // Word marks skipped for very long lines; tokens still render.
    return base(null);
  }
  return intersectDecorationsWithTokens(tokens, decorations, diffMark ?? "removed");
}

/**
 * Computes word/char decoration ranges for a changed (deletion, addition)
 * line pair, honoring the side's render guards.
 */
export function computeLineDecorations(
  deletionText: string,
  additionText: string,
  config: SideRenderConfig,
): {
  deletions: DecorativeRange[];
  additions: DecorativeRange[];
} | null {
  const lineDiffType = config.lineDiffType ?? "word-alt";
  return computeLineDiffDecorations(deletionText, additionText, {
    lineDiffType: lineDiffType === "none" ? "none" : lineDiffType,
    maxLineDiffLength: config.maxLineDiffLength ?? DEFAULT_MAX_LINE_DIFF_LENGTH,
  });
}
