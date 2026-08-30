/** Shared line-splitting and trailing-newline helpers (pure string math). */

const SPLIT_WITH_NEWLINES = /(?<=\n)/;

/**
 * Splits a string into newline-preserving lines using the same logic as diff
 * parsing. Empty input yields `['']`.
 *
 * A final line with no trailing newline is still returned as its own entry.
 */
export function splitWithNewlines(contents: string): string[] {
  if (contents.length === 0) {
    return [""];
  }

  const lines: string[] = [];
  let startIndex = 0;
  for (;;) {
    const newlineIndex = contents.indexOf("\n", startIndex);
    if (newlineIndex === -1) {
      break;
    }
    lines.push(contents.slice(startIndex, newlineIndex + 1));
    startIndex = newlineIndex + 1;
  }

  if (startIndex < contents.length) {
    lines.push(contents.slice(startIndex));
  }
  return lines;
}

/**
 * Splits full file contents into newline-preserving lines. Empty contents
 * yields `[]` (unlike `splitWithNewlines`, which is tuned for parse buffers).
 */
export function splitFileContents(contents: string): string[] {
  return contents !== "" ? contents.split(SPLIT_WITH_NEWLINES) : [];
}

/** Strips one trailing `\n` (and optional preceding `\r`) from a line. */
export function trimLineEnd(value: string): string {
  if (value.endsWith("\r\n")) {
    return value.slice(0, -2);
  }
  if (value.endsWith("\n")) {
    return value.slice(0, -1);
  }
  return value;
}

/** Removes a trailing newline (`\n` or `\r\n`) if present. */
export function cleanLastNewline(contents: string): string {
  let end = contents.length;
  if (contents.charCodeAt(end - 1) === /* \n */ 10) {
    end--;
    if (contents.charCodeAt(end - 1) === /* \r */ 13) {
      end--;
    }
  }
  return contents.slice(0, end);
}
