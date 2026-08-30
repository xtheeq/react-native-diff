/**
 * Full-file diffing entry point (`before`/`after` file contents).
 *
 * Generates a unified patch with jsdiff's `createTwoFilesPatch` and feeds it
 * through the **same** parser as `parsePatchFiles`, guaranteeing one canonical
 * model and one set of edge-case behaviors (GUIDE §7).
 */

import { createTwoFilesPatch } from "diff";
import type { CreatePatchOptionsNonabortable } from "diff";

import { composeCacheKey } from "./cache";
import type { DiffFile, FileContents } from "./model";
import { processFile } from "./parse-patch";

const MISSING_FILE_NAME = "/dev/null";

/** Options for `parseDiffFromFile`. Forwarded to `createTwoFilesPatch`. */
export interface ParseDiffFromFileOptions extends CreatePatchOptionsNonabortable {
  /** Passed through to the parser; see `ParsePatchOptions.throwOnError`. */
  throwOnError?: boolean;
  /** Caller-controlled identity for caching; overrides derived keys. */
  cacheKey?: string;
}

/**
 * Parses a diff from two file contents objects. `oldFile` or `newFile` may be
 * null to produce `new`-file / `deleted`-file diffs.
 *
 * The resulting model has `isPartial = false`: `additionLines`/`deletionLines`
 * hold the complete file contents, so unchanged context can be expanded later.
 */
export function parseDiffFromFile(
  oldFile: FileContents | null,
  newFile: FileContents | null,
  options: ParseDiffFromFileOptions = {},
): DiffFile {
  if (oldFile === null && newFile === null) {
    throw new Error("parseDiffFromFile: You must pass oldFile, newFile, or both");
  }

  const resolvedOldFile = oldFile ?? createMissingFile();
  const resolvedNewFile = newFile ?? createMissingFile();
  const { throwOnError = false, cacheKey, ...patchOptions } = options;
  const patch = createTwoFilesPatch(
    resolvedOldFile.name,
    resolvedNewFile.name,
    resolvedOldFile.contents,
    resolvedNewFile.contents,
    resolvedOldFile.header,
    resolvedNewFile.header,
    patchOptions,
  );

  const fileData = processFile(patch, {
    cacheKey:
      cacheKey ??
      (() => {
        const oldCacheKey = oldFile?.cacheKey;
        const newCacheKey = newFile?.cacheKey;
        return oldCacheKey != null && newCacheKey != null
          ? composeCacheKey("diff", oldCacheKey, newCacheKey)
          : undefined;
      })(),
    oldFile: resolvedOldFile,
    newFile: resolvedNewFile,
    throwOnError,
  });
  if (fileData == null) {
    throw new Error(
      "parseDiffFromFile: diff generation failed -- if the files are identical the header may be malformed",
    );
  }
  if (oldFile === null) {
    fileData.type = "new";
    fileData.prevName = undefined;
  } else if (newFile === null) {
    fileData.type = "deleted";
    fileData.prevName = undefined;
  }
  // An explicit language override travels through to the model.
  const language = newFile?.lang ?? (newFile === null ? oldFile?.lang : undefined);
  if (language != null) {
    fileData.lang = language;
  }
  return fileData;
}

function createMissingFile(): FileContents {
  return { name: MISSING_FILE_NAME, contents: "" };
}
