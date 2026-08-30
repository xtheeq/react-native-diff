/**
 * Highlighter orchestration (GUIDE §10.1–§10.2).
 *
 * A thin, engine-injected manager around `createHighlighterCore` +
 * `codeToTokensBase`. Pure logic with no React and no `react-native` import:
 * the engine factory and availability probe are injected, so tests can use a
 * JavaScript regex engine while the RN provider wires the JSI Oniguruma
 * engine (see `provider.tsx`).
 */

import { createHighlighterCore } from "@shikijs/core";
import type {
  Awaitable,
  HighlighterCore,
  LanguageInput,
  RegexEngine,
  ThemedToken,
  ThemeInput,
} from "@shikijs/core";

export interface HighlighterManagerDeps {
  /** language grammars the host ships (imported statically from
   * `@shikijs/langs/*`, which export `LanguageRegistration[]`). */
  langs?: LanguageInput[];
  /** theme registrations the host ships (`@shikijs/themes/*`). */
  themes?: ThemeInput[];
  /** Produces the Shiki regex engine (possibly async; the JSI engine is
   * synchronous, the WASM web fallback is a promise). */
  createEngine: () => Awaitable<RegexEngine>;
  /** Must be true before `createEngine()` is safe (native module present). */
  isEngineAvailable: () => boolean;
}

export interface HighlighterManager {
  /**
   * Creates the shared highlighter once (idempotent). Rejects when the engine
   * is unavailable (e.g. Android without New Architecture).
   */
  initialize(): Promise<void>;
  /**
   * Synchronous tokenization of `code` into per-line `ThemedToken[]`. Throws
   * when called before `initialize()` resolves.
   */
  tokenizeLine(code: string, lang: string, theme: string): ThemedToken[][];
  isInitialized(): boolean;
  dispose(): void;
}

/**
 * Creates a single-instance highlighter manager. The RN provider keeps one
 * module-level instance for the app's lifetime (GUIDE §10.1 rules).
 */
export function createHighlighterManager(deps: HighlighterManagerDeps): HighlighterManager {
  let highlighter: HighlighterCore | null = null;
  let initPromise: Promise<void> | null = null;

  return {
    initialize() {
      initPromise ??= (async () => {
        if (!deps.isEngineAvailable()) {
          throw new Error(
            "DiffHighlighter: regex engine unavailable — react-native-shiki-engine requires the New Architecture (react-native >= 0.73).",
          );
        }
        highlighter = await createHighlighterCore({
          langs: deps.langs ?? [],
          themes: deps.themes ?? [],
          engine: deps.createEngine(),
        });
      })();
      return initPromise;
    },

    tokenizeLine(code: string, lang: string, theme: string): ThemedToken[][] {
      if (highlighter == null) {
        throw new Error("DiffHighlighter: not initialized. Call initialize() first.");
      }
      return highlighter.codeToTokensBase(code, { lang, theme });
    },

    isInitialized() {
      return highlighter != null;
    },

    dispose() {
      highlighter?.dispose();
      highlighter = null;
      initPromise = null;
    },
  };
}
