import { type ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import type { DiffLineRow, LineCell } from "../rows";
import type { TokenSegment } from "../segments";
import type { DiffTheme } from "../themes";
import { isCellSelected, type LineSelection } from "../selection";
import type { SelectionMode } from "./useLineSelection";
import {
  cellSign,
  hasNoEofMarker,
  lineAccessibilityLabel,
  rowBackgroundColor,
  rowForegroundColor,
  segmentsText,
  unifiedSign,
  wordMarkColor,
} from "./logic";

export interface DiffRowProps {
  row: DiffLineRow;
  diffStyle: "unified" | "split";
  theme: DiffTheme;
  /** Segments for the code column in unified mode (deletion cell preferred). */
  segments?: TokenSegment[];
  deletionSegments?: TokenSegment[];
  additionSegments?: TokenSegment[];
  showLineNumbers: boolean;
  wrapLines: boolean;
  /** Active selection for selection styling + gesture wiring. */
  selection?: LineSelection | null;
  /** Fired for tap ('tap') / long-press ('extend') on a cell. */
  onSelectCell?: (cell: LineCell, mode: SelectionMode) => void;
  onPress?: (row: DiffLineRow) => void;
  /** Host-rendered annotation block(s) to render beneath this row. */
  annotations?: ReactNode;
}

function SegmentText({
  segments,
  theme,
  fallbackColor,
}: {
  segments: readonly TokenSegment[] | undefined;
  theme: DiffTheme;
  fallbackColor?: string;
}) {
  if (segments == null || segments.length === 0) {
    return null;
  }
  return (
    <>
      {segments.map((segment, index) => {
        const isItalic = (segment.fontStyle & 1) === 1;
        const isBold = (segment.fontStyle & 2) === 2;
        return (
          <Text
            key={index}
            style={{
              color: segment.color ?? fallbackColor,
              fontStyle: isItalic ? "italic" : "normal",
              fontWeight: isBold ? "bold" : "normal",
              backgroundColor:
                segment.diffMark != null ? wordMarkColor(segment.diffMark, theme) : undefined,
            }}
          >
            {segment.text}
          </Text>
        );
      })}
    </>
  );
}

function GutterNumber({ number, color }: { number?: number; color: string }) {
  return <Text style={[styles.gutterNumber, { color }]}>{number == null ? " " : number}</Text>;
}

function NoEofMarker({ color }: { color: string }) {
  return <Text style={[styles.noEof, { color }]}>\ No newline at end of file</Text>;
}

/**
 * Renders one diff line row. Thin: every visual decision comes from
 * `render/logic.ts` + `selection.ts` (pure, unit-tested).
 */
export function DiffRow({
  row,
  diffStyle,
  theme,
  segments,
  deletionSegments,
  additionSegments,
  showLineNumbers,
  wrapLines,
  selection,
  onSelectCell,
  onPress,
  annotations,
}: DiffRowProps) {
  const background = rowBackgroundColor(row.lineType, theme);
  const activeSelection = selection ?? null;
  const selected = isSelectionOnRow(row, activeSelection);

  const commonProps = {
    numberOfLines: wrapLines ? undefined : 1,
    style: [styles.codeText],
  } as const;

  const renderUnified = () => {
    const gutterSelected = row.deletion != null && isCellSelected(row.deletion, activeSelection);
    const gutterColor = gutterSelected ? theme.colors.selectionFg : theme.colors.gutterFg;
    const content = (
      <View
        style={[styles.row, { backgroundColor: selected ? theme.colors.selectionBg : background }]}
      >
        {showLineNumbers ? (
          <View
            style={[
              styles.gutter,
              {
                backgroundColor: gutterSelected ? theme.colors.selectionBg : theme.colors.gutterBg,
              },
            ]}
          >
            <GutterNumber number={row.deletion?.lineNumber} color={gutterColor} />
            <GutterNumber number={row.addition?.lineNumber} color={gutterColor} />
          </View>
        ) : null}
        <Text
          style={[
            styles.sign,
            { color: selected ? theme.colors.selectionFg : theme.colors.hunkFg },
          ]}
        >
          {unifiedSign(row.lineType)}
        </Text>
        <Text
          {...commonProps}
          style={[
            styles.codeText,
            {
              color: selected ? theme.colors.selectionFg : rowForegroundColor(row.lineType, theme),
            },
          ]}
        >
          <SegmentText
            segments={segments}
            theme={theme}
            fallbackColor={
              selected ? theme.colors.selectionFg : rowForegroundColor(row.lineType, theme)
            }
          />
        </Text>
        {hasNoEofMarker(row) ? <NoEofMarker color={theme.colors.gutterFg} /> : null}
      </View>
    );
    return content;
  };

  const renderColumn = (cell: LineCell | undefined, sideSegments: TokenSegment[] | undefined) => {
    if (cell == null) {
      // buffer column: keep vertical breathing room
      return <View style={styles.splitColumn} />;
    }
    const cellSelected = isCellSelected(cell, activeSelection);
    const color = cellSelected
      ? theme.colors.selectionFg
      : cell.side === "deletions"
        ? rowForegroundColor("change-deletion", theme)
        : rowForegroundColor("change-addition", theme);
    const body = (
      <View style={styles.splitColumn}>
        {showLineNumbers ? (
          <View
            style={[
              styles.gutter,
              { backgroundColor: cellSelected ? theme.colors.selectionBg : theme.colors.gutterBg },
            ]}
          >
            <GutterNumber
              number={cell.lineNumber}
              color={cellSelected ? theme.colors.selectionFg : theme.colors.gutterFg}
            />
          </View>
        ) : null}
        <Text style={[styles.sign, { color }]}>{cellSign(cell)}</Text>
        <View style={styles.codeWrap}>
          <Text {...commonProps} style={[styles.codeText, { color }]}>
            <SegmentText segments={sideSegments} theme={theme} fallbackColor={color} />
          </Text>
        </View>
        {cell.noEOFCR ? <NoEofMarker color={theme.colors.gutterFg} /> : null}
      </View>
    );
    if (onSelectCell == null) {
      return body;
    }
    return (
      <Pressable
        onPress={() => onSelectCell(cell, "tap")}
        onLongPress={() => onSelectCell(cell, "extend")}
        style={styles.splitColumnWrapper}
      >
        {body}
      </Pressable>
    );
  };

  const renderSplit = () => {
    const deletionBg =
      row.deletion != null && isCellSelected(row.deletion, activeSelection)
        ? theme.colors.selectionBg
        : background;
    return (
      <View style={[styles.row, { backgroundColor: deletionBg }]}>
        {renderColumn(row.deletion, deletionSegments)}
        <View style={[styles.divider, { backgroundColor: theme.colors.divider }]} />
        {renderColumn(row.addition, additionSegments)}
      </View>
    );
  };

  const content = diffStyle === "unified" ? renderUnified() : renderSplit();

  const text = segmentsText((diffStyle === "unified" ? segments : deletionSegments) ?? []);
  const accessibilityLabel = lineAccessibilityLabel(row, text);

  let wrapped;
  if (diffStyle === "unified" && (onPress != null || onSelectCell != null)) {
    const preferred = row.deletion ?? row.addition;
    wrapped = (
      <Pressable
        accessibilityLabel={accessibilityLabel}
        onPress={() => {
          if (onSelectCell != null && preferred != null) {
            onSelectCell(preferred, "tap");
          }
          onPress?.(row);
        }}
        onLongPress={
          onSelectCell != null && preferred != null
            ? () => onSelectCell(preferred, "extend")
            : undefined
        }
      >
        {content}
      </Pressable>
    );
  } else {
    wrapped = <View accessibilityLabel={accessibilityLabel}>{content}</View>;
  }

  return (
    <View>
      {wrapped}
      {annotations != null ? <View style={styles.annotations}>{annotations}</View> : null}
    </View>
  );
}

function isSelectionOnRow(row: DiffLineRow, selection: LineSelection | null): boolean {
  if (selection == null) {
    return false;
  }
  if (row.deletion != null && isCellSelected(row.deletion, selection)) {
    return true;
  }
  if (row.addition != null && isCellSelected(row.addition, selection)) {
    return true;
  }
  return false;
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "flex-start",
    minHeight: 20,
  },
  gutter: {
    width: 44,
    alignItems: "flex-end",
    paddingHorizontal: 6,
  },
  gutterNumber: {
    fontSize: 11,
    fontVariant: ["tabular-nums"],
  },
  sign: {
    width: 14,
    textAlign: "center",
  },
  codeWrap: {
    flex: 1,
    flexDirection: "row",
  },
  codeText: {
    fontSize: 13,
    lineHeight: 20,
  },
  splitColumn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "flex-start",
  },
  splitColumnWrapper: {
    flex: 1,
  },
  divider: {
    width: 1,
    alignSelf: "stretch",
  },
  noEof: {
    fontSize: 11,
    fontStyle: "italic",
  },
  annotations: {
    paddingHorizontal: 8,
  },
});
