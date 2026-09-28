import { useCallback, useMemo, useState } from "react";

import type { DiffLineRow, LineCell } from "../rows";
import { extendSelection, type LineSelection } from "../selection";

export type SelectionMode = "tap" | "extend";

export interface UseLineSelectionOptions {
  /** Controlled selection; when provided, internal state is ignored. */
  selection?: LineSelection | null;
  /** Initial internal selection. */
  defaultSelection?: LineSelection | null;
  onSelectionChange?: (selection: LineSelection | null) => void;
}

export interface LineSelectionHandlers {
  selection: LineSelection | null;
  /** Select exactly one line (tap). */
  selectCell(cell: LineCell, mode?: SelectionMode): void;
  /** Row-level convenience: prefers the deletion cell in unified view. */
  pressRow(row: DiffLineRow, mode?: SelectionMode): void;
  clear(): void;
}

/**
 * Line-selection state machine (GUIDE §13): tap selects the tapped line,
 * long-press extends the current selection to the tapped line. Supports
 * controlled (`selection` prop) and uncontrolled usage.
 */
export function useLineSelection({
  selection: controlled,
  defaultSelection = null,
  onSelectionChange,
}: UseLineSelectionOptions = {}): LineSelectionHandlers {
  const [internal, setInternal] = useState<LineSelection | null>(defaultSelection);
  const selection = controlled !== undefined ? controlled : internal;

  const commit = useCallback(
    (next: LineSelection | null) => {
      if (controlled === undefined) {
        setInternal(next);
      }
      onSelectionChange?.(next);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [controlled === undefined, onSelectionChange],
  );

  const selectCell = useCallback(
    (cell: LineCell, mode: SelectionMode = "tap") => {
      if (cell == null || cell.lineNumber <= 0) {
        return;
      }
      const line = cell.lineNumber;
      const next =
        mode === "extend"
          ? extendSelection(selection, cell.side, line)
          : { side: cell.side, start: line, end: line };
      commit(next);
    },
    [selection, commit],
  );

  const pressRow = useCallback(
    (row: DiffLineRow, mode: SelectionMode = "tap") => {
      const cell = row.deletion ?? row.addition;
      if (cell != null) {
        selectCell(cell, mode);
      }
    },
    [selectCell],
  );

  const clear = useCallback(() => commit(null), [commit]);

  // Stable identity: callers (DiffView) depend on this object to keep their row
  // renderer memoized, and legend-list reuses row containers.
  return useMemo(
    () => ({ selection, selectCell, clear, pressRow }),
    [selection, selectCell, clear, pressRow],
  );
}
