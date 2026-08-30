import { Pressable, StyleSheet, Text, View } from "react-native";

import type { DiffLineRow } from "../rows";
import type { TokenSegment } from "../segments";
import type { DiffTheme } from "../themes";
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
  onPress?: (row: DiffLineRow) => void;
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

function GutterNumber({ number }: { number?: number }) {
  return <Text style={styles.gutterNumber}>{number == null ? " " : number}</Text>;
}

function NoEofMarker({ color }: { color: string }) {
  return <Text style={[styles.noEof, { color }]}>\ No newline at end of file</Text>;
}

/**
 * Renders one diff line row. Thin: every visual decision comes from
 * `render/logic.ts` (pure, unit-tested).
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
  onPress,
}: DiffRowProps) {
  const background = rowBackgroundColor(row.lineType, theme);

  const content =
    diffStyle === "unified" ? (
      <View style={[styles.row, { backgroundColor: background }]}>
        {showLineNumbers ? (
          <View style={[styles.gutter, { backgroundColor: theme.colors.gutterBg }]}>
            <GutterNumber number={row.deletion?.lineNumber} />
            <GutterNumber number={row.addition?.lineNumber} />
          </View>
        ) : null}
        <Text
          style={[
            styles.sign,
            { color: rowForegroundColor(row.lineType, theme) ?? theme.colors.hunkFg },
          ]}
        >
          {unifiedSign(row.lineType)}
        </Text>
        <View style={styles.codeWrap}>
          <Text
            numberOfLines={wrapLines ? undefined : 1}
            style={[styles.codeText, { color: rowForegroundColor(row.lineType, theme) }]}
          >
            <SegmentText
              segments={segments}
              theme={theme}
              fallbackColor={rowForegroundColor(row.lineType, theme)}
            />
          </Text>
        </View>
        {hasNoEofMarker(row) ? <NoEofMarker color={theme.colors.gutterFg} /> : null}
      </View>
    ) : (
      <View style={[styles.row, { backgroundColor: background }]}>
        <View style={styles.splitColumn}>
          {showLineNumbers ? (
            <View style={[styles.gutter, { backgroundColor: theme.colors.gutterBg }]}>
              <GutterNumber number={row.deletion?.lineNumber} />
            </View>
          ) : null}
          <Text style={[styles.sign, { color: rowForegroundColor("change-deletion", theme) }]}>
            {row.deletion != null ? cellSign(row.deletion) : " "}
          </Text>
          <View style={styles.codeWrap}>
            <Text
              numberOfLines={wrapLines ? undefined : 1}
              style={[styles.codeText, { color: rowForegroundColor("change-deletion", theme) }]}
            >
              <SegmentText segments={deletionSegments} theme={theme} />
            </Text>
          </View>
          {row.deletion?.noEOFCR ? <NoEofMarker color={theme.colors.gutterFg} /> : null}
        </View>
        <View style={[styles.divider, { backgroundColor: theme.colors.divider }]} />
        <View style={styles.splitColumn}>
          {showLineNumbers ? (
            <View style={[styles.gutter, { backgroundColor: theme.colors.gutterBg }]}>
              <GutterNumber number={row.addition?.lineNumber} />
            </View>
          ) : null}
          <Text style={[styles.sign, { color: rowForegroundColor("change-addition", theme) }]}>
            {row.addition != null ? cellSign(row.addition) : " "}
          </Text>
          <View style={styles.codeWrap}>
            <Text
              numberOfLines={wrapLines ? undefined : 1}
              style={[styles.codeText, { color: rowForegroundColor("change-addition", theme) }]}
            >
              <SegmentText segments={additionSegments} theme={theme} />
            </Text>
          </View>
          {row.addition?.noEOFCR ? <NoEofMarker color={theme.colors.gutterFg} /> : null}
        </View>
      </View>
    );

  const text = segmentsText((diffStyle === "unified" ? segments : deletionSegments) ?? []);
  const accessibilityLabel = lineAccessibilityLabel(row, text);

  if (onPress == null) {
    return <View accessibilityLabel={accessibilityLabel}>{content}</View>;
  }
  return (
    <Pressable accessibilityLabel={accessibilityLabel} onPress={() => onPress(row)}>
      {content}
    </Pressable>
  );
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
  divider: {
    width: 1,
    alignSelf: "stretch",
  },
  noEof: {
    fontSize: 11,
    fontStyle: "italic",
  },
});
