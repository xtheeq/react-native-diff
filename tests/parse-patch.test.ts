import { beforeEach, describe, expect, test, vi } from "vite-plus/test";

import { createTwoFilesPatch } from "diff";

import { parsePatch, parsePatchFiles, processFile } from "../src/parse-patch";
import type { DiffFile, ParsedPatch } from "../src/model";
import { expectValidDiff, verifyFileDiffHunkValues } from "./helpers/invariant";
import { patchDigest } from "./helpers/digest";

/** Builds a minimal git file patch for cache-key / quick-parse tests. */
function createGitFilePatch(name: string): string {
  return [
    `diff --git a/${name} b/${name}\n`,
    "index 1111111..2222222 100644\n",
    `--- a/${name}\n`,
    `+++ b/${name}\n`,
    "@@ -1 +1 @@\n",
    "-old\n",
    "+new\n",
  ].join("");
}

function singleFile(patches: ParsedPatch[]): DiffFile {
  expect(patches).toHaveLength(1);
  expect(patches[0].files).toHaveLength(1);
  return patches[0].files[0];
}

describe("parsePatch: file headers & file types", () => {
  test("parses a basic git diff", () => {
    const patches = parsePatchFiles(createGitFilePatch("file.txt"));
    const file = singleFile(patches);

    expect(file.name).toBe("file.txt");
    expect(file.prevName).toBeUndefined();
    expect(file.type).toBe("change");
    expect(file.isPartial).toBe(true);
    expect(file.mode).toBe("100644");
    expect(file.prevObjectId).toBe("1111111");
    expect(file.newObjectId).toBe("2222222");
    expect(file.deletionLines).toEqual(["old\n"]);
    expect(file.additionLines).toEqual(["new\n"]);

    const hunk = file.hunks[0];
    expect(hunk.additionStart).toBe(1);
    expect(hunk.additionCount).toBe(1);
    expect(hunk.deletionStart).toBe(1);
    expect(hunk.deletionCount).toBe(1);
    expect(hunk.hunkSpecs).toBe("@@ -1 +1 @@\n");
    expect(hunk.hunkContent).toEqual([
      {
        type: "change",
        deletions: 1,
        additions: 1,
        additionLineIndex: 0,
        deletionLineIndex: 0,
      },
    ]);
    expect(hunk.splitLineCount).toBe(1);
    expect(hunk.unifiedLineCount).toBe(2);
    expectValidDiff(file);
  });

  test("parses a unified (non-git) diff with context", () => {
    const file = singleFile(
      parsePatchFiles(
        [
          "--- foo.ts\n",
          "+++ foo.ts\n",
          "@@ -1,5 +1,5 @@\n",
          " const a = 1\n",
          "-const b = 2\n",
          "+const b = 3\n",
          " const c = 4\n",
          " const d = 5\n",
        ].join(""),
      ),
    );

    expect(file.name).toBe("foo.ts");
    expect(file.type).toBe("change");
    expect(file.deletionLines).toEqual([
      "const a = 1\n",
      "const b = 2\n",
      "const c = 4\n",
      "const d = 5\n",
    ]);
    expect(file.additionLines).toEqual([
      "const a = 1\n",
      "const b = 3\n",
      "const c = 4\n",
      "const d = 5\n",
    ]);
    const hunk = file.hunks[0];
    expect(hunk.additionCount).toBe(4);
    expect(hunk.deletionCount).toBe(4);
    expect(hunk.hunkContent.map((c) => c.type)).toEqual(["context", "change", "context"]);
    expectValidDiff(file);
  });

  test("detects new files from /dev/null", () => {
    const file = singleFile(
      parsePatchFiles(
        [
          "diff --git a/new.txt b/new.txt\n",
          "new file mode 100644\n",
          "index 0000000..1111111\n",
          "--- /dev/null\n",
          "+++ b/new.txt\n",
          "@@ -0,0 +1 @@\n",
          "+hello\n",
        ].join(""),
      ),
    );
    expect(file.type).toBe("new");
    expect(file.name).toBe("new.txt");
    expect(file.mode).toBe("100644");
    expect(file.additionLines).toEqual(["hello\n"]);
    expect(file.deletionLines).toEqual([]);
    expectValidDiff(file);
  });

  test("detects deleted files from /dev/null", () => {
    const file = singleFile(
      parsePatchFiles(
        [
          "diff --git a/old.txt b/old.txt\n",
          "deleted file mode 100644\n",
          "index 1111111..0000000\n",
          "--- a/old.txt\n",
          "+++ /dev/null\n",
          "@@ -1 +0,0 @@\n",
          "-goodbye\n",
        ].join(""),
      ),
    );
    expect(file.type).toBe("deleted");
    expect(file.deletionLines).toEqual(["goodbye\n"]);
    expectValidDiff(file);
  });

  test("detects pure renames (100% similarity, no hunks)", () => {
    const file = singleFile(
      parsePatchFiles(
        [
          "diff --git a/old.txt b/new.txt\n",
          "similarity index 100%\n",
          "rename from old.txt\n",
          "rename to new.txt\n",
        ].join(""),
      ),
    );
    expect(file.type).toBe("rename-pure");
    expect(file.name).toBe("new.txt");
    expect(file.prevName).toBe("old.txt");
    expect(file.hunks).toHaveLength(0);
    expectValidDiff(file);
  });

  test("detects renamed + modified files (similarity < 100%)", () => {
    const file = singleFile(
      parsePatchFiles(
        [
          "diff --git a/old.txt b/new.txt\n",
          "similarity index 89%\n",
          "rename from old.txt\n",
          "rename to new.txt\n",
          "index 1111111..2222222 100644\n",
          "--- a/old.txt\n",
          "+++ b/new.txt\n",
          "@@ -1 +1 @@\n",
          "-old\n",
          "+new\n",
        ].join(""),
      ),
    );
    expect(file.type).toBe("rename-changed");
    expect(file.prevName).toBe("old.txt");
    expectValidDiff(file);
  });

  test("parses quoted git diff headers with octal-escaped file names", () => {
    const oldName =
      "test/integration/image-optimizer/app/public/\\303\\244\\303\\266\\303\\274\\305\\241\\304\\215\\305\\231\\303\\255.png";
    const newName =
      "test/e2e/image-optimizer/app/public/\\303\\244\\303\\266\\303\\274\\305\\241\\304\\215\\305\\231\\303\\255.png";
    const file = processFile(
      [`diff --git "a/${oldName}" "b/${newName}"\n`, "similarity index 100%\n"].join(""),
      { isGitDiff: true },
    );

    expect(file?.name).toBe(newName);
    expect(file?.prevName).toBe(oldName);
    expect(file?.type).toBe("rename-pure");
  });

  test("splits multi-file git patches", () => {
    const patches = parsePatchFiles(
      [createGitFilePatch("one.txt"), createGitFilePatch("two.txt")].join(""),
    );
    expect(patches).toHaveLength(1);
    expect(patches[0].files.map((f) => f.name)).toEqual(["one.txt", "two.txt"]);
    expect(patches[0].patchMetadata).toBeUndefined();
  });

  test("splits multi-file unified patches by line-count scanning", () => {
    const patches = parsePatchFiles(
      [
        "--- a.ts\n",
        "+++ a.ts\n",
        "@@ -1,1 +1,1 @@\n",
        "-x\n",
        "+y\n",
        "--- b.ts\n",
        "+++ b.ts\n",
        "@@ -1,1 +1,1 @@\n",
        "-p\n",
        "+q\n",
      ].join(""),
    );
    expect(patches).toHaveLength(1);
    expect(patches[0].files.map((f) => f.name)).toEqual(["a.ts", "b.ts"]);
    expect(patches[0].files.every((f) => f.type === "change")).toBe(true);
  });

  test("keeps unified `---`/`+++`-looking content on its own line as hunk content", () => {
    const file = singleFile(
      parsePatchFiles(
        [
          "--- markers.txt\n",
          "+++ markers.txt\n",
          "@@ -1 +1 @@\n",
          "--- old marker\n",
          "+++ new marker\n",
        ].join(""),
        { throwOnError: true },
      ),
    );
    expect(file.name).toBe("markers.txt");
    expect(file.deletionLines).toEqual(["-- old marker\n"]);
    expect(file.additionLines).toEqual(["++ new marker\n"]);
    expectValidDiff(file);
  });
});

describe("parsePatch: hunk header parsing", () => {
  test("parses hunk context text after the @@ markers", () => {
    const file = singleFile(
      parsePatchFiles(
        [
          "--- foo.ts\n",
          "+++ foo.ts\n",
          "@@ -1,3 +1,3 @@ export function foo() {\n",
          " a\n",
          "-b\n",
          "+c\n",
          " d\n",
        ].join(""),
      ),
    );
    expect(file.hunks[0].hunkContext).toBe("export function foo() {");
  });

  test("defaults omitted counts to 1", () => {
    const hunk = singleFile(
      parsePatchFiles(["--- f\n", "+++ f\n", "@@ -1 +1 @@\n", "-old\n", "+new\n"].join("")),
    ).hunks[0];
    expect(hunk.additionCount).toBe(1);
    expect(hunk.deletionCount).toBe(1);
    expect(hunk.additionStart).toBe(1);
    expect(hunk.deletionStart).toBe(1);
  });
});

describe("parsePatch: count repair (AI-generated / malformed ranges)", () => {
  const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});

  beforeEach(() => {
    consoleError.mockClear();
  });

  test("repairs a declared-vs-parsed mismatch (issue 1094 shape)", () => {
    const patches = parsePatchFiles(
      [
        "--- f\n",
        "+++ f\n",
        "@@ -1,6 +1,6 @@\n",
        "-a\n",
        "+A\n",
        " c0\n",
        " c1\n",
        "-b\n",
        "+B\n",
      ].join(""),
    );
    const file = singleFile(patches);
    const hunk = file.hunks[0];

    expect(consoleError).toHaveBeenCalledTimes(1);
    expect(consoleError.mock.calls[0][0]).toContain("hunk line count mismatch");
    expect(hunk.additionCount).toBe(4);
    expect(hunk.deletionCount).toBe(4);
    expect(file.additionLines).toEqual(["A\n", "c0\n", "c1\n", "B\n"]);
    expect(file.deletionLines).toEqual(["a\n", "c0\n", "c1\n", "b\n"]);
    expect(hunk.hunkContent.map((c) => c.type)).toEqual(["change", "context", "change"]);
    expectValidDiff(file);
  });

  test("repairs only the underfilled side of an asymmetric hunk", () => {
    const patches = parsePatchFiles(
      [
        "--- asymmetric.txt\n",
        "+++ asymmetric.txt\n",
        "@@ -1,3 +1,2 @@\n",
        "-old\n",
        "+new\n",
        " context\n",
      ].join(""),
    );
    const hunk = singleFile(patches).hunks[0];
    expect(consoleError).toHaveBeenCalledTimes(1);
    expect(hunk.deletionCount).toBe(2);
    expect(hunk.additionCount).toBe(2);
    expectValidDiff(patches);
  });

  // The full boundary matrix from the reference suite: zero/positive count
  // crossing combinations must preserve (or repair) the correct boundary.
  for (const { name, header, body, expectedAddition, expectedDeletion } of [
    {
      name: "addition count changing from positive to zero",
      header: "@@ -5,1 +5,1 @@\n",
      body: "-gone\n",
      expectedAddition: { start: 4, count: 0 },
      expectedDeletion: { start: 5, count: 1 },
    },
    {
      name: "deletion count changing from positive to zero",
      header: "@@ -5,1 +5,1 @@\n",
      body: "+added\n",
      expectedAddition: { start: 5, count: 1 },
      expectedDeletion: { start: 4, count: 0 },
    },
    {
      name: "addition count changing from zero to positive",
      header: "@@ -5,1 +4,0 @@\n",
      body: "-old\n+new\n",
      expectedAddition: { start: 5, count: 1 },
      expectedDeletion: { start: 5, count: 1 },
    },
    {
      name: "deletion count changing from zero to positive",
      header: "@@ -4,0 +5,1 @@\n",
      body: "-old\n+new\n",
      expectedAddition: { start: 5, count: 1 },
      expectedDeletion: { start: 5, count: 1 },
    },
    {
      name: "both sides crossing zero in opposite directions",
      header: "@@ -5,1 +4,0 @@\n",
      body: "+added\n",
      expectedAddition: { start: 5, count: 1 },
      expectedDeletion: { start: 4, count: 0 },
    },
    {
      name: "both zero counts growing from hunk content",
      header: "@@ -4,0 +4,0 @@\n",
      body: "-old\n+new\n",
      expectedAddition: { start: 5, count: 1 },
      expectedDeletion: { start: 5, count: 1 },
    },
    {
      name: "a positive count growing from extra hunk content",
      header: "@@ -5,1 +5,1 @@\n",
      body: "-old\n+new\n-extra old\n",
      expectedAddition: { start: 5, count: 1 },
      expectedDeletion: { start: 5, count: 2 },
    },
    {
      name: "a valid zero-count side remaining unchanged",
      header: "@@ -4,0 +5,1 @@\n",
      body: "+added\n",
      expectedAddition: { start: 5, count: 1 },
      expectedDeletion: { start: 4, count: 0 },
    },
  ]) {
    test(`preserves boundaries for ${name}`, () => {
      const hunk = singleFile(
        parsePatchFiles(["--- boundary.txt\n", "+++ boundary.txt\n", header, body].join("")),
      ).hunks[0];
      expect({
        start: hunk.additionStart,
        count: hunk.additionCount,
      }).toEqual(expectedAddition);
      expect({
        start: hunk.deletionStart,
        count: hunk.deletionCount,
      }).toEqual(expectedDeletion);
      expect(hunk.collapsedBefore).toBe(4);
      expectValidDiff(
        singleFile(
          parsePatchFiles(["--- boundary.txt\n", "+++ boundary.txt\n", header, body].join("")),
        ),
      );
    });
  }

  test("chains later hunk geometry from a zero-to-positive repair", () => {
    const patches = parsePatchFiles(
      [
        "--- multiple-zero.txt\n",
        "+++ multiple-zero.txt\n",
        "@@ -5,1 +4,0 @@\n",
        "+new\n",
        "-old\n",
        "@@ -8 +8 @@\n",
        "-later old\n",
        "+later new\n",
      ].join(""),
    );
    const file = singleFile(patches);
    expect(file.hunks[0].additionStart).toBe(5);
    expect(file.hunks[0].additionCount).toBe(1);
    expect(file.hunks[1].collapsedBefore).toBe(2);
    expectValidDiff(file);
  });

  test("moves hydrated hunk and content indexes with a repaired start", () => {
    const file = processFile(
      ["--- hydrated.txt\n", "+++ hydrated.txt\n", "@@ -5,1 +4,0 @@\n", "+new\n", "-old\n"].join(
        "",
      ),
      {
        oldFile: {
          name: "hydrated.txt",
          contents: "a\nb\nc\nd\nold\nz\n",
        },
        newFile: {
          name: "hydrated.txt",
          contents: "a\nb\nc\nd\nnew\nz\n",
        },
      },
    );
    expect(file).toBeDefined();
    const hunk = file!.hunks[0];
    const content = hunk.hunkContent[0];
    expect(hunk.additionLineIndex).toBe(4);
    expect(hunk.deletionLineIndex).toBe(4);
    expect(content.additionLineIndex).toBe(4);
    expect(content.deletionLineIndex).toBe(4);
    expectValidDiff(file!);
  });

  test("uses repaired counts for geometry after an underfilled hunk", () => {
    const patches = parsePatchFiles(
      [
        "--- multiple.txt\n",
        "+++ multiple.txt\n",
        "@@ -1,4 +1,4 @@\n",
        "-old\n",
        "+new\n",
        " context\n",
        "-tail\n",
        "+TAIL\n",
        "@@ -6 +6 @@\n",
        "-later old\n",
        "+later new\n",
      ].join(""),
    );
    const file = singleFile(patches);
    const [firstHunk, secondHunk] = file.hunks;
    expect(firstHunk.additionCount).toBe(3);
    expect(firstHunk.deletionCount).toBe(3);
    expect(secondHunk.additionCount).toBe(1);
    expect(secondHunk.deletionCount).toBe(1);
    expect(secondHunk.collapsedBefore).toBe(2);
    expect(secondHunk.splitLineStart).toBe(5);
    expect(secondHunk.unifiedLineStart).toBe(7);
    expect(file.splitLineCount).toBe(6);
    expect(file.unifiedLineCount).toBe(9);
    expectValidDiff(file);
  });

  test("salvages stray blank-line content and repairs in forgiving mode", () => {
    const patches = parsePatchFiles(
      [
        "--- malformed.txt\n",
        "+++ malformed.txt\n",
        "@@ -1,3 +1,3 @@\n",
        "-a\n",
        "\n",
        "+c\n",
        " d\n",
      ].join(""),
    );
    const hunk = singleFile(patches).hunks[0];
    expect(consoleError).toHaveBeenCalled();
    expect(hunk.deletionCount).toBe(2);
    expect(hunk.additionCount).toBe(2);
    expectValidDiff(patches);
  });
});

describe("parsePatch: strict mode", () => {
  test("throws on malformed hunk lines", () => {
    expect(() =>
      parsePatchFiles(
        [
          "--- malformed.txt\n",
          "+++ malformed.txt\n",
          "@@ -1,3 +1,3 @@\n",
          "-a\n",
          "\n",
          "+c\n",
        ].join(""),
        { throwOnError: true },
      ),
    ).toThrow("invalid hunk line");
  });

  test("throws when a hunk has too few lines", () => {
    expect(() =>
      parsePatchFiles(
        ["--- incomplete.txt\n", "+++ incomplete.txt\n", "@@ -1 +1 @@\n", "-old line\n"].join(""),
        { throwOnError: true },
      ),
    ).toThrow("hunk line count mismatch");
  });

  test("throws when a hunk has extra content beyond declared counts", () => {
    expect(() =>
      parsePatchFiles(
        [
          "--- extra.txt\n",
          "+++ extra.txt\n",
          "@@ -1 +1 @@\n",
          "-old line\n",
          "+new line\n",
          "-extra old line\n",
        ].join(""),
        { throwOnError: true },
      ),
    ).toThrow("hunk has more lines than expected");
  });

  test("throws when a fake unified header creates a file without hunks", () => {
    expect(() =>
      parsePatchFiles(
        [
          "--- markers.txt\n",
          "+++ markers.txt\n",
          "@@ -1 +1 @@\n",
          "--- old marker\n",
          "+++ new marker\n",
          "--- fake-old-marker\n",
          "+++ fake-new-marker\n",
        ].join(""),
        { throwOnError: true },
      ),
    ).toThrow("unified file has no hunks");
  });
});

describe("parsePatch: format-patch & patch metadata", () => {
  test("captures pre-file patch metadata and ignores hunk-looking text there", () => {
    const patches = parsePatchFiles(
      [
        "Patch metadata mentions @@ -1 +1 @@ before the file header.\n",
        "@@ -1 +1 @@ is here.\n",
        "\n",
        "--- metadata.txt\n",
        "+++ metadata.txt\n",
        "@@ -1 +1 @@\n",
        "-old line\n",
        "+new line\n",
      ].join(""),
      { throwOnError: true },
    );

    expect(patches[0].patchMetadata).toBe(
      "Patch metadata mentions @@ -1 +1 @@ before the file header.\n@@ -1 +1 @@ is here.\n\n",
    );
    expect(patches[0].files).toHaveLength(1);
    expect(patches[0].files[0].name).toBe("metadata.txt");
  });

  test("ignores format-patch version trailers after the final hunk", () => {
    const patch = [
      "From 02a2e4e6806f7e8f3adf685fde57cc773196f206 Mon Sep 17 00:00:00 2001\n",
      'From: "Patch Fixture" <patch.fixture@example.invalid>\n',
      "Date: Tue, 5 May 2026 15:45:50 -0600\n",
      "Subject: [PATCH] example patch with version trailer\n",
      "\n",
      "---\n",
      " file.txt | 1 +\n",
      " 1 file changed, 1 insertion(+)\n",
      "\n",
      "diff --git a/file.txt b/file.txt\n",
      "index 626799f..8c1202a 100644\n",
      "--- a/file.txt\n",
      "+++ b/file.txt\n",
      "@@ -1,2 +1,3 @@\n",
      " line one\n",
      "+line two\n",
      " line three\n",
      "-- \n",
      "2.52.0\n",
    ].join("");
    const patches = parsePatchFiles(patch);

    expect(patches).toHaveLength(1);
    expect(patches[0].patchMetadata).toContain("From 02a2e4e6");
    const file = singleFile([patches[0]]);
    expect(file.hunks[0].additionLines).toBe(1);
    expect(file.hunks[0].deletionLines).toBe(0);
    expect(file.additionLines).toEqual(["line one\n", "line two\n", "line three\n"]);
    expectValidDiff([patches[0]]);
  });

  test("splits multi-commit format-patch bundles into separate parsed patches", () => {
    const one = "From aaaaa first patch\n" + createGitFilePatch("one.txt");
    const two = "From bbbbb second patch\n" + createGitFilePatch("two.txt");
    const patches = parsePatchFiles(one + "\n" + two, {
      cacheKeyPrefix: "prefix-0:1",
    });

    expect(patches).toHaveLength(2);
    expect(patches[0].files.map((f) => f.name)).toEqual(["one.txt"]);
    expect(patches[1].files.map((f) => f.name)).toEqual(["two.txt"]);
    const keys = patches.map((p) => p.files.map((f) => f.cacheKey));
    expect(keys).toEqual([
      ['ck1:["patch-file","prefix-0:1","0","0"]'],
      ['ck1:["patch-file","prefix-0:1","1","0"]'],
    ]);
  });
});

describe("parsePatch: content edge cases", () => {
  test("preserves leading BOM characters in parsed hunk lines", () => {
    const file = singleFile(
      parsePatchFiles(
        [
          "diff --git a/bom.txt b/bom.txt\n",
          "index 1111111..2222222 100644\n",
          "--- a/bom.txt\n",
          "+++ b/bom.txt\n",
          "@@ -1 +1 @@\n",
          "-\uFEFFold\n",
          "+\uFEFFnew\n",
        ].join(""),
      ),
    );
    expect(file.deletionLines[0]).toBe("\uFEFFold\n");
    expect(file.additionLines[0]).toBe("\uFEFFnew\n");
  });

  test("preserves lone surrogate characters in parsed hunk lines", () => {
    const file = singleFile(
      parsePatchFiles(
        [
          "diff --git a/surrogate.txt b/surrogate.txt\n",
          "index 1111111..2222222 100644\n",
          "--- a/surrogate.txt\n",
          "+++ b/surrogate.txt\n",
          "@@ -1 +1 @@\n",
          "-old\ud800\n",
          "+new\ud800\n",
        ].join(""),
      ),
    );
    expect(file.deletionLines[0]).toBe("old\ud800\n");
    expect(file.additionLines[0]).toBe("new\ud800\n");
  });

  test("parses deleted SQL comment lines as hunk content in unified patches", () => {
    const patches = parsePatchFiles(
      [
        "--- sql/test.sql\n",
        "+++ sql/test.sql\n",
        "@@ -1,5 +1,4 @@\n",
        " -- This is a test sql file\n",
        "--- This is an sql comment\n",
        " \n",
        " CREATE TABLE users (\n",
        " id BIGSERIAL PRIMARY KEY,\n",
      ].join(""),
      { throwOnError: true },
    );
    const file = singleFile(patches);
    expect(file.name).toBe("sql/test.sql");
    expect(file.deletionLines).toEqual([
      "-- This is a test sql file\n",
      "-- This is an sql comment\n",
      "\n",
      "CREATE TABLE users (\n",
      "id BIGSERIAL PRIMARY KEY,\n",
    ]);
    expect(file.additionLines).toEqual([
      "-- This is a test sql file\n",
      "\n",
      "CREATE TABLE users (\n",
      "id BIGSERIAL PRIMARY KEY,\n",
    ]);
  });

  test("handles final blank lines (empty content becomes a newline)", () => {
    const file = singleFile(
      parsePatchFiles(
        [
          "diff --git a/blank.txt b/blank.txt\n",
          "index 1111111..2222222 100644\n",
          "--- a/blank.txt\n",
          "+++ b/blank.txt\n",
          "@@ -1,3 +1,3 @@\n",
          " a\n",
          "-\n",
          "+\n",
          " b\n",
        ].join(""),
      ),
    );
    expect(file.deletionLines).toEqual(["a\n", "\n", "b\n"]);
    expect(file.additionLines).toEqual(["a\n", "\n", "b\n"]);
  });

  test("sets noEOFCR flags from `\\ No newline at end of file` markers", () => {
    const file = singleFile(
      parsePatchFiles(
        [
          "--- f.txt\n",
          "+++ f.txt\n",
          "@@ -1,2 +1,2 @@\n",
          " context\n",
          "-old\n",
          "\\ No newline at end of file\n",
          "+new\n",
          "\\ No newline at end of file\n",
        ].join(""),
      ),
    );
    const hunk = file.hunks[0];
    expect(hunk.noEOFCRDeletions).toBe(true);
    expect(hunk.noEOFCRAdditions).toBe(true);
    // Partial arrays have the trailing newline trimmed on the marked line.
    expect(file.deletionLines).toEqual(["context\n", "old"]);
    expect(file.additionLines).toEqual(["context\n", "new"]);
  });
});

describe("parsePatch: large patches & invariants", () => {
  test("geometry invariants hold on a large synthetic multi-hunk patch", () => {
    const oldLines: string[] = [];
    const newLines: string[] = [];
    for (let i = 1; i <= 2000; i++) {
      oldLines.push(`line ${i} = foo(${i})\n`);
      if (i % 50 === 0) {
        newLines.push(`line ${i} = bar(${i})\n`);
      } else {
        newLines.push(`line ${i} = foo(${i})\n`);
      }
    }
    const oldContents = oldLines.join("");
    const newContents = newLines.join("");

    const patch = createTwoFilesPatch(
      "src/gen.ts",
      "src/gen.ts",
      oldContents,
      newContents,
      undefined,
      undefined,
      { context: 3 },
    );
    expect(patch.split("\n").length).toBeGreaterThan(100);

    const patches = parsePatchFiles(patch);
    const result = verifyFileDiffHunkValues(singleFile(patches));
    expect(result.errors).toEqual([]);

    // Patch-only (partial) content: every parsed line must be a literal
    // copy from the source file (context and change lines alike).
    const file = singleFile(patches);
    expect(file.isPartial).toBe(true);
    expect(file.hunks.length).toBeGreaterThan(1);
    expect(file.deletionLines.length).toBeGreaterThan(0);
    expect(file.additionLines.length).toBeGreaterThan(0);
    const oldSet = new Set(oldLines);
    const newSet = new Set(newLines);
    expect(file.deletionLines.every((line) => oldSet.has(line))).toBe(true);
    expect(file.additionLines.every((line) => newSet.has(line))).toBe(true);
  });

  test("parsePatch is an alias of parsePatchFiles", () => {
    const viaAlias = parsePatch(createGitFilePatch("alias.txt"));
    const viaFull = parsePatchFiles(createGitFilePatch("alias.txt"));
    expect(patchDigest(viaAlias)).toEqual(patchDigest(viaFull));
  });
});

describe("parsePatch: cache keys", () => {
  test("assigns deterministic per-file cache keys for a prefix", () => {
    const pairs = parsePatchFiles(createGitFilePatch("one.txt") + createGitFilePatch("two.txt"), {
      cacheKeyPrefix: "prefix",
    });
    // Keys carry the patch index (0) and the file index within that patch.
    expect(pairs[0].files.map((f) => f.cacheKey)).toEqual([
      'ck1:["patch-file","prefix","0","0"]',
      'ck1:["patch-file","prefix","0","1"]',
    ]);
  });

  test("keeps a direct processFile cache key authoritative", () => {
    const file = processFile(createGitFilePatch("direct.txt"), {
      cacheKey: "caller:key-0-0:hydrated",
      isGitDiff: true,
      throwOnError: true,
    });
    expect(file?.cacheKey).toBe("caller:key-0-0:hydrated");
  });
});
