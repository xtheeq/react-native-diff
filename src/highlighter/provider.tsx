import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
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
 * root. It auto-initializes on mount (idempotent — the "one highlighter per
 * app" rule); `ready` flips on the context value once tokenization is usable,
 * so consumers re-render from plain to highlighted. Requires the New
 * Architecture (JSI engine).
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
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    managerRef
      .current!.initialize()
      .then(() => {
        if (!cancelled) {
          setReady(true);
        }
      })
      .catch((error) => {
        // Engine unavailable (e.g. Android without New Architecture) — the
        // view keeps working in plain-text mode (availability > perfection).
        console.error("[react-native-diff] highlighter initialization failed:", error);
      });
    return () => {
      cancelled = true;
      const manager = managerRef.current;
      managerRef.current = null;
      manager?.dispose();
    };
  }, []);

  const value = useMemo<DiffHighlighterContextType>(
    () => ({
      initialize: () => managerRef.current!.initialize(),
      tokenize: (code, lang, theme) => managerRef.current!.tokenizeLine(code, lang, theme),
      isInitialized: () => managerRef.current?.isInitialized() ?? false,
      ready,
      dispose: () => managerRef.current?.dispose(),
    }),
    [ready],
  );

  return <DiffHighlighterContext value={value}>{children}</DiffHighlighterContext>;
}

export { DiffHighlighterContext };
