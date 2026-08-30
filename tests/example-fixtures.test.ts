import { describe, expect, test, vi } from "vite-plus/test";

import { samplePatch, oldContents, newContents } from "../example-expo/src/diffs";
import { parsePatchFiles } from "../src/parse-patch";
import { parseDiffFromFile } from "../src/from-content";
import { verifyPatchHunkValues } from "./helpers/invariant";

describe("example fixtures are well-formed", () => {
  test("samplePatch parses with zero declared/parsed mismatches (no repair logs)", () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const patches = parsePatchFiles(samplePatch);
      expect(consoleError).not.toHaveBeenCalled();
      expect(verifyPatchHunkValues(patches).errors).toEqual([]);
      const file = patches[0].files[0];
      expect(file.name).toBe("src/demo/calc.ts");
      expect(file.hunks).toHaveLength(2);
    } finally {
      consoleError.mockRestore();
    }
  });

  test("full-file pair round-trips through parseDiffFromFile invariantly", () => {
    const diff = parseDiffFromFile(
      { name: "src/demo/calc.ts", contents: oldContents },
      { name: "src/demo/calc.ts", contents: newContents },
    );
    expect(diff.isPartial).toBe(false);
    expect(diff.hunks.length).toBeGreaterThan(0);
    expect(verifyPatchHunkValues([{ files: [diff] }]).errors).toEqual([]);
  });
});
