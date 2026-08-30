import type { ReactNode } from "react";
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

import { DiffHighlighterProvider } from "../../../src/highlighter/provider";

/**
 * Native provider: `DiffHighlighterProvider` wired to the JSI Oniguruma
 * engine (New Architecture required).
 */
export function HighlighterProvider({ children }: { children: ReactNode }) {
  return (
    <DiffHighlighterProvider
      langs={[bash, css, javascript, json, markdown, python, rust, typescript]}
      themes={[githubDark, githubLight]}
    >
      {children}
    </DiffHighlighterProvider>
  );
}