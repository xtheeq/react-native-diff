import { describe, expect, test } from "vite-plus/test";

import { getFiletypeFromFileName, isPlainLanguage, resolveDiffLanguages } from "../src/language";

describe("getFiletypeFromFileName", () => {
  test("resolves by extension, special filename and compound extension", () => {
    expect(getFiletypeFromFileName("src/index.ts")).toBe("typescript");
    expect(getFiletypeFromFileName("Dockerfile")).toBe("dockerfile");
    expect(getFiletypeFromFileName("a/b/component.test.tsx")).toBe("tsx");
    expect(getFiletypeFromFileName("notes.unknownext")).toBe("text");
    expect(getFiletypeFromFileName("")).toBe("text");
  });

  test("isPlainLanguage only matches the text fallback", () => {
    expect(isPlainLanguage("text")).toBe(true);
    expect(isPlainLanguage("typescript")).toBe(false);
  });
});

describe("resolveDiffLanguages", () => {
  test("resolves each side from its own filename", () => {
    expect(resolveDiffLanguages({ name: "src/b.ts" })).toEqual({
      deletions: "typescript",
      additions: "typescript",
    });
  });

  test("a rename across extensions highlights each side with its own grammar", () => {
    expect(resolveDiffLanguages({ name: "src/b.ts", prevName: "src/a.js" })).toEqual({
      deletions: "javascript",
      additions: "typescript",
    });
  });

  test("the model's lang applies to both sides", () => {
    expect(resolveDiffLanguages({ name: "src/a.js", prevName: "src/a.js", lang: "json" })).toEqual({
      deletions: "json",
      additions: "json",
    });
  });

  test("an explicit override wins over the model's lang", () => {
    expect(resolveDiffLanguages({ name: "src/a.js", lang: "json" }, "python")).toEqual({
      deletions: "python",
      additions: "python",
    });
  });
});
