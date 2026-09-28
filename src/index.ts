/**
 * react-native-diff — pure core (phase 1).
 *
 * Diff model, hand-rolled patch parser, and full-file diffing entry point.
 * No react-native imports in this layer; it is unit-testable in any JS
 * environment (see GUIDE §3).
 */

export type {
  ChangeBlock,
  ContextBlock,
  DiffFile,
  DiffFileType,
  FileContents,
  Hunk,
  HunkBlock,
  HunkLineType,
  ParsedPatch,
  ParsePatchOptions,
  RenderedLineType,
} from "./model";
export { composeCacheKey, LruCache } from "./cache";
export { cleanLastNewline, splitFileContents, splitWithNewlines, trimLineEnd } from "./lines";
export { parseDiffFromFile } from "./from-content";
export type { ParseDiffFromFileOptions } from "./from-content";
export {
  parsePatch,
  parsePatchFiles,
  processFile,
  processPatch,
  getHunkSideStartBoundary,
  getHunkSideEndBoundary,
} from "./parse-patch";
export type { ParsePatchFilesOptions, ProcessFileOptions } from "./parse-patch";
export { realignChangeContentBySimilarity } from "./parse-patch-realign";
export { computeLineDiffDecorations, pushOrJoinSpan } from "./word-diff";
export type {
  ComputeLineDiffDecorationsOptions,
  DecorativeRange,
  LineDiffDecoration,
  LineDiffType,
} from "./word-diff";
export { computeDiffRows } from "./rows";
export type {
  ComputeDiffRowsOptions,
  DiffExpansionRow,
  DiffLineRow,
  DiffRow,
  DiffSeparatorRow,
  HunkExpansionRegion,
  LineCell,
} from "./rows";
export { intersectDecorationsWithTokens } from "./segments";
export type { TokenLike, TokenSegment } from "./segments";
export {
  EXTENSION_TO_LANGUAGE,
  getFiletypeFromFileName,
  isPlainLanguage,
  resolveDiffLanguages,
} from "./language";
export type { DiffLanguages, DiffLanguageSource } from "./language";
export {
  darkDiffTheme,
  lightDiffTheme,
  mergeDiffThemes,
  resolveChromeTheme,
  resolveScheme,
} from "./themes";
export type {
  DiffScheme,
  DiffTheme,
  DiffThemeColors,
  DiffThemeTypography,
  ProvidedDiffTheme,
  ResolveChromeThemeOptions,
} from "./themes";
export {
  collapseAllRegions,
  expandRegion,
  fullyExpandRegion,
  DEFAULT_EXPAND_STEP,
} from "./expansion";
export type { ExpansionDirection } from "./expansion";
export {
  containsLine,
  extendSelection,
  isCellSelected,
  isRowSelected,
  normalizeSelection,
  selectedSideOfCell,
} from "./selection";
export type { LineSelection, SelectionSide } from "./selection";
export {
  annotationKey,
  annotationsForRow,
  fileLevelAnnotations,
  indexAnnotations,
} from "./annotations";
export type { AnnotationIndex, AnnotationSide, DiffLineAnnotation } from "./annotations";
export {
  annotationBlockHeight,
  computeRowLayout,
  DEFAULT_ROW_METRICS,
  fixedRowSize,
  rowHeightFor,
} from "./render/layout";
export type { RowLayout, RowMetrics } from "./render/layout";
export { computeViewportWindow, viewportWindowFromIndexes } from "./render/window";
export type { ViewportWindow } from "./render/window";
