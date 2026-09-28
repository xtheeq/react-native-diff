import { createContext, useContext, useMemo, type ReactNode } from "react";
import { useColorScheme } from "react-native";

import {
  darkDiffTheme,
  lightDiffTheme,
  mergeDiffThemes,
  resolveScheme,
  type DeepPartial,
  type DiffScheme,
  type DiffTheme,
} from "../themes";

export type { DiffScheme };

export interface DiffThemeContextValue {
  /** Resolved theme for the active scheme. */
  theme: DiffTheme;
  /** The requested scheme (`'system'` is resolved via `useColorScheme`). */
  scheme: DiffScheme;
  /** The requested scheme resolved to a concrete `'light' | 'dark'`. */
  resolvedScheme: "light" | "dark";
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
  const systemScheme = useColorScheme() === "dark" ? "dark" : "light";
  const resolvedScheme = resolveScheme(scheme, systemScheme);

  const value = useMemo<DiffThemeContextValue>(() => {
    const base = resolvedScheme === "dark" ? darkDiffTheme : lightDiffTheme;
    return {
      theme: mergeDiffThemes(base, theme),
      scheme,
      resolvedScheme,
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

/**
 * Access to the resolved diff theme when a provider is present, `null`
 * otherwise. Components that fall back to their own props use this.
 */
export function useOptionalDiffTheme(): DiffThemeContextValue | null {
  return useContext(DiffThemeContext);
}
