import { describe, expect, test } from "vite-plus/test";

import { intersectDecorationsWithTokens, type TokenSegment } from "../src/segments";

function seg(text: string, diffMark: TokenSegment["diffMark"], fontStyle = 0): TokenSegment {
  return { text, fontStyle, diffMark };
}

describe("intersectDecorationsWithTokens", () => {
  test("passes through tokens untouched when there are no decorations", () => {
    const segments = intersectDecorationsWithTokens(
      [
        { content: "const ", color: "#abc" },
        { content: "x", color: "#def" },
      ],
      [],
      "removed",
    );
    expect(segments).toEqual([
      { text: "const ", color: "#abc", fontStyle: 0, diffMark: null },
      { text: "x", color: "#def", fontStyle: 0, diffMark: null },
    ]);
  });

  test("marks a covered span inside a single token", () => {
    const segments = intersectDecorationsWithTokens(
      [{ content: "hello", color: "#abc" }],
      [{ start: 1, length: 3 }],
      "removed",
    );
    // Uncovered segments keep the token's color.
    expect(segments).toEqual([
      { text: "h", color: "#abc", fontStyle: 0, diffMark: null },
      { text: "ell", color: "#abc", fontStyle: 0, diffMark: "removed" },
      { text: "o", color: "#abc", fontStyle: 0, diffMark: null },
    ]);
  });

  test("marks a range spanning multiple tokens", () => {
    const tokens = [
      { content: "aaa", color: "#1" },
      { content: "bbb", color: "#2" },
      { content: "ccc", color: "#3" },
    ];
    const segments = intersectDecorationsWithTokens(tokens, [{ start: 2, length: 4 }], "added");
    expect(segments).toEqual([
      { text: "aa", color: "#1", fontStyle: 0, diffMark: null },
      { text: "a", color: "#1", fontStyle: 0, diffMark: "added" },
      { text: "bbb", color: "#2", fontStyle: 0, diffMark: "added" },
      { text: "ccc", color: "#3", fontStyle: 0, diffMark: null },
    ]);
  });

  test("uses provided offsets and falls back to accumulation", () => {
    const tokens = [
      { content: "aa", offset: 4 },
      { content: "bb" }, // offset 6 by accumulation
      { content: "cc", offset: 10 },
    ];
    const segments = intersectDecorationsWithTokens(tokens, [{ start: 6, length: 1 }], "removed");
    expect(segments).toEqual([
      { text: "aa", color: undefined, fontStyle: 0, diffMark: null },
      { text: "b", color: undefined, fontStyle: 0, diffMark: "removed" },
      { text: "b", color: undefined, fontStyle: 0, diffMark: null },
      { text: "cc", color: undefined, fontStyle: 0, diffMark: null },
    ]);
  });

  test("carries the token fontStyle through to each segment", () => {
    const segments = intersectDecorationsWithTokens(
      [{ content: "word", fontStyle: 2 }],
      [{ start: 0, length: 4 }],
      "added",
    );
    expect(segments).toEqual([seg("word", "added", 2)]);
  });

  test("merges overlapping decoration ranges so nothing double-emits", () => {
    const segments = intersectDecorationsWithTokens(
      [{ content: "abcdef" }],
      [
        { start: 1, length: 3 },
        { start: 2, length: 3 },
      ],
      "removed",
    );
    expect(segments).toEqual([seg("a", null), seg("bcde", "removed"), seg("f", null)]);
  });

  test("does not mutate the caller's decoration ranges", () => {
    const decorations = [
      { start: 0, length: 2 },
      { start: 2, length: 2 },
    ];
    intersectDecorationsWithTokens([{ content: "abcd" }], decorations, "added");
    // Merging must return fresh ranges so cached decorations stay reusable.
    expect(decorations).toEqual([
      { start: 0, length: 2 },
      { start: 2, length: 2 },
    ]);
  });
});
