import { useMemo, useState, type ReactNode } from "react";
import { ScrollView, useColorScheme, View } from "react-native";

import {
  fileLevelAnnotations,
  annotationsForRow,
  annotationKey,
  type DiffLineAnnotation,
} from "../annotations";
import { expandRegion, type ExpansionDirection } from "../expansion";
import type { DiffFile } from "../model";
import { getFiletypeFromFileName, isPlainLanguage } from "../language";
import type { DiffRow as DiffRowModel, HunkExpansionRegion } from "../rows";
import {
  darkDiffTheme,
  lightDiffTheme,
  mergeDiffThemes,
  type DeepPartial,
  type DiffTheme,
} from "../themes";
import type { LineSelection } from "../selection";
import type { LineDiffType } from "../word-diff";
import { useDiffModel, useDiffRows } from "./hooks";
import { useSideSegments } from "./useSideSegments";
import { useLineSelection } from "./useLineSelection";
import { DiffRow } from "./DiffRow";
import { DiffSeparatorRow } from "./DiffSeparatorRow";
import { isLineRow } from "./logic";

export type DiffScheme = "light" | "dark" | "system";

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
  /** Scheme resolution; `'system'` follows `useColorScheme`. */
  scheme?: DiffScheme;
  /** Explicit language override (skips filename inference). */
  languageOverride?: string;
  /** Shiki theme name used for syntax token colors. Defaults to a
   * scheme-matched `github-*` name; the host's provider must load it. */
  syntaxTheme?: string;
  maxLineDiffLength?: number;
  lineDiffType?: LineDiffType;
  tokenizeMaxLineLength?: number;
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
  /** Reserved for FlatList virtualization (v0.4). */
  virtualize?: boolean;
  /** Fixed row height for virtualization bookkeeping (v0.4). */
  rowHeight?: number;
  renderHunkHeader?: (
    row: Extract<DiffRowModel, { kind: "separator" }>,
    fallback: ReactNode,
  ) => ReactNode;
  renderFileHeader?: (file: DiffFile) => ReactNode;
}

const DEFAULT_SYNTAX_THEME = { light: "github-light", dark: "github-dark" } as const;

/**
 * Orchestrates a diff's render list (GUIDE §11.1, §13). Resolves the theme +
 * scheme, memoizes rows (with expansion state), batches side tokenization,
 * and drives selection + hunk-expansion interactivity.
 */
export function DiffView({
  diff,
  diffStyle = "unified",
  expandUnchanged = true,
  expandedRegions,
  onExpandChange,
  theme,
  scheme = "system",
  languageOverride,
  syntaxTheme,
  maxLineDiffLength,
  lineDiffType,
  tokenizeMaxLineLength,
  wrapLines = true,
  showLineNumbers = true,
  selectable,
  selection,
  onSelectionChange,
  annotations,
  onChangePress,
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

  const lineSelection = useLineSelection({
    selection,
    onSelectionChange,
  });

  const systemScheme = useColorScheme() ?? "light";
  const resolvedScheme =
    scheme === "system" ? (systemScheme === "dark" ? "dark" : "light") : scheme;
  const chromeTheme = useMemo(
    () => mergeDiffThemes(resolvedScheme === "dark" ? darkDiffTheme : lightDiffTheme, theme),
    [resolvedScheme, theme],
  );
  const shikiTheme = syntaxTheme ?? DEFAULT_SYNTAX_THEME[resolvedScheme];

  const lang = languageOverride ?? (file != null ? getFiletypeFromFileName(file.name) : "text");
  const plain = file == null || isPlainLanguage(lang) || shikiTheme === "none";

  const segments = useSideSegments(plain ? undefined : file, rows, {
    lang,
    theme: shikiTheme,
    lineDiffType,
    maxLineDiffLength,
    tokenizeMaxLineLength,
  });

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
  const fileAnns = annotations ?? [];
  const topAnnotations = file != null ? fileLevelAnnotations(fileAnns) : [];

  return (
    <ScrollView horizontal={false} style={styles.scroll}>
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
      {rows.map((row, index) => {
        if (isLineRow(row)) {
          const rowAnnotations = file != null ? annotationsForRow(row, fileAnns) : [];
          const annotationNode =
            rowAnnotations.length > 0 && file != null ? (
              <>
                {rowAnnotations.map((annotation, annotationIndex) => (
                  <View key={annotationKey(annotation, annotationIndex)}>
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
              key={index}
              row={row}
              diffStyle={diffStyle}
              theme={chromeTheme}
              segments={
                row.deletion != null
                  ? segments.deletions.get(row.deletion.lineIndex)
                  : segments.additions.get(row.addition?.lineIndex ?? -1)
              }
              deletionSegments={segments.deletions.get(row.deletion?.lineIndex ?? -1)}
              additionSegments={segments.additions.get(row.addition?.lineIndex ?? -1)}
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
            <DiffSeparatorRow row={row} theme={chromeTheme} onExpand={handleExpand} />
          );
          return (
            <View key={index}>
              {renderHunkHeader != null ? renderHunkHeader(row, fallback) : fallback}
            </View>
          );
        }
        return null;
      })}
    </ScrollView>
  );
}

const styles = {
  scroll: { flex: 1 } as const,
};
