import { useMemo } from "react";

import { useOptionalHighlighter } from "../highlighter/hooks";
import type { DiffFile } from "../model";
import type { DiffRow } from "../rows";
import type { TokenSegment } from "../segments";
import { collectSideIndexes, computeDecorationMaps, type SideRenderOptions } from "./rendering";
import { tokenizeSideLines, type SideRenderConfig } from "./tokenize-pipeline";

export interface UseSideSegmentsConfig extends SideRenderOptions {
  /** Shiki language id for the deletion (old) side. */
  deletionsLang: string;
  /** Shiki language id for the addition (new) side. */
  additionsLang: string;
  theme: string;
  tokenizeMaxLineLength?: number;
  tokenizeMaxLength?: number;
}

export interface SideSegments {
  deletions: Map<number, TokenSegment[]>;
  additions: Map<number, TokenSegment[]>;
}

const EMPTY = new Map<number, TokenSegment[]>();

/**
 * Batches tokenization per side over the rows it is given. Callers pass the rows
 * from the file start through the visible window: tokenizing a slice that begins
 * mid-construct (template literal, block comment) would break Shiki's multi-line
 * grammar state. When no highlighter is available (or tokenization throws), rows
 * degrade to plain text — availability over perfection (guide §3/#5).
 */
export function useSideSegments(
  file: DiffFile | undefined,
  rows: readonly DiffRow[],
  config: UseSideSegmentsConfig,
): SideSegments {
  const highlighter = useOptionalHighlighter();
  const { deletionsLang, additionsLang } = config;

  const renderConfig = useMemo<Omit<SideRenderConfig, "lang">>(
    () => ({
      theme: config.theme,
      lineDiffType: config.lineDiffType,
      maxLineDiffLength: config.maxLineDiffLength,
      tokenizeMaxLineLength: config.tokenizeMaxLineLength,
      tokenizeMaxLength: config.tokenizeMaxLength,
    }),
    [
      config.theme,
      config.lineDiffType,
      config.maxLineDiffLength,
      config.tokenizeMaxLineLength,
      config.tokenizeMaxLength,
    ],
  );

  const indexes = useMemo(
    () => (file == null ? { deletions: [], additions: [] } : collectSideIndexes(rows)),
    [file, rows],
  );

  const decorations = useMemo(
    () =>
      file == null
        ? { deletions: new Map<number, never>(), additions: new Map<number, never>() }
        : computeDecorationMaps(file, rows, config),
    [file, rows, config.lineDiffType, config.maxLineDiffLength],
  );

  const deletions = useMemo(() => {
    if (file == null || highlighter == null) {
      return EMPTY;
    }
    const map = new Map<number, TokenSegment[]>();
    const tokenize = (code: string, lang: string, theme: string) => {
      try {
        return highlighter.tokenize(code, lang, theme);
      } catch {
        return [];
      }
    };
    const rendered = tokenizeSideLines(
      file.deletionLines,
      indexes.deletions,
      tokenize,
      { ...renderConfig, lang: deletionsLang },
      "removed",
      (index) => decorations.deletions.get(index),
    );
    for (const line of rendered) {
      map.set(line.sourceIndex, line.segments);
    }
    return map;
  }, [highlighter, file, indexes.deletions, renderConfig, deletionsLang, decorations.deletions]);

  const additions = useMemo(() => {
    if (file == null || highlighter == null) {
      return EMPTY;
    }
    const map = new Map<number, TokenSegment[]>();
    const tokenize = (code: string, lang: string, theme: string) => {
      try {
        return highlighter.tokenize(code, lang, theme);
      } catch {
        return [];
      }
    };
    const rendered = tokenizeSideLines(
      file.additionLines,
      indexes.additions,
      tokenize,
      { ...renderConfig, lang: additionsLang },
      "added",
      (index) => decorations.additions.get(index),
    );
    for (const line of rendered) {
      map.set(line.sourceIndex, line.segments);
    }
    return map;
  }, [highlighter, file, indexes.additions, renderConfig, additionsLang, decorations.additions]);

  // Stable handle: DiffView passes this to the list as part of `extraData`, and
  // a fresh object each render would re-render every buffered row for nothing.
  return useMemo(() => ({ deletions, additions }), [deletions, additions]);
}
