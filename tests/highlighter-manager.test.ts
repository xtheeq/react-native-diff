import { describe, expect, test } from "vite-plus/test";
import { createJavaScriptRegexEngine } from "@shikijs/engine-javascript";
import typescript from "@shikijs/langs/typescript";
import githubDark from "@shikijs/themes/github-dark";

import { createHighlighterManager } from "../src/highlighter/manager";

describe("createHighlighterManager", () => {
  test("initialize + tokenizeLine round-trips real shiki tokens", async () => {
    const manager = createHighlighterManager({
      langs: [typescript],
      themes: [githubDark],
      createEngine: () => createJavaScriptRegexEngine(),
      isEngineAvailable: () => true,
    });
    expect(manager.isInitialized()).toBe(false);

    await manager.initialize();
    expect(manager.isInitialized()).toBe(true);

    const tokens = manager.tokenizeLine("const answer = 42\n", "typescript", "github-dark");
    expect(tokens.length).toBeGreaterThan(0);
    expect(
      tokens
        .flat()
        .map((t) => t.content)
        .join(""),
    ).toContain("const");

    manager.dispose();
    expect(manager.isInitialized()).toBe(false);
  });

  test("initialize is idempotent (one engine, one highlighter)", async () => {
    let engineCount = 0;
    const manager = createHighlighterManager({
      langs: [typescript],
      themes: [githubDark],
      createEngine: () => {
        engineCount++;
        return createJavaScriptRegexEngine();
      },
      isEngineAvailable: () => true,
    });
    await manager.initialize();
    await manager.initialize();
    expect(engineCount).toBe(1);
    manager.dispose();
  });

  test("rejects when the engine is unavailable (New Architecture guard)", async () => {
    const manager = createHighlighterManager({
      createEngine: () => {
        throw new Error("unreachable");
      },
      isEngineAvailable: () => false,
    });
    await expect(manager.initialize()).rejects.toThrow(/New Architecture/);
  });

  test("tokenize before initialize throws a clear error", () => {
    const manager = createHighlighterManager({
      createEngine: () => createJavaScriptRegexEngine(),
      isEngineAvailable: () => true,
    });
    expect(() => manager.tokenizeLine("x", "typescript", "github-dark")).toThrow(/not initialized/);
  });
});
