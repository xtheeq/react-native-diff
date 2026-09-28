import { useCallback, useMemo, useState, type ReactElement, type ReactNode } from "react";
import { useColorScheme, View, type StyleProp, type ViewStyle } from "react-native";
import type { LegendListRef } from "@legendapp/list/react-native";

import {
  fileLevelAnnotations,
  indexAnnotations,
  annotationKey,
  type DiffLineAnnotation,
} from "../annotations";
import { expandRegion, type ExpansionDirection } from "../expansion";
import type { DiffFile } from "../model";
import { isPlainLanguage, resolveDiffLanguages } from "../language";
import type { DiffRow as DiffRowModel, HunkExpansionRegion } from "../rows";
import { resolveChromeTheme, resolveScheme, type DeepPartial, type DiffTheme } from "../themes";
import type { LineSelection } from "../selection";
import { useOptionalDiffTheme, type DiffScheme } from "../theme";
import type { LineDiffType } from "../word-diff";
import { useDiffModel, useDiffRows } from "./hooks";
import { useSideSegments } from "./useSideSegments";
import { useLineSelection } from "./useLineSelection";
import { DiffRow } from "./DiffRow";
import { DiffSeparatorRow } from "./DiffSeparatorRow";
import { DiffLegendList } from "./DiffLegendList";
import { DEFAULT_ROW_METRICS, type RowMetrics } from "./layout";
import {
  advanceListWindow,
  DEFAULT_INITIAL_WINDOW_ROWS,
  DEFAULT_TOKEN_WINDOW_STEP,
  type DiffListConfig,
  type ListWindow,
} from "./legend-list";
import { plainTextSegments } from "./tokenize-pipeline";
import { isLineRow } from "./logic";

export type { DiffScheme };

export interface DiffViewProps {
  /** A parsed `DiffFile` or a raw patch/diff string (parsed + cached). */
  diff: DiffFile | string;
  /** Render style. Defaults to `'unified'`. */
  diffStyle?: "unified" | "split";
  /** Show all unchanged context. Defaults to true. */
  expandUnchanged?: boolean;
  /**
   * Controlled expansion state (hunk gaps revealed). When omitted, DiffView
   * keeps internal state and reports changes via `onExpandChange`.
   */
  expandedRegions?: Map<number, HunkExpansionRegion>;
  onExpandChange?: (regions: Map<number, HunkExpansionRegion>) => void;
  /** Chrome color/typography overrides over the built-in pair (GUIDE §12). */
  theme?: DeepPartial<DiffTheme>;
  /**
   * Scheme resolution; `'system'` follows `useColorScheme`. Defaults to the
   * nearest `DiffThemeProvider`'s scheme, then `'system'`.
   */
  scheme?: DiffScheme;
  /** Explicit language override (skips filename inference). */
  languageOverride?: string;
  /** Shiki theme name used for syntax token colors. Defaults to a
   * scheme-matched `github-*` name; the host's provider must load it. */
  syntaxTheme?: string;
  maxLineDiffLength?: number;
  lineDiffType?: LineDiffType;
  tokenizeMaxLineLength?: number;
  /** Whole-side tokenization budget (plain fallback past this many chars). */
  tokenizeMaxLength?: number;
  /** Wrap long lines (true) or clip to one line (false). Defaults to true. */
  wrapLines?: boolean;
  showLineNumbers?: boolean;
  /** Enable line selection gestures (tap = select line, long-press = extend). */
  selectable?: boolean;
  /** Controlled selection; when omitted, internal state is used. */
  selection?: LineSelection | null;
  onSelectionChange?: (selection: LineSelection | null) => void;
  /** Line annotations rendered beneath their rows (GUIDE §13). */
  annotations?: DiffLineAnnotation[];
  onChangePress?: (row: DiffRowModel) => void;
  /** Line row height; defaults to the theme's `codeLineHeight` (20). */
  rowHeight?: number;
  /** Separator row height; defaults to 28. */
  hunkHeight?: number;
  /** Extra pixels for the no-EOF marker; defaults to 16. */
  noEofHeight?: number;
  /** Pixels rendered beyond the viewport before content is needed; defaults to 250. */
  drawDistance?: number;
  /** Size assumed for a row before it is measured; defaults to the line height. */
  estimatedItemSize?: number;
  /** Reuse row components across indexes; defaults to true. */
  recycleItems?: boolean;
  /**
   * Anchor visible rows while the diff re-lays out (hunk expansion, resizes).
   * Defaults to `{ data: true }`; pass `false` to let content shift.
   */
  maintainVisibleContentPosition?: DiffListConfig["maintainVisibleContentPosition"];
  /**
   * Identity of the dataset behind the rows. Set it when `diff` starts
   * describing a different file so the list resets its caches; leave it stable
   * while the same file updates so scroll position can be preserved.
   */
  datasetKey?: string | number;
  /** Rows tokenized before the list reports its viewport; defaults to 50. */
  initialWindowRows?: number;
  /** Rows the viewport must move before extending the tokenization prefix. */
  tokenWindowStep?: number;
  /** Style for the list container; defaults to `{ flex: 1 }`. */
  listStyle?: StyleProp<ViewStyle>;
  /** Ref to the underlying list, for `scrollToIndex` and friends. */
  listRef?: React.Ref<LegendListRef>;
  renderHunkHeader?: (
    row: Extract<DiffRowModel, { kind: "separator" }>,
    fallback: ReactNode,
  ) => ReactNode;
  renderFileHeader?: (file: DiffFile) => ReactNode;
}

const DEFAULT_SYNTAX_THEME = { light: "github-light", dark: "github-dark" } as const;

/** Stable identity for the absent-annotations case (memo-friendly). */
const EMPTY_ANNOTATIONS: DiffLineAnnotation[] = [];

/**
 * Orchestrates a diff's render list (GUIDE §11.1, §13, §14).
 *
 * Resolves the theme + scheme, memoizes rows (with expansion state), tokenizes
 * each side as a prefix, and renders through Legend List — which measures rows,
 * so no layout math lives here. Everything the rows render with travels through
 * `extraData`, because the list reuses row containers and our row objects are
 * stable across renders.
 */
export function DiffView({
  diff,
  diffStyle = "unified",
  expandUnchanged = true,
  expandedRegions,
  onExpandChange,
  theme,
  scheme,
  languageOverride,
  syntaxTheme,
  maxLineDiffLength,
  lineDiffType,
  tokenizeMaxLineLength,
  tokenizeMaxLength,
  wrapLines = true,
  showLineNumbers = true,
  selectable,
  selection,
  onSelectionChange,
  annotations,
  onChangePress,
  rowHeight,
  hunkHeight,
  noEofHeight,
  drawDistance,
  estimatedItemSize,
  recycleItems,
  maintainVisibleContentPosition,
  datasetKey,
  initialWindowRows = DEFAULT_INITIAL_WINDOW_ROWS,
  tokenWindowStep = DEFAULT_TOKEN_WINDOW_STEP,
  listStyle,
  listRef,
  renderHunkHeader,
  renderFileHeader,
}: DiffViewProps) {
  const file = useDiffModel(diff);

  const [internalRegions, setInternalRegions] = useState<Map<number, HunkExpansionRegion>>(
    () => new Map(),
  );
  const regions = expandedRegions !== undefined ? expandedRegions : internalRegions;

  const rows = useDiffRows(file, {
    diffStyle,
    expandUnchanged,
    expandedRegions: regions,
  });
  const rowCount = rows.length;

  const lineSelection = useLineSelection({
    selection,
    onSelectionChange,
  });

  const providedTheme = useOptionalDiffTheme();
  const systemScheme = useColorScheme() === "dark" ? "dark" : "light";
  const resolvedScheme = resolveScheme(scheme ?? providedTheme?.scheme ?? "system", systemScheme);
  // View props win; otherwise a DiffThemeProvider themes every diff beneath it.
  const chromeTheme = useMemo(
    () => resolveChromeTheme({ resolvedScheme, theme, provided: providedTheme }),
    [providedTheme, resolvedScheme, theme],
  );
  const shikiTheme = syntaxTheme ?? DEFAULT_SYNTAX_THEME[resolvedScheme];

  const languages = useMemo(
    () => resolveDiffLanguages(file ?? { name: "" }, languageOverride),
    [file, languageOverride],
  );
  const plain =
    file == null ||
    shikiTheme === "none" ||
    (isPlainLanguage(languages.deletions) && isPlainLanguage(languages.additions));

  // The list reports its viewport; we keep the tokenization prefix.
  const [window, setWindow] = useState<ListWindow>(() => ({
    start: 0,
    end: Math.min(initialWindowRows, rowCount),
  }));
  const handleWindowChange = useCallback(
    (next: ListWindow) => setWindow((current) => advanceListWindow(current, next, tokenWindowStep)),
    [tokenWindowStep],
  );

  // Tokenize each side from line 0 through the window end. Tokenizing a window
  // in isolation starts mid-construct (a template literal or block comment that
  // opened above), so Shiki loses multi-line grammar state and colors the rest
  // of the window wrongly. Prefixing with the file start keeps grammar state
  // intact while still leaving the unseen tail untokenized.
  const tokenizeRows = useMemo(
    () => (window.end >= rowCount ? rows : rows.slice(0, window.end)),
    [rows, rowCount, window.end],
  );

  const segments = useSideSegments(plain ? undefined : file, tokenizeRows, {
    deletionsLang: languages.deletions,
    additionsLang: languages.additions,
    theme: shikiTheme,
    lineDiffType,
    maxLineDiffLength,
    tokenizeMaxLineLength,
    tokenizeMaxLength,
  });

  const fileAnns = annotations ?? EMPTY_ANNOTATIONS;
  // Row lookup is O(1); the index is built once per annotation-set identity.
  const annotationIndex = useMemo(() => indexAnnotations(fileAnns), [fileAnns]);
  const annotationCountFor = useCallback(
    (row: DiffRowModel) => (row.kind === "line" ? annotationIndex.forRow(row).length : 0),
    [annotationIndex],
  );

  // Line height comes from the theme unless the caller overrides the metric, so
  // the size we hand the list and the rendered text height stay in step.
  const metrics = useMemo<RowMetrics>(
    () => ({
      rowHeight: rowHeight ?? chromeTheme.typography.codeLineHeight,
      hunkHeight: hunkHeight ?? DEFAULT_ROW_METRICS.hunkHeight,
      noEofHeight: noEofHeight ?? DEFAULT_ROW_METRICS.noEofHeight,
    }),
    [rowHeight, hunkHeight, noEofHeight, chromeTheme],
  );

  const listConfig = useMemo<DiffListConfig>(
    () => ({
      metrics,
      annotationCount: annotationCountFor,
      estimatedItemSize,
      drawDistance,
      recycleItems,
      maintainVisibleContentPosition,
      datasetKey,
    }),
    [
      metrics,
      annotationCountFor,
      estimatedItemSize,
      drawDistance,
      recycleItems,
      maintainVisibleContentPosition,
      datasetKey,
    ],
  );

  // The list re-renders a row only when `[itemKey, data, extraData]` changes.
  // `data` (the rows) is stable across unrelated renders, so every input the row
  // renderer reads has to travel through this token — otherwise a recycled row
  // keeps rendering the old segments, selection, theme or size.
  const listExtraData = useMemo(
    () => ({
      file,
      segments,
      lineSelection,
      theme: chromeTheme,
      annotations: annotationIndex,
      metrics,
      diffStyle,
      showLineNumbers,
      wrapLines,
      isSelectable: selectable === true,
      onChangePress,
      renderHunkHeader,
    }),
    [
      file,
      segments,
      lineSelection,
      chromeTheme,
      annotationIndex,
      metrics,
      diffStyle,
      showLineNumbers,
      wrapLines,
      selectable,
      onChangePress,
      renderHunkHeader,
    ],
  );

  const handleExpand = (
    row: Extract<DiffRowModel, { kind: "separator" }>,
    direction: ExpansionDirection,
  ) => {
    const next = expandRegion(regions, row.hunkIndex, direction);
    if (expandedRegions === undefined) {
      setInternalRegions(next);
    }
    onExpandChange?.(next);
  };

  const isSelectable = selectable === true;
  // Memoized so the list props below keep their identity: `buildDiffListProps`
  // rebuilds every callback it returns, and the list caches resolved row sizes
  // against those identities.
  const topAnnotations = useMemo(
    () => (file == null ? [] : fileLevelAnnotations(fileAnns)),
    [file, fileAnns],
  );

  const rowSegments = useCallback(
    (side: "deletions" | "additions", lineIndex: number | undefined) => {
      if (lineIndex == null) {
        return undefined;
      }
      const map = side === "deletions" ? segments.deletions : segments.additions;
      const found = map.get(lineIndex);
      if (found != null) {
        return found;
      }
      if (file == null) {
        return undefined;
      }
      const lines = side === "deletions" ? file.deletionLines : file.additionLines;
      return plainTextSegments(lines[lineIndex] ?? "");
    },
    [segments, file],
  );

  const renderRow = useCallback(
    (row: DiffRowModel): ReactNode => {
      if (isLineRow(row)) {
        const rowAnnotations = file != null ? annotationIndex.forRow(row) : [];
        const annotationNode =
          rowAnnotations.length > 0 && file != null ? (
            <>
              {rowAnnotations.map((annotation, position) => (
                <View key={annotationKey(annotation, position)}>
                  {annotation.render?.({
                    file,
                    side: annotation.side,
                    lineNumber: annotation.lineNumber,
                    metadata: annotation.metadata,
                  })}
                </View>
              ))}
            </>
          ) : undefined;

        return (
          <DiffRow
            row={row}
            diffStyle={diffStyle}
            theme={chromeTheme}
            metrics={metrics}
            segments={rowSegments(
              row.deletion != null ? "deletions" : "additions",
              row.deletion?.lineIndex ?? row.addition?.lineIndex,
            )}
            deletionSegments={rowSegments("deletions", row.deletion?.lineIndex)}
            additionSegments={rowSegments("additions", row.addition?.lineIndex)}
            showLineNumbers={showLineNumbers}
            wrapLines={wrapLines}
            selection={isSelectable ? lineSelection.selection : undefined}
            onSelectCell={
              isSelectable ? (cell, mode) => lineSelection.selectCell(cell, mode) : undefined
            }
            onPress={onChangePress}
            annotations={annotationNode}
          />
        );
      }
      if (row.kind === "separator") {
        const fallback = (
          <DiffSeparatorRow
            row={row}
            theme={chromeTheme}
            metrics={metrics}
            onExpand={handleExpand}
          />
        );
        return renderHunkHeader != null ? renderHunkHeader(row, fallback) : fallback;
      }
      return null;
    },
    [
      file,
      annotationIndex,
      metrics,
      diffStyle,
      chromeTheme,
      rowSegments,
      showLineNumbers,
      wrapLines,
      isSelectable,
      lineSelection,
      onChangePress,
      renderHunkHeader,
    ],
  );

  const header = useMemo<ReactElement>(
    () => (
      <>
        {renderFileHeader != null && file != null ? renderFileHeader(file) : null}
        {file != null && topAnnotations.length > 0
          ? topAnnotations.map((annotation, index) => (
              <View key={annotationKey(annotation, index)}>
                {annotation.render?.({
                  file,
                  side: annotation.side,
                  lineNumber: annotation.lineNumber,
                  metadata: annotation.metadata,
                })}
              </View>
            ))
          : null}
      </>
    ),
    [file, renderFileHeader, topAnnotations],
  );

  return (
    <DiffLegendList
      ref={listRef}
      rows={rows}
      renderRow={renderRow}
      onWindowChange={handleWindowChange}
      extraData={listExtraData}
      config={listConfig}
      ListHeaderComponent={header}
      style={listStyle}
    />
  );
}
