import { createContext, useContext, useMemo, type ReactNode } from "react";
import { useColorScheme } from "react-native";

import {
  darkDiffTheme,
  lightDiffTheme,
  mergeDiffThemes,
  type DeepPartial,
  type DiffTheme,
} from "../themes";

export type DiffScheme = "light" | "dark" | "system";

export interface DiffThemeContextValue {
  /** Resolved theme for the active scheme. */
  theme: DiffTheme;
  /** The requested scheme (`'system'` is resolved via `useColorScheme`). */
  scheme: DiffScheme;
}

const DiffThemeContext = createContext<DiffThemeContextValue | null>(null);

export interface DiffThemeProviderProps {
  /** Optional overrides merged over the light/dark defaults (GUIDE §12). */
  theme?: DeepPartial<DiffTheme>;
  /** Defaults to `'system'`. */
  scheme?: DiffScheme;
  children: ReactNode;
}

/**
 * Resolves the active scheme (system-aware) and merges consumer overrides
 * over the built-in light/dark chrome themes.
 */
export function DiffThemeProvider({ theme, scheme = "system", children }: DiffThemeProviderProps) {
  const systemScheme = useColorScheme() ?? "light";
  const resolvedScheme =
    scheme === "system" ? (systemScheme === "dark" ? "dark" : "light") : scheme;

  const value = useMemo<DiffThemeContextValue>(() => {
    const base = resolvedScheme === "dark" ? darkDiffTheme : lightDiffTheme;
    return {
      theme: mergeDiffThemes(base, theme),
      scheme,
    };
  }, [resolvedScheme, theme, scheme]);

  return <DiffThemeContext value={value}>{children}</DiffThemeContext>;
}

/** Access to the resolved diff theme. Throws outside the provider. */
export function useDiffTheme(): DiffThemeContextValue {
  const context = useContext(DiffThemeContext);
  if (context == null) {
    throw new Error("useDiffTheme must be used within a DiffThemeProvider");
  }
  return context;
}
