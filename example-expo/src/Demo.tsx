import { useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, useColorScheme, View } from "react-native";

import type { DiffLineAnnotation } from "../../src/annotations";
import type { LineSelection } from "../../src/selection";
import { parseDiffFromFile } from "../../src/from-content";
import { DiffView } from "../../src/render/DiffView";
import { oldContents, newContents, samplePatch } from "./diffs";

const fileDiff = parseDiffFromFile(
  { name: "src/demo/calc.ts", contents: oldContents },
  { name: "src/demo/calc.ts", contents: newContents }
);

function Toggle({
  label,
  active,
  onPress,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={[styles.toggle, active ? styles.toggleActive : null]}
    >
      <Text style={[styles.toggleText, active ? styles.toggleTextActive : null]}>
        {label}
      </Text>
    </Pressable>
  );
}

export function Demo() {
  const systemScheme = useColorScheme() ?? "light";
  const [source, setSource] = useState<"patch" | "files" | "large">("patch");
  const [diffStyle, setDiffStyle] = useState<"unified" | "split">("unified");
  const [expandUnchanged, setExpandUnchanged] = useState(true);
  const [recycleRows, setRecycleRows] = useState(true);
  const [selection, setSelection] = useState<LineSelection | null>(null);

  const largeDiff = useMemo(() => {
    const oldLines: string[] = [];
    const newLines: string[] = [];
    for (let i = 0; i < 800; i++) {
      oldLines.push(`const name${i} = buildComponent(${i});\n`);
      newLines.push(
        i % 25 === 0
          ? `const name${i} = buildComponent(${i}, { variant: "new" });\n`
          : oldLines[i],
      );
    }
    return parseDiffFromFile(
      { name: "src/perf/large.ts", contents: oldLines.join("") },
      { name: "src/perf/large.ts", contents: newLines.join("") },
    );
  }, []);

  const annotations: DiffLineAnnotation[] = useMemo(
    () => [
      {
        side: "deletions",
        lineNumber: 4,
        key: "old-sig",
        render: () => (
          <Text style={styles.annotation}>💬 old signature (deleted)</Text>
        ),
      },
      {
        side: "additions",
        lineNumber: 4,
        key: "new-sig",
        render: (ctx) => (
          <Text style={styles.annotation}>
            💬 new signature — added on line {ctx.lineNumber}
          </Text>
        ),
      },
    ],
    []
  );

  const diff = useMemo(
    () =>
      source === "patch"
        ? samplePatch
        : source === "files"
          ? fileDiff
          : largeDiff,
    [source, largeDiff]
  );
  const syntaxTheme = systemScheme === "dark" ? "github-dark" : "github-light";

  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.content}>
      <Text style={styles.title}>react-native-diff</Text>
      <Text style={styles.subtitle}>
        Expo SDK 57 · unified/split · word marks · selectable rows
      </Text>

      <View style={styles.controls}>
        <Toggle label="patch" active={source === "patch"} onPress={() => setSource("patch")} />
        <Toggle label="full-file" active={source === "files"} onPress={() => setSource("files")} />
        <Toggle label="large" active={source === "large"} onPress={() => setSource("large")} />
        <Toggle label="unified" active={diffStyle === "unified"} onPress={() => setDiffStyle("unified")} />
        <Toggle label="split" active={diffStyle === "split"} onPress={() => setDiffStyle("split")} />
        <Toggle
          label="expand"
          active={expandUnchanged}
          onPress={() => setExpandUnchanged((v) => !v)}
        />
        <Toggle
          label="recycle rows"
          active={recycleRows}
          onPress={() => setRecycleRows((v) => !v)}
        />
      </View>

      <Text style={styles.path}>
        {source === "patch"
          ? "patch input"
          : source === "files"
            ? "src/demo/calc.ts (before/after)"
            : "src/perf/large.ts (800 lines · Legend List)"}
      </Text>
      <Text style={styles.path}>
        tap a line to select · long-press to extend
        {selection
          ? ` — ${selection.side}: ${selection.start}–${selection.end}`
          : " — none"}
      </Text>

      <View style={styles.diff}>
        <DiffView
          diff={diff}
          diffStyle={diffStyle}
          expandUnchanged={expandUnchanged}
          scheme={systemScheme === "dark" ? "dark" : "light"}
          syntaxTheme={syntaxTheme}
          wrapLines={false}
          showLineNumbers
          selectable
          // Legend List measures rows and reuses containers; `recycleItems`
          // is the one knob here that changes the row lifecycle.
          recycleItems={recycleRows}
          onSelectionChange={setSelection}
          annotations={source === "files" ? annotations : undefined}
        />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { padding: 12, gap: 10 },
  title: { fontSize: 22, fontWeight: "700" },
  subtitle: { fontSize: 13, opacity: 0.6 },
  controls: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  toggle: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: "#888",
  },
  toggleActive: { backgroundColor: "#2f6feb", borderColor: "#2f6feb" },
  toggleText: { fontSize: 13 },
  toggleTextActive: { color: "#fff" },
  path: { fontSize: 12, opacity: 0.6 },
  annotation: { fontSize: 12, fontStyle: "italic", opacity: 0.8, paddingVertical: 2 },
  // Bounded height so the list virtualizes instead of growing with the diff.
  diff: {
    height: 460,
    borderWidth: 1,
    borderColor: "rgba(128,128,128,0.35)",
    borderRadius: 8,
    overflow: "hidden",
  },
});