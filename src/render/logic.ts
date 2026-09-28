/**
 * Pure rendering decisions for diff rows (GUIDE §11).
 *
 * These functions own every visual decision so the RN components stay thin
 * (guide principle 1: match pure logic to the view), and are unit-tested
 * without react-native.
 */

import type { RenderedLineType } from "../model";
import type { DiffLineRow, DiffRow, LineCell } from "../rows";
import type { DiffTheme } from "../themes";
import type { TokenSegment } from "../segments";

/** Background for a row/column of the given rendered type. */
export function rowBackgroundColor(lineType: RenderedLineType, theme: DiffTheme): string {
  switch (lineType) {
    case "change-deletion":
      return theme.colors.deletionBg;
    case "change-addition":
      return theme.colors.additionBg;
    case "context-expanded":
      return theme.colors.contextBg;
    default:
      return theme.colors.contextBg;
  }
}

/**
 * Foreground tint for a row/column. `undefined` means "inherit the default
 * code color" (token colors come from the Shiki theme, never overridden).
 */
export function rowForegroundColor(
  lineType: RenderedLineType,
  theme: DiffTheme,
): string | undefined {
  switch (lineType) {
    case "change-deletion":
      return theme.colors.deletionFg;
    case "change-addition":
      return theme.colors.additionFg;
    default:
      return undefined;
  }
}

/** The `+`/`-`/space sign for a unified row. */
export function unifiedSign(lineType: RenderedLineType): "+" | "-" | " " {
  switch (lineType) {
    case "change-addition":
      return "+";
    case "change-deletion":
      return "-";
    default:
      return " ";
  }
}

/** The per-column sign for a split row. */
export function cellSign(cell: LineCell): "+" | "-" | " " {
  if (cell.lineType === "change-addition") {
    return "+";
  }
  if (cell.lineType === "change-deletion") {
    return "-";
  }
  return " ";
}

export interface GutterNumbers {
  old?: number;
  new?: number;
}

/** Old/new gutter numbers for a row. */
export function gutterNumbers(row: DiffLineRow): GutterNumbers {
  return {
    old: row.deletion?.lineNumber,
    new: row.addition?.lineNumber,
  };
}

/** True when the row's text has no trailing newline at end of file. */
export function hasNoEofMarker(row: DiffLineRow): boolean {
  return (row.deletion?.noEOFCR ?? false) || (row.addition?.noEOFCR ?? false);
}

/** Background tint for an added/removed word mark. */
export function wordMarkColor(diffMark: "added" | "removed", theme: DiffTheme): string {
  return diffMark === "added" ? theme.colors.addedWordBg : theme.colors.removedWordBg;
}

/** Accessibility label for a line row (GUIDE §11.2). */
export function lineAccessibilityLabel(row: DiffLineRow, text: string): string {
  const number = row.deletion?.lineNumber ?? row.addition?.lineNumber ?? 0;
  return `line ${number}: ${row.lineType} ${text}`;
}

/**
 * Expands tabs to spaces for rendering. React Native's `<Text>` has no
 * `tab-size`, so tabs would otherwise collapse to a single character and break
 * code alignment; word marks and token colors are unaffected because expansion
 * happens per segment after they are applied.
 */
export function expandTabs(text: string, tabSize: number): string {
  if (tabSize <= 0 || !text.includes("\t")) {
    return text;
  }
  return text.replace(/\t/g, " ".repeat(tabSize));
}

/** Joins segments into their visible text (trailing newline trimmed). */
export function segmentsText(segments: readonly TokenSegment[]): string {
  let text = "";
  for (const segment of segments) {
    text += segment.text;
  }
  return text.endsWith("\n") ? text.slice(0, -1) : text;
}

/** Whether a row is a line row (type guard for components). */
export function isLineRow(row: DiffRow): row is DiffLineRow {
  return row.kind === "line";
}
