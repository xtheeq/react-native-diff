import { useContext } from "react";
import { DiffHighlighterContext } from "./context";

/** Access to the app-level highlighter. Throws outside the provider. */
export function useDiffHighlighter() {
  const context = useContext(DiffHighlighterContext);
  if (context == null) {
    throw new Error("useDiffHighlighter must be used within a DiffHighlighterProvider");
  }
  return context;
}

/** Optional access to the app-level highlighter (null when absent). */
export function useOptionalHighlighter() {
  return useContext(DiffHighlighterContext);
}
