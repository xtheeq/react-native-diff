/**
 * Pure, serializable diff model.
 *
 * Field names and semantics mirror the reference implementation
 * (`@pierre/diffs` FileDiffMetadata/Hunk model) so downstream algorithms
 * (row iteration, decorations, highlight slicing) can be ported verbatim.
 * The model is intentionally plain JSON: it keeps the parser cacheable,
 * testable, and transportable (see GUIDE §5).
 */

/**
 * The kind of change for a file in a diff.
 *
 * - `change`: content modified, name unchanged (the guide's "modified")
 * - `rename-pure`: renamed/moved with no content changes (100% similarity)
 * - `rename-changed`: renamed/moved and content also modified
 * - `new`: a new file was added
 * - `deleted`: an existing file was removed
 */
export type DiffFileType = "change" | "rename-pure" | "rename-changed" | "new" | "deleted";

/** Line types parseable from a patch body. */
export type HunkLineType = "context" | "expanded" | "addition" | "deletion" | "metadata";

/** Rendered-row line types (see GUIDE §5; produced by the rows layer). */
export type RenderedLineType =
  | "change-deletion"
  | "change-addition"
  | "context"
  | "context-expanded";

/**
 * A file's contents for full-file diffing via `parseDiffFromFile`.
 *
 * `name` is also used to infer the syntax-highlighting language later; set
 * `lang` to override inference.
 */
export interface FileContents {
  /** Filename used for display and language inference. */
  name: string;
  /** The raw text contents of the file. */
  contents: string;
  /** Explicit syntax-highlighting language override. */
  lang?: string;
  /** Optional header text passed to `createTwoFilesPatch`. */
  header?: string;
  /** Identifies the file for cache keys. */
  cacheKey?: string;
}

/**
 * A block of unchanged context lines within a hunk. A batch of lines
 * prefixed with a space ` ` are grouped together.
 */
export interface ContextBlock {
  type: "context";
  /** Number of unchanged lines in this context block. */
  lines: number;
  /** Zero-based index into `additionLines` where this block starts. */
  additionLineIndex: number;
  /** Zero-based index into `deletionLines` where this block starts. */
  deletionLineIndex: number;
}

/**
 * A block of changes (additions and/or deletions) within a hunk.
 * Consecutive `+` and `-` lines are grouped together.
 */
export interface ChangeBlock {
  type: "change";
  /** Number of lines prefixed with `-` in this block. */
  deletions: number;
  /** Zero-based index into `deletionLines` where the deleted lines start. */
  deletionLineIndex: number;
  /** Number of lines prefixed with `+` in this block. */
  additions: number;
  /** Zero-based index into `additionLines` where the added lines start. */
  additionLineIndex: number;
}

/** Content segments within a hunk: a context run or a change group. */
export type HunkBlock = ContextBlock | ChangeBlock;

/**
 * A single hunk from a diff, corresponding to one `@@ ... @@` block.
 */
export interface Hunk {
  /**
   * Number of unchanged lines between the previous hunk (or file start)
   * and this hunk.
   */
  collapsedBefore: number;

  /**
   * Starting line number in the new file version, parsed from the `+X`
   * in the hunk header.
   */
  additionStart: number;
  /**
   * Total line count in the new file version for this hunk, from `+X,count`
   * in the header. Includes both context and `+` lines.
   */
  additionCount: number;
  /** Number of lines prefixed with `+` in this hunk. */
  additionLines: number;
  /** Zero-based index into `additionLines` where this hunk's content starts. */
  additionLineIndex: number;

  /**
   * Starting line number in the old file version, parsed from the `-X`
   * in the hunk header.
   */
  deletionStart: number;
  /**
   * Total line count in the old file version for this hunk, from `-X,count`
   * in the header. Includes both context and `-` lines.
   */
  deletionCount: number;
  /** Number of lines prefixed with `-` in this hunk. */
  deletionLines: number;
  /** Zero-based index into `deletionLines` where this hunk's content starts. */
  deletionLineIndex: number;

  /** Content segments within this hunk (context runs and change blocks). */
  hunkContent: HunkBlock[];
  /** Function/method name appearing after the `@@` markers, if present. */
  hunkContext?: string;
  /** Raw hunk header string (e.g., `@@ -1,5 +1,7 @@`). */
  hunkSpecs?: string;

  /** Starting rendered-row index for this hunk in split view. */
  splitLineStart: number;
  /** Total rendered line count for this hunk in split view. */
  splitLineCount: number;

  /** Starting rendered-row index for this hunk in unified view. */
  unifiedLineStart: number;
  /** Total rendered line count for this hunk in unified view. */
  unifiedLineCount: number;

  /**
   * True if the old file version has no trailing newline at end of file.
   * Parsed from `\ No newline at end of file` markers in the patch.
   */
  noEOFCRDeletions: boolean;
  /**
   * True if the new file version has no trailing newline at end of file.
   */
  noEOFCRAdditions: boolean;
}

/**
 * Metadata and content for a single file's diff — a JSON-compatible
 * representation of a single-file diff.
 */
export interface DiffFile {
  /** The file's name and path. */
  name: string;
  /** Previous file path, present only if the file was renamed or moved. */
  prevName?: string;
  /** Explicit syntax-highlighting language override. */
  lang?: string;

  /** Object ID of the new file content from an `index` line in the patch. */
  newObjectId?: string;
  /** Object ID of the previous file content from an `index` line. */
  prevObjectId?: string;
  /** Git file mode parsed from the diff's metadata (e.g., `100644`). */
  mode?: string;
  /** Previous git file mode, present if the mode changed. */
  prevMode?: string;

  /** The type of change for this file. */
  type: DiffFileType;

  /** Diff hunks (each `@@ -X,X +X,X @@` group). */
  hunks: Hunk[];
  /** Pre-computed line size when rendered in split (side-by-side) style. */
  splitLineCount: number;
  /** Pre-computed line size when rendered in unified (stacked) style. */
  unifiedLineCount: number;

  /**
   * True when the diff was parsed from a patch file (only patch lines are
   * available) and false when generated from full file contents.
   *
   * When false, `deletionLines`/`additionLines` contain the complete file
   * contents and collapsed context can be expanded. When true they contain
   * only the lines present in the patch and expansion is unavailable.
   */
  isPartial: boolean;

  /**
   * Lines from the previous version of the file. When `isPartial` is false
   * this is the entire old-file contents; otherwise it holds the `context`
   * and `deletion` lines processed from the patch.
   */
  deletionLines: string[];
  /**
   * Lines from the new version of the file. When `isPartial` is false this
   * is the entire new-file contents; otherwise it holds the `context` and
   * `addition` lines processed from the patch.
   */
  additionLines: string[];
  /**
   * Caller-controlled identity for caching. Callers that mutate the returned
   * model must supply a fresh key.
   */
  cacheKey?: string;
}

/** A parsed patch file, typically corresponding to a single commit. */
export interface ParsedPatch {
  /** Optional raw introductory text before the file diffs (commit message,
   * author, date, ...), when present in the input. */
  patchMetadata?: string;
  /** Array of file changes contained in the patch. */
  files: DiffFile[];
}

/** Options for `parsePatch*`. */
export interface ParsePatchOptions {
  /**
   * When true, malformed input throws. When false (default), errors are
   * reported with `console.error` and parsing recovers where possible
   * (recover-and-log, mirroring the reference implementation).
   */
  throwOnError?: boolean;
}
