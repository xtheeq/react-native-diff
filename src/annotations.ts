/**
 * Line annotations (GUIDE §13 — foundations for comments).
 *
 * An annotation anchors to one diff side + a 1-based line number (0 anchors a
 * file-level annotation above the first rendered row). Rendering is delegated
 * to the host via `render`; this module only does pure matching.
 */

import type { ReactNode } from "react";

import type { DiffFile } from "./model";
import type { DiffLineRow } from "./rows";

export type AnnotationSide = "deletions" | "additions";

export interface DiffLineAnnotation<Meta = unknown> {
  side: AnnotationSide;
  /** 1-based file line number; 0 = file-level (rendered above the rows). */
  lineNumber: number;
  /** Host-provided render for the annotation block. */
  render?: (context: {
    file: DiffFile;
    side: AnnotationSide;
    lineNumber: number;
    metadata?: Meta;
  }) => ReactNode;
  /** Optional stable key; defaults to `side:lineNumber:index`. */
  key?: string;
  /** Arbitrary host metadata passed to `render`. */
  metadata?: Meta;
}

/** An annotation lookup keyed by side + line number. */
export interface AnnotationIndex {
  /** Annotations anchored to a rendered row, in the caller's input order. */
  forRow(row: DiffLineRow): DiffLineAnnotation[];
}

/**
 * Indexes annotations by side + line number so row lookup is O(1) instead of a
 * scan per row. Build once per render pass and reuse across every row (the
 * single-row {@link annotationsForRow} helper is for one-off lookups).
 */
export function indexAnnotations(annotations: readonly DiffLineAnnotation[]): AnnotationIndex {
  const buckets = new Map<
    AnnotationSide,
    Map<number, { annotation: DiffLineAnnotation; order: number }[]>
  >([
    ["deletions", new Map()],
    ["additions", new Map()],
  ]);
  for (let order = 0; order < annotations.length; order++) {
    const annotation = annotations[order];
    if (annotation.lineNumber <= 0) {
      // File-level annotations render above the rows; they anchor to no cell.
      continue;
    }
    const byLine = buckets.get(annotation.side)!;
    const entries = byLine.get(annotation.lineNumber);
    if (entries == null) {
      byLine.set(annotation.lineNumber, [{ annotation, order }]);
    } else {
      entries.push({ annotation, order });
    }
  }

  const matches = (side: AnnotationSide, lineNumber: number) =>
    buckets.get(side)!.get(lineNumber) ?? [];

  return {
    forRow(row) {
      const entries = [
        ...(row.deletion != null ? matches("deletions", row.deletion.lineNumber) : []),
        ...(row.addition != null ? matches("additions", row.addition.lineNumber) : []),
      ];
      if (entries.length <= 1) {
        return entries.map((entry) => entry.annotation);
      }
      entries.sort((a, b) => a.order - b.order);
      return entries.map((entry) => entry.annotation);
    },
  };
}

/** Annotations anchored to a specific rendered row. */
export function annotationsForRow(
  row: DiffLineRow,
  annotations: readonly DiffLineAnnotation[],
): DiffLineAnnotation[] {
  return annotations.length === 0 ? [] : indexAnnotations(annotations).forRow(row);
}

/** File-level annotations (`lineNumber === 0`), rendered above all rows. */
export function fileLevelAnnotations(
  annotations: readonly DiffLineAnnotation[],
): DiffLineAnnotation[] {
  return annotations.filter((annotation) => annotation.lineNumber === 0);
}

export function annotationKey(annotation: DiffLineAnnotation, index: number): string {
  return annotation.key ?? `${annotation.side}:${annotation.lineNumber}:${index}`;
}
