import { useEffect, useMemo, useRef, type ReactNode } from "react";
import type { LanguageInput, ThemeInput } from "@shikijs/core";
import { createNativeEngine, isNativeEngineAvailable } from "react-native-shiki-engine";

import { DiffHighlighterContext, type DiffHighlighterContextType } from "./context";
import { createHighlighterManager, type HighlighterManager } from "./manager";

export interface DiffHighlighterProviderProps {
  /**
   * Language grammars the host imports statically from `@shikijs/langs`
   * (each module exports `LanguageRegistration[]`, so `langs: [typescript]`).
   */
  langs: LanguageInput[];
  /** Theme registrations the host imports from `@shikijs/themes`. */
  themes: ThemeInput[];
  children: ReactNode;
  /** Optional native-engine cache budget (published API: `maxCacheSize`). */
  engineOptions?: { maxCacheSize?: number };
}

/**
 * Provides one shared highlighter for the app (GUIDE §10.1). Place at the app
 * root; `initialize()` is idempotent and callers never create highlighters
 * themselves. Requires the New Architecture (JSI engine).
 */
export function DiffHighlighterProvider({
  langs,
  themes,
  children,
  engineOptions,
}: DiffHighlighterProviderProps) {
  const managerRef = useRef<HighlighterManager | null>(null);
  if (managerRef.current == null) {
    managerRef.current = createHighlighterManager({
      langs,
      themes,
      createEngine: () => createNativeEngine(engineOptions),
      isEngineAvailable: isNativeEngineAvailable,
    });
  }

  useEffect(() => {
    const manager = managerRef.current;
    return () => {
      managerRef.current = null;
      manager?.dispose();
    };
  }, []);

  const value = useMemo<DiffHighlighterContextType>(
    () => ({
      initialize: () => managerRef.current!.initialize(),
      tokenize: (code, lang, theme) => managerRef.current!.tokenizeLine(code, lang, theme),
      isInitialized: () => managerRef.current?.isInitialized() ?? false,
      dispose: () => managerRef.current?.dispose(),
    }),
    [],
  );

  return <DiffHighlighterContext value={value}>{children}</DiffHighlighterContext>;
}

export { DiffHighlighterContext };
