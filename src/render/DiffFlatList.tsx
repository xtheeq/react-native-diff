import { useCallback, type ReactElement, type ReactNode } from "react";
import { FlatList } from "react-native";

import type { DiffRow } from "../rows";
import type { RowLayout } from "./layout";
import { viewportWindowFromIndexes, type ViewportWindow } from "./window";

/** Structural substitute for RN's `ViewToken` (not exported by 0.87 types). */
interface VisibleRowToken {
  item: DiffRow;
  index?: number | null;
  isViewable?: boolean;
}

export interface DiffFlatListProps {
  rows: DiffRow[];
  layout: RowLayout;
  renderRow: (row: DiffRow, index: number) => ReactNode;
  /** Tokenization window margin in rows (default 40). */
  windowMargin?: number;
  onWindowChange?: (window: ViewportWindow) => void;
  initialNumToRender?: number;
  windowSize?: number;
  maxToRenderPerBatch?: number;
  ListHeaderComponent?: ReactElement;
}

/**
 * Thin FlatList wrapper for diffs: exact `getItemLayout` via row prefix sums,
 * and a viewport callback so the caller tokenizes only the visible window.
 */
export function DiffFlatList({
  rows,
  layout,
  renderRow,
  windowMargin = 40,
  onWindowChange,
  initialNumToRender = 24,
  windowSize = 5,
  maxToRenderPerBatch = 32,
  ListHeaderComponent,
}: DiffFlatListProps) {
  const getItemLayout = useCallback(
    (_data: unknown, index: number) => {
      const length = layout.heights[index] ?? 0;
      const offset = layout.prefix[index] ?? 0;
      return { length, offset, index };
    },
    [layout],
  );

  const onViewableItemsChanged = useCallback(
    ({ viewableItems }: { viewableItems: VisibleRowToken[] }) => {
      if (onWindowChange == null || viewableItems.length === 0) {
        return;
      }
      const indexes: number[] = [];
      for (const viewable of viewableItems) {
        if (typeof viewable.index === "number") {
          indexes.push(viewable.index);
        }
      }
      onWindowChange(viewportWindowFromIndexes(indexes, rows.length, windowMargin));
    },
    [onWindowChange, windowMargin, rows.length],
  );

  return (
    <FlatList
      data={rows}
      keyExtractor={(_item, index) => String(index)}
      renderItem={({ item, index }) => renderRow(item, index)}
      getItemLayout={getItemLayout}
      onViewableItemsChanged={onViewableItemsChanged}
      initialNumToRender={initialNumToRender}
      windowSize={windowSize}
      maxToRenderPerBatch={maxToRenderPerBatch}
      ListHeaderComponent={ListHeaderComponent}
    />
  );
}
