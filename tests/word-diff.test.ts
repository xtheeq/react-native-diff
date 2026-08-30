import { describe, expect, test } from "vite-plus/test";

import { computeLineDiffDecorations, pushOrJoinSpan } from "../src/word-diff";

describe("computeLineDiffDecorations", () => {
  test("marks the changed word on each side (word)", () => {
    const result = computeLineDiffDecorations("const b = 2", "const b = 3", {
      lineDiffType: "word",
    });
    expect(result).toEqual({
      deletions: [{ start: 10, length: 1 }],
      additions: [{ start: 10, length: 1 }],
    });
  });

  test("marks coherent changed chunks (word)", () => {
    const result = computeLineDiffDecorations("alpha beta", "ALPHA beta", { lineDiffType: "word" });
    expect(result).toEqual({
      deletions: [{ start: 0, length: 5 }],
      additions: [{ start: 0, length: 5 }],
    });
  });

  test("char diff marks the changed characters", () => {
    const result = computeLineDiffDecorations("abc", "axc", {
      lineDiffType: "char",
    });
    expect(result).toEqual({
      deletions: [{ start: 1, length: 1 }],
      additions: [{ start: 1, length: 1 }],
    });
  });

  test("marks trailing insertions at the end of the line", () => {
    const result = computeLineDiffDecorations("foo", "foo bar", {
      lineDiffType: "word",
    });
    expect(result?.deletions).toEqual([]);
    expect(result?.additions).toEqual([{ start: 3, length: 4 }]);
  });

  test("strips trailing newlines before diffing so offsets are visual offsets", () => {
    const result = computeLineDiffDecorations("foo\n", "bar\n", {
      lineDiffType: "char",
    });
    expect(result).toEqual({
      deletions: [{ start: 0, length: 3 }],
      additions: [{ start: 0, length: 3 }],
    });
  });

  test("returns null when a line exceeds maxLineDiffLength", () => {
    const long = "x".repeat(1001);
    expect(computeLineDiffDecorations(long, "y", { maxLineDiffLength: 1000 })).toBeNull();
    expect(computeLineDiffDecorations("y", long, { maxLineDiffLength: 1000 })).toBeNull();
  });

  test("returns null for lineDiffType none", () => {
    expect(computeLineDiffDecorations("a", "b", { lineDiffType: "none" })).toBeNull();
  });

  test("word-alt joins a single-space separated replacement into one mark", () => {
    const oldLine = "one two three four";
    const newLine = "one x y four";
    // Two changed words separated by exactly one neutral space.
    const merged = computeLineDiffDecorations(oldLine, newLine, {
      lineDiffType: "word-alt",
    });
    expect(merged?.deletions).toEqual([{ start: 4, length: 9 }]);
    expect(merged?.additions).toEqual([{ start: 4, length: 3 }]);

    const separate = computeLineDiffDecorations(oldLine, newLine, {
      lineDiffType: "word",
    });
    // Without joining, the two changed words stay separate ranges.
    expect(separate?.deletions).toEqual([
      { start: 4, length: 3 },
      { start: 8, length: 5 },
    ]);
    expect(separate?.additions).toEqual([
      { start: 4, length: 1 },
      { start: 6, length: 1 },
    ]);
  });
});

describe("pushOrJoinSpan", () => {
  const neutral = (value: string) => ({ value });
  const removed = (value: string) => ({ value });

  test("joins a marked span across a single neutral character with enableJoin", () => {
    const arr: [0 | 1, string][] = [];
    pushOrJoinSpan({ item: removed("a"), arr, enableJoin: true });
    pushOrJoinSpan({ item: neutral(" "), arr, enableJoin: true, isNeutral: true });
    pushOrJoinSpan({ item: removed("b"), arr, enableJoin: true });
    expect(arr).toEqual([[1, "a b"]]);
  });

  test("does not join without enableJoin", () => {
    const arr: [0 | 1, string][] = [];
    pushOrJoinSpan({ item: removed("a"), arr, enableJoin: false });
    pushOrJoinSpan({ item: neutral(" "), arr, enableJoin: false, isNeutral: true });
    pushOrJoinSpan({ item: removed("b"), arr, enableJoin: false });
    expect(arr).toEqual([
      [1, "a"],
      [0, " "],
      [1, "b"],
    ]);
  });

  test("a multi-character neutral gap stays separate", () => {
    const arr: [0 | 1, string][] = [];
    pushOrJoinSpan({ item: removed("a"), arr, enableJoin: true });
    pushOrJoinSpan({ item: neutral("  "), arr, enableJoin: true, isNeutral: true });
    pushOrJoinSpan({ item: removed("b"), arr, enableJoin: true });
    expect(arr).toEqual([
      [1, "a"],
      [0, "  "],
      [1, "b"],
    ]);
  });
});
