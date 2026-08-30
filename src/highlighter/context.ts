import { createContext } from "react";
import type { ThemedToken } from "@shikijs/core";

/** The value provided by `DiffHighlighterProvider` (GUIDE §10.1). */
export interface DiffHighlighterContextType {
  /** Creates the shared highlighter once (idempotent). */
  initialize(): Promise<void>;
  /** Synchronous per-code tokenization (`ThemedToken[][]`, sync). */
  tokenize(code: string, lang: string, theme: string): ThemedToken[][];
  isInitialized(): boolean;
  /**
   * True once the highlighter is usable. The provider auto-initializes on
   * mount; consumers should re-render when this flips (it changes the context
   * value identity). Rendering stays plain until then.
   */
  ready: boolean;
  dispose(): void;
}

export const DiffHighlighterContext = createContext<DiffHighlighterContextType | null>(null);
