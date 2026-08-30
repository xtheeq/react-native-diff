import { useMemo, type ReactNode } from "react";
import { ScrollView, useColorScheme, View } from "react-native";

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
import type { LineDiffType } from "../word-diff";
import { useDiffModel, useDiffRows } from "./hooks";
import { useSideSegments } from "./useSideSegments";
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
  /** User expansion slices for gapped hunks in collapse mode. */
  expandedRegions?: Map<number, HunkExpansionRegion>;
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
  onChangePress?: (row: DiffRowModel) => void;
  /** Reserved for selection support (v0.3). */
  onSelectionChange?: (selection: unknown) => void;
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
 * Orchestrates a diff's render list (GUIDE §11.1). Resolves the theme +
 * scheme itself, memoizes row computation, batches side tokenization, and
 * maps `DiffRow`s onto thin `DiffRow`/`DiffSeparatorRow` views.
 */
export function DiffView({
  diff,
  diffStyle = "unified",
  expandUnchanged = true,
  expandedRegions,
  theme,
  scheme = "system",
  languageOverride,
  syntaxTheme,
  maxLineDiffLength,
  lineDiffType,
  tokenizeMaxLineLength,
  wrapLines = true,
  showLineNumbers = true,
  onChangePress,
  renderHunkHeader,
  renderFileHeader,
}: DiffViewProps) {
  const file = useDiffModel(diff);
  const rows = useDiffRows(file, { diffStyle, expandUnchanged, expandedRegions });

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

  return (
    <ScrollView horizontal={false} style={styles.scroll}>
      {renderFileHeader != null && file != null ? renderFileHeader(file) : null}
      {rows.map((row, index) => {
        if (isLineRow(row)) {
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
              onPress={onChangePress}
            />
          );
        }
        if (row.kind === "separator") {
          const fallback = <DiffSeparatorRow row={row} theme={chromeTheme} />;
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
