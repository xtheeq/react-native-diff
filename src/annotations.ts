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

/** Annotations anchored to a specific rendered row. */
export function annotationsForRow(
  row: DiffLineRow,
  annotations: readonly DiffLineAnnotation[],
): DiffLineAnnotation[] {
  if (annotations.length === 0) {
    return [];
  }
  const out: DiffLineAnnotation[] = [];
  for (const annotation of annotations) {
    const onDeletion =
      row.deletion != null &&
      annotation.side === "deletions" &&
      row.deletion.lineNumber === annotation.lineNumber;
    const onAddition =
      row.addition != null &&
      annotation.side === "additions" &&
      row.addition.lineNumber === annotation.lineNumber;
    if (onDeletion || onAddition) {
      out.push(annotation);
    }
  }
  return out;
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
