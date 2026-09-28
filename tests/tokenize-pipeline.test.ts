import { describe, expect, test, vi } from "vite-plus/test";
import { createJavaScriptRegexEngine } from "@shikijs/engine-javascript";
import typescript from "@shikijs/langs/typescript";
import githubDark from "@shikijs/themes/github-dark";

import { createHighlighterManager } from "../src/highlighter/manager";
import {
  computeLineDecorations,
  plainTextSegments,
  tokenizeSideLines,
  type TokenizeFn,
} from "../src/render/tokenize-pipeline";

/** A deterministic tokenizer: one token per line, each with a fixed color. */
const fakeTokenize: TokenizeFn = (code) => {
  const lines = code.split("\n");
  if (lines.length > 1 && lines[lines.length - 1] === "") {
    lines.pop(); // Shiki drops the trailing empty line for a trailing \n
  }
  return lines.map((line) => [{ content: line, color: "#123", offset: 0, fontStyle: 0 }]);
};

const CONFIG = { lang: "ts", theme: "github-dark" };

describe("tokenizeSideLines", () => {
  test("batches lines and slices tokens back to source indexes", () => {
    const sourceLines = ["aaa\n", "bbb\n", "ccc\n"];
    const rendered = tokenizeSideLines(sourceLines, [0, 1, 2], fakeTokenize, CONFIG, undefined);
    expect(rendered).toEqual([
      { sourceIndex: 0, segments: [{ text: "aaa", color: "#123", fontStyle: 0, diffMark: null }] },
      { sourceIndex: 1, segments: [{ text: "bbb", color: "#123", fontStyle: 0, diffMark: null }] },
      { sourceIndex: 2, segments: [{ text: "ccc", color: "#123", fontStyle: 0, diffMark: null }] },
    ]);
  });

  test("tolerates a missing trailing newline on the final line", () => {
    const sourceLines = ["aaa\n", "bbb"];
    const rendered = tokenizeSideLines(sourceLines, [0, 1], fakeTokenize, CONFIG, undefined);
    expect(rendered.map((r) => r.segments.map((s) => s.text).join(""))).toEqual(["aaa", "bbb"]);
  });

  test("over-long lines render as plain text while the rest stay tokenized", () => {
    const long = "x".repeat(500);
    const sourceLines = ["short\n", `${long}\n`];
    const rendered = tokenizeSideLines(
      sourceLines,
      [0, 1],
      fakeTokenize,
      { ...CONFIG, tokenizeMaxLineLength: 100 },
      undefined,
    );
    expect(rendered[0].segments[0].color).toBe("#123");
    expect(rendered[1]).toEqual({
      sourceIndex: 1,
      segments: plainTextSegments(`${long}\n`),
    });
    // Plain fallbacks drop the terminator, exactly like tokenized lines do.
    expect(rendered[1].segments[0].text).toBe(long);
  });

  test("intersects decorations and applies the side diffMark", () => {
    const sourceLines = ["hello\n"];
    const rendered = tokenizeSideLines(sourceLines, [0], fakeTokenize, CONFIG, "removed", () => [
      { start: 1, length: 3 },
    ]);
    expect(rendered[0].segments).toEqual([
      { text: "h", color: "#123", fontStyle: 0, diffMark: null },
      { text: "ell", color: "#123", fontStyle: 0, diffMark: "removed" },
      { text: "o", color: "#123", fontStyle: 0, diffMark: null },
    ]);
  });

  test("falls back to plain text when no tokens are produced", () => {
    const sourceLines = ["raw text\n"];
    const noTokens: TokenizeFn = () => [];
    const rendered = tokenizeSideLines(sourceLines, [0], noTokens, CONFIG, undefined);
    expect(rendered[0].segments).toEqual(plainTextSegments("raw text\n"));
    expect(rendered[0].segments).toEqual([
      { text: "raw text", color: undefined, fontStyle: 0, diffMark: null },
    ]);
  });

  test("computeLineDecorations honors lineDiffType none", () => {
    expect(computeLineDecorations("a", "b", { ...CONFIG, lineDiffType: "none" })).toBeNull();
    expect(computeLineDecorations("a", "b", CONFIG)?.deletions).toEqual([{ start: 0, length: 1 }]);
  });

  test("the tokenize budget applies to the side, not to the requested window", () => {
    const tokenize = vi.fn(fakeTokenize);
    // Two 61-char lines: the side (122) is over budget, the single-line batch is
    // not. A per-batch check would highlight this row while scrolling and then
    // drop it once the prefix grew past the budget, with no way back.
    const side = [`${"a".repeat(60)}\n`, `${"b".repeat(60)}\n`];
    const rendered = tokenizeSideLines(
      side,
      [0],
      tokenize,
      { ...CONFIG, tokenizeMaxLength: 100 },
      undefined,
    );
    expect(tokenize).not.toHaveBeenCalled();
    expect(rendered[0].segments).toEqual([
      { text: "a".repeat(60), color: undefined, fontStyle: 0, diffMark: null },
    ]);
  });

  test("tokenizeMaxLength degrades the whole side to plain without tokenizing", () => {
    const tokenize = vi.fn(fakeTokenize);
    const rendered = tokenizeSideLines(
      ["short\n"],
      [0],
      tokenize,
      { ...CONFIG, tokenizeMaxLength: 3 },
      undefined,
    );
    expect(tokenize).not.toHaveBeenCalled();
    expect(rendered[0].segments).toEqual([
      { text: "short", color: undefined, fontStyle: 0, diffMark: null },
    ]);
  });

  test("real shiki tokens flow through the pipeline with syntax colors", async () => {
    const manager = createHighlighterManager({
      langs: [typescript],
      themes: [githubDark],
      createEngine: () => createJavaScriptRegexEngine(),
      isEngineAvailable: () => true,
    });
    await manager.initialize();

    const rendered = tokenizeSideLines(
      ["const answer = 42;\n"],
      [0],
      (code, lang, theme) => manager.tokenizeLine(code, lang, theme),
      { lang: "typescript", theme: "github-dark" },
      undefined,
    );
    // Guard against the "just red/green" failure mode: token colors must flow
    // through (the diff chrome only supplies backgrounds and signs).
    const colored = rendered[0].segments.filter((s) => s.color != null);
    expect(colored.length).toBeGreaterThan(0);
    expect(rendered[0].segments.map((s) => s.text).join("")).toBe("const answer = 42;");

    manager.dispose();
  });
});

describe("tokenizeSideLines grammar state", () => {
  const LINES = [
    "const a = 1;\n",
    "const s = `tmpl\n",
    "middle\n",
    "end`;\n",
    "const b = 2;\n",
    "const c = 3;\n",
  ];

  test("a window tokenized from line 0 matches whole-side tokens", async () => {
    const manager = createHighlighterManager({
      langs: [typescript],
      themes: [githubDark],
      createEngine: () => createJavaScriptRegexEngine(),
      isEngineAvailable: () => true,
    });
    await manager.initialize();
    const tokenize = (code: string, lang: string, theme: string) =>
      manager.tokenizeLine(code, lang, theme);
    const config = { lang: "typescript", theme: "github-dark" };

    const whole = tokenizeSideLines(LINES, [0, 1, 2, 3, 4, 5], tokenize, config, undefined);
    // The row window is lines 2..4, so callers pass rows from the file start:
    // the prefix carries the template literal's state into the window.
    const prefix = tokenizeSideLines(LINES, [0, 1, 2, 3, 4], tokenize, config, undefined);
    expect(prefix[4].segments).toEqual(whole[4].segments);
    expect(prefix[4].segments.map((s) => s.text).join("")).toBe("const b = 2;");

    // A slice that starts mid-template-literal loses the state and mis-colors
    // the rest of the window — the failure the prefix avoids.
    const isolated = tokenizeSideLines(LINES, [2, 3, 4], tokenize, config, undefined);
    expect(isolated[2].segments).not.toEqual(whole[4].segments);

    manager.dispose();
  });
});
