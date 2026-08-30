import type { ReactNode } from "react";
import { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, View } from "react-native";
import { createOnigurumaEngine } from "@shikijs/engine-oniguruma";
import bash from "@shikijs/langs/bash";
import css from "@shikijs/langs/css";
import javascript from "@shikijs/langs/javascript";
import json from "@shikijs/langs/json";
import markdown from "@shikijs/langs/markdown";
import python from "@shikijs/langs/python";
import rust from "@shikijs/langs/rust";
import typescript from "@shikijs/langs/typescript";
import githubDark from "@shikijs/themes/github-dark";
import githubLight from "@shikijs/themes/github-light";

import {
  DiffHighlighterContext,
  type DiffHighlighterContextType,
} from "../../../src/highlighter/context";
import { createHighlighterManager } from "../../../src/highlighter/manager";

/**
 * Web provider: the native engine is unavailable on web, so this mirrors the
 * guide's WASM fallback — one highlighter built with `@shikijs/engine-oniguruma`.
 */
const manager = createHighlighterManager({
  langs: [bash, css, javascript, json, markdown, python, rust, typescript],
  themes: [githubDark, githubLight],
  isEngineAvailable: () => true,
  createEngine: () =>
    createOnigurumaEngine(import("@shikijs/engine-oniguruma/wasm-inlined")),
});

export function HighlighterProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    manager
      .initialize()
      .then(() => {
        if (!cancelled) {
          setReady(true);
        }
      })
      .catch((error) => {
        console.error("highlighter init failed", error);
      });
    return () => {
      cancelled = true;
      manager.dispose();
    };
  }, []);

  const value = useMemo<DiffHighlighterContextType>(
    () => ({
      initialize: () => manager.initialize(),
      tokenize: (code, lang, theme) => manager.tokenizeLine(code, lang, theme),
      isInitialized: () => manager.isInitialized(),
      ready,
      dispose: () => manager.dispose(),
    }),
    [ready]
  );

  return (
    <DiffHighlighterContext value={value}>
      {ready ? (
        children
      ) : (
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
          <ActivityIndicator />
        </View>
      )}
    </DiffHighlighterContext>
  );
}