import { describe, expect, test } from "vite-plus/test";

import { getFiletypeFromFileName, isPlainLanguage } from "../src/language";
import { darkDiffTheme, lightDiffTheme, mergeDiffThemes } from "../src/themes";

describe("getFiletypeFromFileName", () => {
  test("maps common extensions to shiki language ids", () => {
    expect(getFiletypeFromFileName("src/index.ts")).toBe("typescript");
    expect(getFiletypeFromFileName("a/b/c.tsx")).toBe("tsx");
    expect(getFiletypeFromFileName("app.js")).toBe("javascript");
    expect(getFiletypeFromFileName("main.py")).toBe("python");
    expect(getFiletypeFromFileName("style.css")).toBe("css");
    expect(getFiletypeFromFileName("lib.rs")).toBe("rust");
    expect(getFiletypeFromFileName("main.go")).toBe("go");
  });

  test("handles filenames without extensions", () => {
    expect(getFiletypeFromFileName("Dockerfile")).toBe("dockerfile");
    expect(getFiletypeFromFileName("Makefile")).toBe("makefile");
    expect(getFiletypeFromFileName("CMakeLists.txt")).toBe("cmake");
  });

  test("unresolvable names fall back to text", () => {
    expect(getFiletypeFromFileName("unknown.xyz")).toBe("text");
    expect(getFiletypeFromFileName("noext")).toBe("text");
    expect(getFiletypeFromFileName("")).toBe("text");
  });

  test("isPlainLanguage marks only the fallback", () => {
    expect(isPlainLanguage("text")).toBe(true);
    expect(isPlainLanguage("typescript")).toBe(false);
  });
});

describe("diff themes", () => {
  test("light and dark themes expose the full token set", () => {
    for (const theme of [lightDiffTheme, darkDiffTheme]) {
      expect(typeof theme.colors.deletionBg).toBe("string");
      expect(typeof theme.colors.additionBg).toBe("string");
      expect(typeof theme.colors.selectionBg).toBe("string");
      expect(typeof theme.colors.addedWordBg).toBe("string");
      expect(theme.typography.codeFontSize).toBeGreaterThan(0);
      expect(theme.typography.codeLineHeight).toBeGreaterThan(0);
    }
  });

  test("dark diff backgrounds are more opaque than light (tonal guidance)", () => {
    const alpha = (color: string) => Number.parseFloat(color.match(/[\d.]+\)$/)?.[0] ?? "0");
    expect(alpha(darkDiffTheme.colors.deletionBg)).toBeGreaterThan(
      alpha(lightDiffTheme.colors.deletionBg),
    );
    expect(alpha(darkDiffTheme.colors.additionBg)).toBeGreaterThan(
      alpha(lightDiffTheme.colors.additionBg),
    );
  });

  test("mergeDiffThemes overrides single colors without replacing the palette", () => {
    const merged = mergeDiffThemes(lightDiffTheme, { selectionBg: "#000" });
    expect(merged.colors.selectionBg).toBe("#000");
    expect(merged.colors.deletionBg).toBe(lightDiffTheme.colors.deletionBg);
    expect(merged.typography).toEqual(lightDiffTheme.typography);
  });

  test("mergeDiffThemes accepts a full theme override", () => {
    const merged = mergeDiffThemes(lightDiffTheme, {
      colors: { selectionBg: "#000" },
      typography: { ...lightDiffTheme.typography, tabSize: 2 },
    });
    expect(merged.colors.selectionBg).toBe("#000");
    expect(merged.typography.tabSize).toBe(2);
    expect(merged.colors.hunkBg).toBe(lightDiffTheme.colors.hunkBg);
  });
});
