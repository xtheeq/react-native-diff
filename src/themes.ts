/**
 * Diff chrome theme tokens (GUIDE §12).
 *
 * Two independent concerns — never conflate:
 * 1. Code/syntax colors come from the Shiki theme (`ThemedToken.color`).
 * 2. Diff chrome colors come from `DiffTheme`: line backgrounds, word marks,
 *    hunk faces, gutter, selection.
 *
 * Tonal guidance from the reference: light-theme diff backgrounds are ~12%
 * opaque, dark-theme ~20%, so both stay readable over their base surfaces.
 */

export interface DiffThemeColors {
  /** Changed-line backgrounds and foregrounds. */
  deletionBg: string;
  deletionFg: string;
  additionBg: string;
  additionFg: string;
  /** Unchanged context and hunk separator faces. */
  contextBg: string;
  hunkBg: string;
  hunkFg: string;
  /** Number gutter. */
  gutterBg: string;
  gutterFg: string;
  gutterLinesFg: string;
  /** Line selection. */
  selectionBg: string;
  selectionFg: string;
  /** Word-level change marks. */
  addedWordBg: string;
  removedWordBg: string;
  /** Split gutter divider. */
  divider: string;
  /** Binary-file preamble text. */
  binaryFg: string;
}

export interface DiffThemeTypography {
  codeFontSize: number;
  codeLineHeight: number;
  /** Mono font family. RN consumers typically use Platform.select. */
  fontFamily: string;
  gutterFontSize: number;
  /** Spaces per tab in rendered code. */
  tabSize: number;
}

export interface DiffTheme {
  colors: DiffThemeColors;
  typography: DiffThemeTypography;
}

export const lightDiffTheme: DiffTheme = {
  colors: {
    deletionBg: "rgba(248, 81, 73, 0.12)",
    deletionFg: "rgba(143, 34, 27, 0.95)",
    additionBg: "rgba(63, 185, 80, 0.12)",
    additionFg: "rgba(27, 94, 32, 0.95)",
    contextBg: "transparent",
    hunkBg: "rgba(175, 184, 193, 0.2)",
    hunkFg: "#57606a",
    gutterBg: "transparent",
    gutterFg: "#8c959f",
    gutterLinesFg: "#1f2328",
    selectionBg: "rgba(35, 134, 252, 0.25)",
    selectionFg: "#1f2328",
    addedWordBg: "rgba(84, 174, 255, 0.35)",
    removedWordBg: "rgba(248, 81, 73, 0.3)",
    divider: "#d0d7de",
    binaryFg: "#57606a",
  },
  typography: {
    codeFontSize: 13,
    codeLineHeight: 20,
    fontFamily: "monospace",
    gutterFontSize: 11,
    tabSize: 4,
  },
};

export const darkDiffTheme: DiffTheme = {
  colors: {
    deletionBg: "rgba(248, 81, 73, 0.2)",
    deletionFg: "rgba(255, 123, 114, 0.95)",
    additionBg: "rgba(46, 160, 67, 0.2)",
    additionFg: "rgba(126, 231, 135, 0.95)",
    contextBg: "transparent",
    hunkBg: "rgba(110, 118, 129, 0.25)",
    hunkFg: "#8b949e",
    gutterBg: "transparent",
    gutterFg: "#6e7681",
    gutterLinesFg: "#e6edf3",
    selectionBg: "rgba(56, 139, 253, 0.4)",
    selectionFg: "#e6edf3",
    addedWordBg: "rgba(63, 185, 80, 0.45)",
    removedWordBg: "rgba(248, 81, 73, 0.45)",
    divider: "#30363d",
    binaryFg: "#8b949e",
  },
  typography: {
    codeFontSize: 13,
    codeLineHeight: 20,
    fontFamily: "monospace",
    gutterFontSize: 11,
    tabSize: 4,
  },
};

/** Requested color scheme; `'system'` follows the platform preference. */
export type DiffScheme = "light" | "dark" | "system";

/** Resolves a requested scheme to a concrete `'light' | 'dark'`. */
export function resolveScheme(
  scheme: DiffScheme,
  systemScheme: "light" | "dark",
): "light" | "dark" {
  if (scheme === "system") {
    return systemScheme;
  }
  return scheme;
}

/** The subset of a theme provider's value theme resolution needs. */
export interface ProvidedDiffTheme {
  theme: DiffTheme;
  resolvedScheme: "light" | "dark";
}

export interface ResolveChromeThemeOptions {
  /** Concrete scheme to render for. */
  resolvedScheme: "light" | "dark";
  /** View-level overrides; when present they win over the provider's theme. */
  theme?: DeepPartial<DiffTheme>;
  /** Nearest `DiffThemeProvider` value, when one is mounted. */
  provided?: ProvidedDiffTheme | null;
}

/**
 * Resolves the chrome theme a view renders with: view-level overrides win;
 * otherwise the provider's already-resolved theme is reused; otherwise the
 * built-in light/dark pair.
 */
export function resolveChromeTheme({
  resolvedScheme,
  theme,
  provided,
}: ResolveChromeThemeOptions): DiffTheme {
  if (theme == null && provided != null && provided.resolvedScheme === resolvedScheme) {
    return provided.theme;
  }
  return mergeDiffThemes(resolvedScheme === "dark" ? darkDiffTheme : lightDiffTheme, theme);
}

type DeepPartialValue<T> = T extends object ? DeepPartial<T> : T;
/** Recursive partial, so `{ colors: { selectionBg } }` and `{ selectionBg }`
 * both type-check as overrides. */
export type DeepPartial<T> = {
  [K in keyof T]?: DeepPartialValue<T[K]>;
};

/**
 * Builds a `DiffTheme` by merging user overrides over a base theme. Accepts
 * either a partial theme (`{ colors: { selectionBg: '…' } }`) or a flat
 * partial palette (`{ selectionBg: '…' }`); colors merge per-key so a single
 * override needs no full palette.
 */
export function mergeDiffThemes(
  base: DiffTheme,
  override?: DeepPartial<DiffTheme> | Partial<DiffThemeColors>,
): DiffTheme {
  if (override == null) {
    return base;
  }
  const nested = "colors" in override ? (override as DeepPartial<DiffTheme>) : undefined;
  const flat = nested == null ? (override as Partial<DiffThemeColors>) : {};
  return {
    colors: { ...base.colors, ...(nested?.colors ?? flat) },
    typography: {
      ...base.typography,
      ...nested?.typography,
    },
  };
}
