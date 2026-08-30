import { describe, expect, test } from "vite-plus/test";

import { parseDiffFromFile } from "../src/from-content";
import { LruCache, parsePatch, processFile } from "../src/index";
import type { DiffFile } from "../src/model";

const GIT_PATCH = [
  "diff --git a/f.ts b/f.ts\n",
  "index 111..222 100644\n",
  "--- a/f.ts\n",
  "+++ b/f.ts\n",
  "@@ -1 +1 @@\n",
  "-old\n",
  "+new\n",
].join("");

function firstFile(patches: ReturnType<typeof parsePatch>): DiffFile {
  const patch = patches[0];
  if (patch == null || patch.files[0] == null) {
    throw new Error("expected a parsed file");
  }
  return patch.files[0];
}

describe("public API smoke test", () => {
  test("exports parse/serialize helpers that work together", () => {
    const fromPatch = firstFile(parsePatch(GIT_PATCH));
    expect(fromPatch.name).toBe("f.ts");
    expect(fromPatch.additionLines).toEqual(["new\n"]);

    const fromFile = parseDiffFromFile(
      { name: "f.ts", contents: "old\n" },
      { name: "f.ts", contents: "new\n" },
    );
    expect(fromFile.isPartial).toBe(false);
    expect(fromFile.additionLines).toEqual(["new\n"]);

    const direct = processFile(GIT_PATCH);
    expect(direct?.hunks[0].additionCount).toBe(1);
  });

  test("exports a working LruCache", () => {
    const cache = new LruCache<string, number>(1);
    cache.set("a", 1);
    cache.set("b", 2);
    expect(cache.get("a")).toBeUndefined();
    expect(cache.get("b")).toBe(2);
  });
});
