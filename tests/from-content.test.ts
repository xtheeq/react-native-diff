import { createTwoFilesPatch } from "diff";
import { describe, expect, test } from "vite-plus/test";

import { parseDiffFromFile } from "../src/from-content";
import { parsePatchFiles } from "../src/parse-patch";
import type { FileContents } from "../src/model";
import { expectValidDiff } from "./helpers/invariant";

function contents(name: string, body: string): FileContents {
  return { name, contents: body };
}

const OLD_FILE = contents(
  "src/a.ts",
  [
    'import { a } from "./a"\n',
    "const x = 1\n",
    "const y = 2\n",
    "export const z = a + x + y\n",
  ].join(""),
);

const NEW_FILE = contents(
  "src/a.ts",
  [
    'import { a, b } from "./a"\n',
    "const x = 1\n",
    "const y = 3\n",
    "export const z = a + b + x + y\n",
  ].join(""),
);

describe("parseDiffFromFile", () => {
  test("round-trips through the same parser with full contents", () => {
    const diff = parseDiffFromFile(OLD_FILE, NEW_FILE);

    const expected = parsePatchFiles(
      createTwoFilesPatch(
        OLD_FILE.name,
        NEW_FILE.name,
        OLD_FILE.contents,
        NEW_FILE.contents,
        OLD_FILE.header,
        NEW_FILE.header,
      ),
    )[0].files[0];

    expect(diff.isPartial).toBe(false);
    expect(diff.name).toBe(expected.name);
    expect(diff.type).toBe(expected.type);
    expect(diff.hunks).toEqual(expected.hunks);
    expect(diff.deletionLines).toEqual(expected.deletionLines);
    expect(diff.additionLines).toEqual(expected.additionLines);
    expect(diff.splitLineCount).toBe(expected.splitLineCount);
    expect(diff.unifiedLineCount).toBe(expected.unifiedLineCount);
    // Full contents are retained for future context expansion.
    expect(diff.deletionLines).toEqual(OLD_FILE.contents.split(/(?<=\n)/));
    expect(diff.additionLines).toEqual(NEW_FILE.contents.split(/(?<=\n)/));
    expectValidDiff(diff);
  });

  test("produces a new-file diff when oldFile is null", () => {
    const diff = parseDiffFromFile(null, NEW_FILE);
    expect(diff.type).toBe("new");
    expect(diff.isPartial).toBe(false);
    expect(diff.deletionLines).toEqual([]);
    expect(diff.additionLines).toEqual(NEW_FILE.contents.split(/(?<=\n)/));
    expectValidDiff(diff);
  });

  test("produces a deleted-file diff when newFile is null", () => {
    const diff = parseDiffFromFile(OLD_FILE, null);
    expect(diff.type).toBe("deleted");
    expect(diff.isPartial).toBe(false);
    expect(diff.additionLines).toEqual([]);
    expectValidDiff(diff);
  });

  test("throws when both files are null", () => {
    expect(() => parseDiffFromFile(null, null)).toThrow("You must pass oldFile, newFile, or both");
  });

  test("propagates an explicit language override to the model", () => {
    const diff = parseDiffFromFile(OLD_FILE, {
      ...NEW_FILE,
      lang: "typescript",
    });
    expect(diff.lang).toBe("typescript");
  });

  test("handles identical files (empty hunk list) gracefully", () => {
    const same = contents("same.txt", "a\nb\nc\n");
    const diff = parseDiffFromFile(same, same);
    expect(diff.hunks).toHaveLength(0);
    expectValidDiff(diff);
  });

  test("derives a deterministic cache key from both file cache keys", () => {
    const diff = parseDiffFromFile(
      { ...OLD_FILE, cacheKey: "old-key" },
      { ...NEW_FILE, cacheKey: "new-key" },
    );
    expect(diff.cacheKey).toBe('ck1:["diff","old-key","new-key"]');
  });

  test("honors an explicit cacheKey option over the derived key", () => {
    const diff = parseDiffFromFile(
      { ...OLD_FILE, cacheKey: "old-key" },
      { ...NEW_FILE, cacheKey: "new-key" },
      { cacheKey: "caller-key" },
    );
    expect(diff.cacheKey).toBe("caller-key");
  });
});
