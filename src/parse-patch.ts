/**
 * Hand-rolled unified/git diff parser producing the pure `DiffFile` model.
 *
 * Ported from the reference implementation's `parsePatchFiles.ts`, which is
 * deliberately hand-rolled because generic patch parsers are too lenient for
 * AI-generated and otherwise corrupted diffs. Two non-negotiable behaviors:
 *
 * - Hunk headers are parsed with a hand-rolled integer scanner, not regex.
 * - Declared hunk ranges that disagree with parsed body lines are **repaired**
 *   (counts and boundary starts recomputed) instead of throwing — matching the
 *   reference's `throwOnError = false` recover-and-log policy.
 *
 * The reference's `detachString` memory optimization is intentionally dropped
 * (`TextEncoder.encodeInto` is not guaranteed on Hermes; see GUIDE §5).
 */

import type {
  ChangeBlock,
  ContextBlock,
  DiffFile,
  FileContents,
  Hunk,
  ParsedPatch,
  ParsePatchOptions,
} from "./model";
import { composeCacheKey } from "./cache";
import { splitFileContents, splitWithNewlines, trimLineEnd } from "./lines";
import { realignChangeContentBySimilarity } from "./parse-patch-realign";

// ---------------------------------------------------------------------------
// Regexes (same shapes as the reference `constants.ts`)
// ---------------------------------------------------------------------------

/** Splits a format-patch bundle at commit boundaries. */
const COMMIT_METADATA_SPLIT: RegExp = /(?=^From [a-f0-9]+ .+$)/m;
/** Splits a git patch at `diff --git` boundaries. */
const GIT_DIFF_FILE_BREAK_REGEX: RegExp = /(?=^diff --git)/gm;
const FILENAME_HEADER_REGEX: RegExp = /^(---|\+\+\+)\s+([^\t\r\n]+)/;
const FILENAME_HEADER_REGEX_GIT: RegExp = /^(---|\+\+\+)\s+[ab]\/([^\t\r\n]+)/;
const ALTERNATE_FILE_NAMES_GIT: RegExp =
  /^diff --git (?:"a\/(.+?)"|a\/(.+?)) (?:"b\/(.+?)"|b\/(.+?))$/;
const INDEX_LINE_METADATA: RegExp = /^index ([0-9a-f]+)\.\.([0-9a-f]+)(?: (\d+))?$/i;

// ---------------------------------------------------------------------------
// Boundaries
// ---------------------------------------------------------------------------

/** Converts a unified hunk side's start/count into its consumed-file range. */
export function getHunkSideStartBoundary(start: number, count: number): number {
  return start - (count === 0 ? 0 : 1);
}

export function getHunkSideEndBoundary(start: number, count: number): number {
  return getHunkSideStartBoundary(start, count) + count;
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export interface ParsePatchFilesOptions extends ParsePatchOptions {
  /** Prefix for collision-safe per-file cache keys. */
  cacheKeyPrefix?: string;
}

export interface ProcessFileOptions {
  cacheKey?: string;
  isGitDiff?: boolean;
  oldFile?: FileContents;
  newFile?: FileContents;
  throwOnError?: boolean;
}

/**
 * Parses a patch file string into an array of parsed patches (one per commit
 * when the input carries format-patch commit metadata).
 */
export function parsePatchFiles(data: string, options: ParsePatchFilesOptions = {}): ParsedPatch[] {
  const { throwOnError = false, cacheKeyPrefix } = options;
  const patches: ParsedPatch[] = [];
  const rawPatches = hasCommitMetadataBoundary(data) ? data.split(COMMIT_METADATA_SPLIT) : [data];
  for (const patch of rawPatches) {
    try {
      patches.push(
        _processPatch(
          patch,
          cacheKeyPrefix,
          throwOnError,
          cacheKeyPrefix != null ? patches.length : undefined,
        ),
      );
    } catch (error) {
      if (throwOnError) {
        throw error;
      } else {
        console.error(error);
      }
    }
  }
  return patches;
}

/** Alias matching the guide's `parsePatch(patch, { throwOnError })`. */
export function parsePatch(data: string, options: ParsePatchOptions = {}): ParsedPatch[] {
  return parsePatchFiles(data, options);
}

/**
 * Parses a patch string (possibly multi-file) into a single `ParsedPatch`.
 */
export function processPatch(data: string, options: ParsePatchFilesOptions = {}): ParsedPatch {
  const { throwOnError = false, cacheKeyPrefix } = options;
  return _processPatch(data, cacheKeyPrefix, throwOnError);
}

/**
 * Parses a single file-diff string into a `DiffFile`, detecting git vs
 * unified format. Undefined when the string contains no parseable file.
 */
export function processFile(
  fileDiffString: string,
  options: ProcessFileOptions = {},
): DiffFile | undefined {
  return _processFile(fileDiffString, options);
}

// ---------------------------------------------------------------------------
// Implementation
// ---------------------------------------------------------------------------

function _processPatch(
  data: string,
  cacheKeyPrefix?: string,
  throwOnError = false,
  patchIndex?: number,
): ParsedPatch {
  const isGitDiff = isGitDiffPatch(data);
  const rawFiles = isGitDiff ? splitGitDiffFiles(data) : splitUnifiedDiffFiles(data);
  let patchMetadata: string | undefined;
  const files: DiffFile[] = [];
  for (const fileOrPatchMetadata of rawFiles) {
    if (isGitDiff && !GIT_DIFF_FILE_BREAK_REGEX.test(fileOrPatchMetadata)) {
      if (patchMetadata == null) {
        patchMetadata = fileOrPatchMetadata;
      } else {
        if (throwOnError) {
          throw new Error("parsePatchContent: unknown file blob");
        } else {
          console.error("parsePatchContent: unknown file blob:", fileOrPatchMetadata);
        }
      }
      // Introductory metadata from the patch (or a corrupted diff format).
      continue;
    } else if (!isGitDiff && !startsWithUnifiedDiffFileHeader(fileOrPatchMetadata)) {
      if (patchMetadata == null) {
        patchMetadata = fileOrPatchMetadata;
      } else {
        if (throwOnError) {
          throw new Error("parsePatchContent: unknown file blob");
        } else {
          console.error("parsePatchContent: unknown file blob:", fileOrPatchMetadata);
        }
      }
      continue;
    }
    const currentFile = _processFile(fileOrPatchMetadata, {
      cacheKey:
        cacheKeyPrefix != null
          ? patchIndex == null
            ? composeCacheKey("patch-file", cacheKeyPrefix, String(files.length))
            : composeCacheKey(
                "patch-file",
                cacheKeyPrefix,
                String(patchIndex),
                String(files.length),
              )
          : undefined,
      isGitDiff,
      throwOnError,
    });
    if (currentFile != null) {
      files.push(currentFile);
    }
  }
  return { patchMetadata, files };
}

function _processFile(
  fileDiffString: string,
  {
    cacheKey,
    isGitDiff = isGitDiffPatch(fileDiffString),
    oldFile,
    newFile,
    throwOnError = false,
  }: ProcessFileOptions = {},
): DiffFile | undefined {
  let lastHunkEnd = 0;
  const hunks = splitAtLinePrefix(fileDiffString, "@@ ");
  let currentFile: DiffFile | undefined;
  const isPartial = oldFile == null || newFile == null;
  let deletionLineIndex = 0;
  let additionLineIndex = 0;
  for (const hunk of hunks) {
    const lines = splitWithNewlines(hunk);
    const firstLine = lines[0];
    if (firstLine == null) {
      if (throwOnError) {
        throw new Error("parsePatchContent: invalid hunk");
      } else {
        console.error("parsePatchContent: invalid hunk", hunk);
      }
      continue;
    }
    const fileHeader = parseHunkHeader(firstLine);
    let additionLines = 0;
    let deletionLines = 0;
    // Setup currentFile on the first blob (headers, not a hunk).
    if (fileHeader == null || currentFile == null) {
      if (currentFile != null) {
        if (throwOnError) {
          throw new Error("parsePatchContent: Invalid hunk");
        } else {
          console.error("parsePatchContent: Invalid hunk", hunk);
        }
        continue;
      }
      currentFile = {
        name: "",
        type: "change",
        hunks: [],
        splitLineCount: 0,
        unifiedLineCount: 0,
        isPartial,
        additionLines:
          !isPartial && oldFile != null && newFile != null
            ? splitFileContents(newFile.contents)
            : [],
        deletionLines:
          !isPartial && oldFile != null && newFile != null
            ? splitFileContents(oldFile.contents)
            : [],
        cacheKey,
      };
      // If either file is technically empty, empty the respective arrays.
      if (currentFile.additionLines.length === 1 && newFile?.contents === "") {
        currentFile.additionLines.length = 0;
      }
      if (currentFile.deletionLines.length === 1 && oldFile?.contents === "") {
        currentFile.deletionLines.length = 0;
      }

      for (const line of lines) {
        if (line.startsWith("diff --git")) {
          const filenameMatch = line.trim().match(ALTERNATE_FILE_NAMES_GIT);
          const prevName = filenameMatch?.[1] ?? filenameMatch?.[2];
          const name = filenameMatch?.[3] ?? filenameMatch?.[4];
          if (prevName == null || name == null) {
            if (throwOnError) {
              throw new Error("parsePatchContent: invalid git diff header");
            } else {
              console.error("parsePatchContent: invalid git diff header", line);
            }
            continue;
          }
          currentFile.name = name.trim();
          if (prevName !== name) {
            currentFile.prevName = prevName.trim();
          }
          continue;
        }

        const filenameMatch =
          line.startsWith("---") || line.startsWith("+++")
            ? line.match(isGitDiff ? FILENAME_HEADER_REGEX_GIT : FILENAME_HEADER_REGEX)
            : null;
        if (filenameMatch != null) {
          const [, type, fileName] = filenameMatch;
          if (type === "---" && fileName !== "/dev/null") {
            currentFile.prevName = fileName.trim();
            currentFile.name = fileName.trim();
          } else if (type === "+++" && fileName !== "/dev/null") {
            currentFile.name = fileName.trim();
          }
        }
        // Git diffs carry additional metadata we can pull from.
        else if (isGitDiff) {
          if (line.startsWith("new mode ")) {
            currentFile.mode = line.slice("new mode".length).trim();
          }
          if (line.startsWith("old mode ")) {
            currentFile.prevMode = line.slice("old mode".length).trim();
          }
          if (line.startsWith("new file mode")) {
            currentFile.type = "new";
            currentFile.mode = line.slice("new file mode".length).trim();
          }
          if (line.startsWith("deleted file mode")) {
            currentFile.type = "deleted";
            currentFile.mode = line.slice("deleted file mode".length).trim();
          }
          if (line.startsWith("similarity index")) {
            if (line.startsWith("similarity index 100%")) {
              currentFile.type = "rename-pure";
            } else {
              currentFile.type = "rename-changed";
            }
          }
          if (line.startsWith("index ")) {
            const [, prevObjectId, newObjectId, mode] =
              line.trim().match(INDEX_LINE_METADATA) ?? [];
            if (prevObjectId != null) {
              currentFile.prevObjectId = prevObjectId;
            }
            if (newObjectId != null) {
              currentFile.newObjectId = newObjectId;
            }
            if (mode != null) {
              currentFile.mode = mode;
            }
          }
          // Pure renames have no --- and +++ lines.
          if (line.startsWith("rename from ")) {
            currentFile.prevName = line.slice("rename from ".length).trim();
          }
          if (line.startsWith("rename to ")) {
            currentFile.name = line.slice("rename to ".length).trim();
          }
        }
      }
      continue;
    }

    // Otherwise, parse out the hunk itself.
    let currentContent: ContextBlock | ChangeBlock | undefined;
    let lastLineType: "context" | "addition" | "deletion" | undefined;

    // Strip trailing bare newlines (format-patch separators between commits).
    while (
      lines.length > 0 &&
      (lines[lines.length - 1] === "\n" ||
        lines[lines.length - 1] === "\r" ||
        lines[lines.length - 1] === "\r\n" ||
        lines[lines.length - 1] === "")
    ) {
      lines.pop();
    }

    const { additionStart, deletionStart } = fileHeader;
    deletionLineIndex = isPartial ? deletionLineIndex : deletionStart - 1;
    additionLineIndex = isPartial ? additionLineIndex : additionStart - 1;

    const hunkData: Hunk = {
      collapsedBefore: 0,

      splitLineCount: 0,
      splitLineStart: 0,

      unifiedLineCount: 0,
      unifiedLineStart: 0,

      additionCount: fileHeader.additionCount,
      additionStart,
      additionLines: 0,

      deletionCount: fileHeader.deletionCount,
      deletionStart,
      deletionLines: 0,

      deletionLineIndex,
      additionLineIndex,

      hunkContent: [],
      hunkContext: fileHeader.hunkContext,
      hunkSpecs: firstLine,

      noEOFCRAdditions: false,
      noEOFCRDeletions: false,
    };

    // Process each line of the hunk.
    let parsedAdditionLines = 0;
    let parsedDeletionLines = 0;
    for (let lineIndex = 1; lineIndex < lines.length; lineIndex++) {
      const rawLine = lines[lineIndex];
      if (
        parsedAdditionLines >= hunkData.additionCount &&
        parsedDeletionLines >= hunkData.deletionCount &&
        !rawLine.startsWith("\\")
      ) {
        const isUnexpectedBodyLine =
          isHunkBodyLine(rawLine) && !isFormatPatchVersionSeparator(rawLine);
        if (!isUnexpectedBodyLine) {
          break;
        }
        if (throwOnError) {
          throw new Error("parsePatchContent: hunk has more lines than expected");
        }
      }

      const firstChar = rawLine[0];
      // Salvage stray blank lines / corrupted lines in forgiving mode.
      if (firstChar !== "+" && firstChar !== "-" && firstChar !== " " && firstChar !== "\\") {
        if (throwOnError) {
          throw new Error("parsePatchContent: invalid hunk line");
        }
        console.error(`parseLineType: Invalid firstChar: "${firstChar}", full line: "${rawLine}"`);
        console.error("processFile: invalid rawLine:", rawLine);
        continue;
      }

      const type = parseRawLineType(firstChar);
      if (type === "addition") {
        if (throwOnError && parsedAdditionLines >= hunkData.additionCount) {
          throw new Error("parsePatchContent: hunk has too many addition lines");
        }
        const line = getParsedLineContent(rawLine);
        if (currentContent == null || currentContent.type !== "change") {
          currentContent = createContentGroup("change", deletionLineIndex, additionLineIndex);
          hunkData.hunkContent.push(currentContent);
        }
        additionLineIndex++;
        parsedAdditionLines++;
        if (isPartial) {
          currentFile.additionLines.push(line);
        }
        currentContent.additions++;
        additionLines++;
        lastLineType = "addition";
      } else if (type === "deletion") {
        if (throwOnError && parsedDeletionLines >= hunkData.deletionCount) {
          throw new Error("parsePatchContent: hunk has too many deletion lines");
        }
        const line = getParsedLineContent(rawLine);
        if (currentContent == null || currentContent.type !== "change") {
          currentContent = createContentGroup("change", deletionLineIndex, additionLineIndex);
          hunkData.hunkContent.push(currentContent);
        }
        deletionLineIndex++;
        parsedDeletionLines++;
        if (isPartial) {
          currentFile.deletionLines.push(line);
        }
        currentContent.deletions++;
        deletionLines++;
        lastLineType = "deletion";
      } else if (type === "context") {
        if (
          throwOnError &&
          (parsedDeletionLines >= hunkData.deletionCount ||
            parsedAdditionLines >= hunkData.additionCount)
        ) {
          throw new Error("parsePatchContent: hunk has too many context lines");
        }
        const line = getParsedLineContent(rawLine);
        if (currentContent == null || currentContent.type !== "context") {
          currentContent = createContentGroup("context", deletionLineIndex, additionLineIndex);
          hunkData.hunkContent.push(currentContent);
        }
        additionLineIndex++;
        deletionLineIndex++;
        parsedAdditionLines++;
        parsedDeletionLines++;
        if (isPartial) {
          currentFile.deletionLines.push(line);
          currentFile.additionLines.push(line);
        }
        currentContent.lines++;
        lastLineType = "context";
      } else if (type === "metadata" && currentContent != null) {
        if (currentContent.type === "context") {
          hunkData.noEOFCRAdditions = true;
          hunkData.noEOFCRDeletions = true;
        } else if (lastLineType === "deletion") {
          hunkData.noEOFCRDeletions = true;
        } else if (lastLineType === "addition") {
          hunkData.noEOFCRAdditions = true;
        }
        // Partial content from a diff: strip newlines manually from content.
        if (isPartial && (lastLineType === "addition" || lastLineType === "context")) {
          const lastIndex = currentFile.additionLines.length - 1;
          if (lastIndex >= 0) {
            currentFile.additionLines[lastIndex] = trimLineEnd(
              currentFile.additionLines[lastIndex],
            );
          }
        }
        if (isPartial && (lastLineType === "deletion" || lastLineType === "context")) {
          const lastIndex = currentFile.deletionLines.length - 1;
          if (lastIndex >= 0) {
            currentFile.deletionLines[lastIndex] = trimLineEnd(
              currentFile.deletionLines[lastIndex],
            );
          }
        }
      }
    }

    if (
      parsedAdditionLines !== hunkData.additionCount ||
      parsedDeletionLines !== hunkData.deletionCount
    ) {
      if (throwOnError) {
        throw new Error("parsePatchContent: hunk line count mismatch");
      }
      console.error(
        `parsePatchContent: hunk line count mismatch: "${trimLineEnd(firstLine)}", declared old/new ${hunkData.deletionCount}/${hunkData.additionCount}, parsed old/new ${parsedDeletionLines}/${parsedAdditionLines}`,
      );
      // Re-encode each original boundary using the repaired count. Zero-count
      // ranges use the boundary itself as their start; positive ranges use +1.
      const repairedAdditionStart =
        getHunkSideStartBoundary(hunkData.additionStart, hunkData.additionCount) +
        (parsedAdditionLines === 0 ? 0 : 1);
      const repairedDeletionStart =
        getHunkSideStartBoundary(hunkData.deletionStart, hunkData.deletionCount) +
        (parsedDeletionLines === 0 ? 0 : 1);

      // Hydrated hunks index into full-file line arrays, so their indexes must
      // move with repaired starts. Partial hunks index patch-built arrays.
      if (!isPartial) {
        const additionStartDelta = repairedAdditionStart - hunkData.additionStart;
        const deletionStartDelta = repairedDeletionStart - hunkData.deletionStart;
        hunkData.additionLineIndex += additionStartDelta;
        hunkData.deletionLineIndex += deletionStartDelta;
        for (const content of hunkData.hunkContent) {
          content.additionLineIndex += additionStartDelta;
          content.deletionLineIndex += deletionStartDelta;
        }
      }

      hunkData.additionStart = repairedAdditionStart;
      hunkData.deletionStart = repairedDeletionStart;
      hunkData.additionCount = parsedAdditionLines;
      hunkData.deletionCount = parsedDeletionLines;
    }

    hunkData.additionLines = additionLines;
    hunkData.deletionLines = deletionLines;

    hunkData.collapsedBefore = Math.max(
      getHunkSideStartBoundary(hunkData.additionStart, hunkData.additionCount) - lastHunkEnd,
      0,
    );
    currentFile.hunks.push(hunkData);
    lastHunkEnd = getHunkSideEndBoundary(hunkData.additionStart, hunkData.additionCount);
    for (const content of hunkData.hunkContent) {
      if (content.type === "context") {
        hunkData.splitLineCount += content.lines;
        hunkData.unifiedLineCount += content.lines;
      } else {
        hunkData.splitLineCount += Math.max(content.additions, content.deletions);
        hunkData.unifiedLineCount += content.deletions + content.additions;
      }
    }
    hunkData.splitLineStart = currentFile.splitLineCount + hunkData.collapsedBefore;
    hunkData.unifiedLineStart = currentFile.unifiedLineCount + hunkData.collapsedBefore;

    currentFile.splitLineCount += hunkData.collapsedBefore + hunkData.splitLineCount;
    currentFile.unifiedLineCount += hunkData.collapsedBefore + hunkData.unifiedLineCount;
  }
  if (currentFile == null) {
    return undefined;
  }
  if (throwOnError && isPartial && !isGitDiff && currentFile.hunks.length === 0) {
    throw new Error("parsePatchContent: unified file has no hunks");
  }

  // Account for collapsed lines after the final hunk.
  if (
    currentFile.hunks.length > 0 &&
    !isPartial &&
    currentFile.additionLines.length > 0 &&
    currentFile.deletionLines.length > 0
  ) {
    const lastHunk = currentFile.hunks[currentFile.hunks.length - 1];
    const lastHunkEnd = getHunkSideEndBoundary(lastHunk.additionStart, lastHunk.additionCount);
    const totalFileLines = currentFile.additionLines.length;
    const collapsedAfter = Math.max(totalFileLines - lastHunkEnd, 0);
    currentFile.splitLineCount += collapsedAfter;
    currentFile.unifiedLineCount += collapsedAfter;
  }

  // Non-git diffs need metadata susded out manually.
  if (!isGitDiff) {
    if (currentFile.prevName != null && currentFile.name !== currentFile.prevName) {
      if (currentFile.hunks.length > 0) {
        currentFile.type = "rename-changed";
      } else {
        currentFile.type = "rename-pure";
      }
    }
    // Sort of a hack for detecting deleted/added files.
    else if (
      (oldFile == null || oldFile.contents === "") &&
      newFile != null &&
      newFile.contents !== ""
    ) {
      currentFile.type = "new";
    } else if (
      oldFile != null &&
      oldFile.contents !== "" &&
      (newFile == null || newFile.contents === "")
    ) {
      currentFile.type = "deleted";
    }
  }
  if (currentFile.type !== "rename-pure" && currentFile.type !== "rename-changed") {
    currentFile.prevName = undefined;
  }
  // Pair change-block lines by similarity instead of the patch's positional
  // ordering.
  realignChangeContentBySimilarity(currentFile);
  return currentFile;
}

// ---------------------------------------------------------------------------
// Line/content helpers
// ---------------------------------------------------------------------------

function hasCommitMetadataBoundary(data: string): boolean {
  return data.startsWith("From ") || data.includes("\nFrom ");
}

function isGitDiffPatch(data: string): boolean {
  return data.startsWith("diff --git") || data.includes("\ndiff --git");
}

function splitGitDiffFiles(contents: string): string[] {
  return splitAtLinePrefix(contents, "diff --git");
}

function splitUnifiedDiffFiles(contents: string): string[] {
  if (contents.length === 0) {
    return [""];
  }

  const parts: string[] = [];
  let partStartIndex = 0;
  let lineStartIndex = 0;
  let remainingDeletionLines = 0;
  let remainingAdditionLines = 0;
  let hasOpenedUnifiedFile = false;

  while (lineStartIndex < contents.length) {
    const nextLineStartIndex = getNextLineStartIndex(contents, lineStartIndex);
    if (remainingDeletionLines <= 0 && remainingAdditionLines <= 0) {
      if (isUnifiedDiffFileHeaderAt(contents, lineStartIndex)) {
        if (lineStartIndex > partStartIndex) {
          parts.push(contents.slice(partStartIndex, lineStartIndex));
        }
        partStartIndex = lineStartIndex;
        hasOpenedUnifiedFile = true;
        lineStartIndex = getNextLineStartIndex(contents, nextLineStartIndex);
        continue;
      }

      if (hasOpenedUnifiedFile && contents.startsWith("@@ -", lineStartIndex)) {
        const fileHeader = parseHunkHeader(contents.slice(lineStartIndex, nextLineStartIndex));
        if (fileHeader != null) {
          remainingDeletionLines = fileHeader.deletionCount;
          remainingAdditionLines = fileHeader.additionCount;
        }
      }
      lineStartIndex = nextLineStartIndex;
      continue;
    }

    const firstChar = contents[lineStartIndex];
    if (firstChar === "\\") {
      lineStartIndex = nextLineStartIndex;
      continue;
    }

    if (firstChar === " ") {
      remainingDeletionLines = Math.max(remainingDeletionLines - 1, 0);
      remainingAdditionLines = Math.max(remainingAdditionLines - 1, 0);
    } else if (firstChar === "-") {
      remainingDeletionLines = Math.max(remainingDeletionLines - 1, 0);
    } else if (firstChar === "+") {
      remainingAdditionLines = Math.max(remainingAdditionLines - 1, 0);
    }
    lineStartIndex = nextLineStartIndex;
  }

  parts.push(contents.slice(partStartIndex));
  return parts;
}

function startsWithUnifiedDiffFileHeader(contents: string): boolean {
  return isUnifiedDiffFileHeaderAt(contents, 0);
}

function isUnifiedDiffFileHeaderAt(contents: string, lineStartIndex: number) {
  const nextLineStartIndex = getNextLineStartIndex(contents, lineStartIndex);
  return (
    isUnifiedDiffHeaderLineAt(contents, lineStartIndex, "---") &&
    isUnifiedDiffHeaderLineAt(contents, nextLineStartIndex, "+++")
  );
}

function isUnifiedDiffHeaderLineAt(
  contents: string,
  lineStartIndex: number,
  prefix: "---" | "+++",
): boolean {
  if (!contents.startsWith(prefix, lineStartIndex)) {
    return false;
  }

  const separator = contents[lineStartIndex + prefix.length];
  if (separator !== " " && separator !== "\t") {
    return false;
  }

  for (let index = lineStartIndex + prefix.length + 1; index < contents.length; index++) {
    const char = contents[index];
    if (char === "\n" || char === "\r") {
      break;
    }
    if (char !== " " && char !== "\t") {
      return true;
    }
  }
  return false;
}

function getNextLineStartIndex(contents: string, lineStartIndex: number): number {
  const newlineIndex = contents.indexOf("\n", lineStartIndex);
  return newlineIndex === -1 ? contents.length : newlineIndex + 1;
}

function isHunkBodyLine(line: string): boolean {
  const firstChar = line[0];
  return firstChar === "+" || firstChar === "-" || firstChar === " ";
}

function isFormatPatchVersionSeparator(line: string): boolean {
  if (!line.startsWith("--")) {
    return false;
  }

  for (let index = 2; index < line.length; index++) {
    const char = line[index];
    if (char !== " " && char !== "\t" && char !== "\n" && char !== "\r") {
      return false;
    }
  }
  return true;
}

interface ParsedHunkHeader {
  additionCount: number;
  additionStart: number;
  deletionCount: number;
  deletionStart: number;
  hunkContext?: string;
}

/**
 * Parses a hunk header with a hand-rolled integer scanner (`@@ -a,b +c,d @@`).
 * Returned counts default to 1 when the `,count` part is missing. This is
 * intentionally regex-free: AI-generated patches often corrupt ranges.
 */
function parseHunkHeader(line: string): ParsedHunkHeader | undefined {
  if (!line.startsWith("@@ -")) {
    return undefined;
  }

  let index = 4;
  const deletionStartResult = readPositiveInteger(line, index);
  if (deletionStartResult == null) {
    return undefined;
  }
  const deletionStart = deletionStartResult.value;
  index = deletionStartResult.endIndex;

  let deletionCount = 1;
  if (line[index] === ",") {
    const deletionCountResult = readPositiveInteger(line, index + 1);
    if (deletionCountResult == null) {
      return undefined;
    }
    deletionCount = deletionCountResult.value;
    index = deletionCountResult.endIndex;
  }

  if (line[index] !== " " || line[index + 1] !== "+") {
    return undefined;
  }
  index += 2;

  const additionStartResult = readPositiveInteger(line, index);
  if (additionStartResult == null) {
    return undefined;
  }
  const additionStart = additionStartResult.value;
  index = additionStartResult.endIndex;

  let additionCount = 1;
  if (line[index] === ",") {
    const additionCountResult = readPositiveInteger(line, index + 1);
    if (additionCountResult == null) {
      return undefined;
    }
    additionCount = additionCountResult.value;
    index = additionCountResult.endIndex;
  }

  if (line[index] !== " " || line[index + 1] !== "@" || line[index + 2] !== "@") {
    return undefined;
  }

  let hunkContext: string | undefined;
  const contextStartIndex = index + 3;
  if (line[contextStartIndex] === " ") {
    hunkContext = trimLineEnd(line.slice(contextStartIndex + 1));
  }

  return {
    additionCount,
    additionStart,
    deletionCount,
    deletionStart,
    hunkContext,
  };
}

function readPositiveInteger(
  value: string,
  startIndex: number,
): { value: number; endIndex: number } | undefined {
  let index = startIndex;
  let parsedValue = 0;
  for (; index < value.length; index++) {
    const digit = value.charCodeAt(index) - 48;
    if (digit < 0 || digit > 9) {
      break;
    }
    parsedValue = parsedValue * 10 + digit;
  }

  if (index === startIndex) {
    return undefined;
  }
  return { value: parsedValue, endIndex: index };
}

function splitAtLinePrefix(contents: string, prefix: string): string[] {
  if (contents.length === 0) {
    return [""];
  }

  const newlinePrefix = `\n${prefix}`;
  const firstBoundaryIndex = contents.startsWith(prefix)
    ? 0
    : findLinePrefixIndex(contents, newlinePrefix, 0);
  if (firstBoundaryIndex === -1) {
    return [contents];
  }

  const parts: string[] = [];
  if (firstBoundaryIndex > 0) {
    parts.push(contents.slice(0, firstBoundaryIndex));
  }

  let startIndex = firstBoundaryIndex;
  for (;;) {
    const nextBoundaryIndex = findLinePrefixIndex(contents, newlinePrefix, startIndex + 1);
    if (nextBoundaryIndex === -1) {
      break;
    }

    parts.push(contents.slice(startIndex, nextBoundaryIndex));
    startIndex = nextBoundaryIndex;
  }
  parts.push(contents.slice(startIndex));
  return parts;
}

/** Finds `newlinePrefix` at the START of a line (line-start anchored). */
function findLinePrefixIndex(contents: string, newlinePrefix: string, fromIndex: number): number {
  const index = contents.indexOf(newlinePrefix, fromIndex);
  return index === -1 ? -1 : index + 1;
}

function parseRawLineType(
  firstChar: string | undefined,
): "context" | "metadata" | "addition" | "deletion" {
  return firstChar === " "
    ? "context"
    : firstChar === "\\"
      ? "metadata"
      : firstChar === "+"
        ? "addition"
        : "deletion";
}

function getParsedLineContent(rawLine: string): string {
  const processedLine = rawLine.slice(1);
  // Empty content becomes a bare newline so the renderer can still highlight
  // and display the row (patch lines from strings vs files differ here).
  return processedLine === "" ? "\n" : processedLine;
}

function createContentGroup(
  type: "change",
  deletionLineIndex: number,
  additionLineIndex: number,
): ChangeBlock;
function createContentGroup(
  type: "context",
  deletionLineIndex: number,
  additionLineIndex: number,
): ContextBlock;
function createContentGroup(
  type: "change" | "context",
  deletionLineIndex: number,
  additionLineIndex: number,
): ChangeBlock | ContextBlock {
  if (type === "change") {
    return {
      type: "change",
      additions: 0,
      deletions: 0,
      additionLineIndex,
      deletionLineIndex,
    };
  }
  return {
    type: "context",
    lines: 0,
    additionLineIndex,
    deletionLineIndex,
  };
}
