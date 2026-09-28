import { forwardRef, useMemo, type ReactElement, type ReactNode } from "react";
import { StyleSheet, type StyleProp, type ViewStyle } from "react-native";
import { LegendList, type LegendListRef } from "@legendapp/list/react-native";

import type { DiffRow } from "../rows";
import { buildDiffListProps, type DiffListConfig, type ListViewportReport } from "./legend-list";

export interface DiffLegendListProps {
  rows: DiffRow[];
  renderRow: (row: DiffRow, index: number) => ReactNode;
  onWindowChange: (report: ListViewportReport) => void;
  /** Identity token for everything rendered inside a row (segments, theme…). */
  extraData: unknown;
  config: DiffListConfig;
  ListHeaderComponent?: ReactElement | null;
  /** Host styles; the default is `{ flex: 1 }`. */
  style?: StyleProp<ViewStyle>;
}

/**
 * Thin JSX shell over `buildDiffListProps`. All list behaviour lives in the pure
 * mapping module (`legend-list.ts`); this component only wires the props and
 * forwards a `LegendListRef` to the host.
 */
export const DiffLegendList = forwardRef<LegendListRef, DiffLegendListProps>(
  function DiffLegendList(
    { rows, renderRow, onWindowChange, extraData, config, ListHeaderComponent, style },
    ref,
  ) {
    const listProps = useMemo(
      () =>
        buildDiffListProps({
          rows,
          renderRow,
          onWindowChange,
          extraData,
          ListHeaderComponent,
          config,
        }),
      [rows, renderRow, onWindowChange, extraData, ListHeaderComponent, config],
    );

    // `LegendList` is generic; the explicit item type keeps our mapped props
    // type-checking against the same instantiation they were built from.
    return <LegendList<DiffRow> ref={ref} {...listProps} style={style ?? styles.list} />;
  },
);

const styles = StyleSheet.create({
  list: {
    flex: 1,
  },
});
