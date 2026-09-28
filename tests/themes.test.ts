import { describe, expect, test } from "vite-plus/test";

import {
  darkDiffTheme,
  lightDiffTheme,
  mergeDiffThemes,
  resolveChromeTheme,
  resolveScheme,
} from "../src/themes";

describe("resolveScheme", () => {
  test("resolves system from the platform and passes explicit schemes through", () => {
    expect(resolveScheme("system", "dark")).toBe("dark");
    expect(resolveScheme("system", "light")).toBe("light");
    expect(resolveScheme("dark", "light")).toBe("dark");
    expect(resolveScheme("light", "dark")).toBe("light");
  });
});

describe("resolveChromeTheme", () => {
  test("prefers view-level overrides over a provider theme", () => {
    const provided = { theme: darkDiffTheme, resolvedScheme: "dark" as const };
    const resolved = resolveChromeTheme({
      resolvedScheme: "dark",
      theme: { colors: { selectionBg: "#123456" } },
      provided,
    });
    expect(resolved.colors.selectionBg).toBe("#123456");
    expect(resolved).not.toBe(provided.theme);
  });

  test("reuses a provider theme for the matching scheme", () => {
    const provided = { theme: darkDiffTheme, resolvedScheme: "dark" as const };
    expect(resolveChromeTheme({ resolvedScheme: "dark", provided })).toBe(darkDiffTheme);
  });

  test("falls back to the built-in pair when the provider scheme differs", () => {
    const provided = { theme: darkDiffTheme, resolvedScheme: "dark" as const };
    expect(resolveChromeTheme({ resolvedScheme: "light", provided })).toBe(lightDiffTheme);
  });

  test("merges overrides over the built-in pair without a provider", () => {
    const resolved = resolveChromeTheme({
      resolvedScheme: "light",
      theme: { colors: { deletionBg: "red" } },
    });
    expect(resolved.colors.deletionBg).toBe("red");
    expect(resolved).toEqual(mergeDiffThemes(lightDiffTheme, { colors: { deletionBg: "red" } }));
  });
});
