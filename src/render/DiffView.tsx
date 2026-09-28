import { useCallback, useMemo, useState, type ReactElement, type ReactNode } from "react";
import { ScrollView, useColorScheme, View } from "react-native";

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
import { DiffFlatList } from "./DiffFlatList";
import { computeRowLayout, DEFAULT_ROW_METRICS, type RowMetrics } from "./layout";
import type { ViewportWindow } from "./window";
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
  /**
   * FlatList virtualization: `false` forces ScrollView; `'auto'` (default)
   * virtualizes when `rows.length > virtualizeThreshold`.
   */
  virtualize?: boolean | "auto";
  /** Row count above which `'auto'` virtualizes (default 500). */
  virtualizeThreshold?: number;
  /** Line row height; defaults to the theme's `codeLineHeight` (20). */
  rowHeight?: number;
  /** Separator row height; defaults to 28. */
  hunkHeight?: number;
  /** Estimated pixel height per line annotation; defaults to 20. */
  annotationHeight?: number;
  /** Extra pixels for the no-EOF marker; defaults to 16. */
  noEofHeight?: number;
  /** Tokenization window margin in rows (default 40). */
  windowMargin?: number;
  initialNumToRender?: number;
  windowSize?: number;
  maxToRenderPerBatch?: number;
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
 * Orchestrates a diff's render list (GUIDE §11.1, §13, §14). Resolves the
 * theme + scheme, memoizes rows (with expansion state), tokenizes per side
 * (windowed when virtualized), and renders via ScrollView (small) or FlatList
 * (large, `getItemLayout` from per-row prefix sums).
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
  virtualize = "auto",
  virtualizeThreshold = 500,
  rowHeight,
  hunkHeight,
  annotationHeight,
  noEofHeight,
  windowMargin = 40,
  initialNumToRender = 24,
  windowSize = 5,
  maxToRenderPerBatch = 32,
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

  const shouldVirtualize = virtualize !== false && rowCount > virtualizeThreshold;
  const [window, setWindow] = useState<ViewportWindow>(() => ({
    start: 0,
    end: Math.min(initialNumToRender, rowCount),
  }));

  // Tokenize each side from line 0 through the window end. Tokenizing a window
  // in isolation starts mid-construct (a template literal or block comment that
  // opened above), so Shiki loses multi-line grammar state and colors the rest
  // of the window wrongly. Prefixing with the file start keeps grammar state
  // intact while still leaving the unseen tail untokenized.
  const tokenizeRows = useMemo(() => {
    if (!shouldVirtualize) {
      return rows;
    }
    return rows.slice(0, window.end);
  }, [shouldVirtualize, rows, window.end]);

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
  // Line height comes from the theme unless the caller overrides the metric, so
  // the reserved item height and the rendered text height stay in step.
  const metrics = useMemo<RowMetrics>(
    () => ({
      rowHeight: rowHeight ?? chromeTheme.typography.codeLineHeight,
      hunkHeight: hunkHeight ?? DEFAULT_ROW_METRICS.hunkHeight,
      annotationHeight: annotationHeight ?? DEFAULT_ROW_METRICS.annotationHeight,
      noEofHeight: noEofHeight ?? DEFAULT_ROW_METRICS.noEofHeight,
    }),
    [rowHeight, hunkHeight, annotationHeight, noEofHeight, chromeTheme],
  );
  const layout = useMemo(
    () =>
      computeRowLayout(rows, metrics, (row) =>
        row.kind === "line" ? annotationIndex.forRow(row).length * metrics.annotationHeight : 0,
      ),
    [rows, metrics, annotationIndex],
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
  const topAnnotations = file != null ? fileLevelAnnotations(fileAnns) : [];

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
    (row: DiffRowModel, key: React.Key): ReactNode => {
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
            key={key}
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
        return (
          <View key={key}>
            {renderHunkHeader != null ? renderHunkHeader(row, fallback) : fallback}
          </View>
        );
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
      lineSelection.selection,
      onChangePress,
      renderHunkHeader,
    ],
  );

  const header: ReactElement = (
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
  );

  if (shouldVirtualize) {
    return (
      <DiffFlatList
        rows={rows}
        layout={layout}
        renderRow={(row, index) => renderRow(row, index)}
        windowMargin={windowMargin}
        onWindowChange={setWindow}
        initialNumToRender={initialNumToRender}
        windowSize={windowSize}
        maxToRenderPerBatch={maxToRenderPerBatch}
        ListHeaderComponent={header}
      />
    );
  }

  return (
    <ScrollView horizontal={false} style={styles.scroll}>
      {header}
      {rows.map((row, index) => renderRow(row, index))}
    </ScrollView>
  );
}

const styles = {
  scroll: { flex: 1 } as const,
};
