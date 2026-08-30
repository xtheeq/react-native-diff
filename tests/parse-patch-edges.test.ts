import { describe, expect, test } from "vite-plus/test";

import { parsePatchFiles, processFile } from "../src/parse-patch";
import { expectValidDiff } from "./helpers/invariant";

describe("parsePatch: handling of degenerate inputs", () => {
  test("an empty patch parses to one empty parsed patch", () => {
    const patches = parsePatchFiles("");
    expect(patches).toHaveLength(1);
    expect(patches[0].files).toHaveLength(0);
    expect(patches[0].patchMetadata).toBe("");
  });

  test("a metadata-only blob becomes patchMetadata with no files", () => {
    const prose = "Subject: nothing here\n\nJust prose and no diff.\n";
    const patches = parsePatchFiles(prose);
    expect(patches).toHaveLength(1);
    expect(patches[0].files).toHaveLength(0);
    expect(patches[0].patchMetadata).toBe(prose);
  });

  test("parses CRLF newline patches", () => {
    const patch = [
      "--- f\r\n",
      "+++ f\r\n",
      "@@ -1,2 +1,2 @@\r\n",
      " keep\r\n",
      "-old\r\n",
      "+new\r\n",
    ].join("");
    const file = parsePatchFiles(patch)[0].files[0];
    expect(file.name).toBe("f");
    expect(file.deletionLines).toEqual(["keep\r\n", "old\r\n"]);
    expect(file.additionLines).toEqual(["keep\r\n", "new\r\n"]);
    expectValidDiff(file);
  });

  test("single-line fragments without trailing newlines parse", () => {
    const file = processFile("--- f\n+++ f\n@@ -1 +1 @@\n-old\n+new\n");
    expect(file?.deletionLines).toEqual(["old\n"]);
    expect(file?.additionLines).toEqual(["new\n"]);
  });
});

describe("parsePatch: git metadata variants", () => {
  test("mode-only change (old mode/new mode)", () => {
    const file = parsePatchFiles(
      [
        "diff --git a/exec.sh b/exec.sh\n",
        "old mode 100644\n",
        "new mode 100755\n",
        "index 1111111..2222222\n",
        "--- a/exec.sh\n",
        "+++ b/exec.sh\n",
        "@@ -1 +1 @@\n",
        "-echo\n",
        "+echo\n",
      ].join(""),
    )[0].files[0];
    expect(file.mode).toBe("100755");
    expect(file.prevMode).toBe("100644");
    expectValidDiff(file);
  });

  test("index line without a mode leaves mode unset", () => {
    const file = parsePatchFiles(
      [
        "diff --git a/f.txt b/f.txt\n",
        "index 1111111..2222222\n",
        "--- a/f.txt\n",
        "+++ b/f.txt\n",
        "@@ -1 +1 @@\n",
        "-a\n",
        "+b\n",
      ].join(""),
    )[0].files[0];
    expect(file.mode).toBeUndefined();
    expect(file.prevObjectId).toBe("1111111");
    expect(file.newObjectId).toBe("2222222");
  });

  test("rename of a subdirectory path keeps the full path in name", () => {
    const file = parsePatchFiles(
      [
        "diff --git a/src/old.ts b/src/new.ts\n",
        "similarity index 90%\n",
        "rename from src/old.ts\n",
        "rename to src/new.ts\n",
        "index 111..222 100644\n",
        "--- a/src/old.ts\n",
        "+++ b/src/new.ts\n",
        "@@ -1 +1 @@\n",
        "-old\n",
        "+new\n",
      ].join(""),
    )[0].files[0];
    expect(file.name).toBe("src/new.ts");
    expect(file.prevName).toBe("src/old.ts");
    expect(file.type).toBe("rename-changed");
  });
});
