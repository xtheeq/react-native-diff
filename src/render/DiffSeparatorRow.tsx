import { Pressable, StyleSheet, Text, View } from "react-native";

import type { DiffSeparatorRow as DiffSeparatorRowModel } from "../rows";
import type { DiffTheme } from "../themes";
import type { RowMetrics } from "./layout";

export interface DiffSeparatorRowProps {
  row: DiffSeparatorRowModel;
  theme: DiffTheme;
  /** Row metrics shared with the layout math (`getItemLayout`). */
  metrics: RowMetrics;
  /** Expansion callbacks; hidden when the row is not expandable. */
  onExpand?: (row: DiffSeparatorRowModel, direction: "up" | "down") => void;
}

/**
 * A collapsed-unchanged-context seam (GUIDE §11.3). Shows the following hunk's
 * header and the hidden-line counts with an expand affordance.
 */
export function DiffSeparatorRow({ row, theme, metrics, onExpand }: DiffSeparatorRowProps) {
  const specs = row.hunkSpecs?.trim();
  const hidden = row.collapsedUp + row.collapsedDown;
  const { fontFamily, gutterFontSize, codeFontSize } = theme.typography;

  return (
    <View
      style={[
        styles.container,
        { height: metrics.hunkHeight, backgroundColor: theme.colors.hunkBg },
      ]}
      accessibilityRole="summary"
      accessibilityLabel={
        `${hidden} unchanged line${hidden === 1 ? "" : "s"} collapsed` +
        (specs ? ` before ${specs}` : "")
      }
    >
      <Text
        style={[styles.specs, { color: theme.colors.hunkFg, fontFamily, fontSize: gutterFontSize }]}
      >
        {specs ?? (row.collapsedDown > 0 ? "…EOF…" : "…")}
      </Text>
      <Text style={[styles.info, { color: theme.colors.hunkFg, fontSize: gutterFontSize }]}>
        {hidden > 0 ? `${hidden} unchanged line${hidden === 1 ? "" : "s"}` : "unchanged"}
      </Text>
      {row.expandable && onExpand != null ? (
        <View style={styles.buttons}>
          {row.collapsedUp > 0 ? (
            <Pressable
              onPress={() => onExpand(row, "up")}
              style={[styles.button, { borderColor: theme.colors.divider }]}
            >
              <Text
                style={[styles.buttonText, { color: theme.colors.hunkFg, fontSize: codeFontSize }]}
              >
                ▲ {row.collapsedUp}
              </Text>
            </Pressable>
          ) : null}
          {row.collapsedDown > 0 ? (
            <Pressable
              onPress={() => onExpand(row, "down")}
              style={[styles.button, { borderColor: theme.colors.divider }]}
            >
              <Text
                style={[styles.buttonText, { color: theme.colors.hunkFg, fontSize: codeFontSize }]}
              >
                ▼ {row.collapsedDown}
              </Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 8,
  },
  specs: {},
  info: {},
  buttons: {
    flexDirection: "row",
    gap: 8,
    marginLeft: "auto",
  },
  button: {
    borderWidth: 1,
    borderRadius: 4,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  buttonText: {},
});
