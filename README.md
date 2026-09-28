# react-native-diff

A standalone, framework-agnostic React Native diff viewer library: syntax-
highlighted unified/split diffs with word-level change highlighting, collapsed
context, line selection, and annotations — powered by Shiki + the JSI Oniguruma
engine. See [`GUIDE.md`](./GUIDE.md) for the full engineering guide.

> **Status: Phase 3 + v0.3 interactivity.** This release contains the pure core
> (_model_, _parser_, _rows_, _decorations_, Shiki-bridge units), the RN
> rendering surface (`DiffHighlighterProvider`, theme provider, unified + split
> `DiffView`/`DiffRow`/`DiffSeparatorRow`, batched tokenize pipeline with word
> marks), and **v0.3 interactivity** (_line selection_ — tap/long-press, hunk
> _expansion_ state, and a line-_annotation_ render API). Per the revised plan,
> components stay thin (all visual/selection decisions are pure, unit-tested
> logic); the `react-native-diff/react-native` subpath is built and exported and
> virtualization (v0.4) ships, while RTL render tests and the builder-bob output
> land at release prep. The example `example/` (bare RN) remains ahead.

## Install

```sh
pnpm add react-native-diff diff
```

The pure core has no peer requirements; the React Native surface (below) needs
`@shikijs/core`, `react-native-shiki-engine` and `@legendapp/list`. All are
declared as optional peers, so a node-only consumer installs nothing extra.

## Public API

### Parse a patch string

```ts
import { parsePatchFiles } from "react-native-diff";

// Returns ParsedPatch[] — one entry per commit when the input carries
// format-patch metadata; each patch exposes `{ patchMetadata?, files }`.
const patches = parsePatchFiles(patchString, { throwOnError: false });
const file = patches[0].files[0];

file.name; // 'src/index.ts'
file.type; // 'change' | 'rename-pure' | 'rename-changed' | 'new' | 'deleted'
file.isPartial; // true — only has the lines present in the patch
file.deletionLines; // string[] — old-side lines
file.additionLines; // string[] — new-side lines
file.hunks; // Hunk[] with precomputed split/unified row geometry

// `parsePatch` is an alias with the guide's signature:
import { parsePatch } from "react-native-diff";
parsePatch(patchString, { throwOnError: true }); // throws on malformed input
```

The parser is hand-rolled (GUIDE §6): it splits multi-file and format-patch
inputs, reads hunk headers with an integer scanner instead of regex, **repairs
declared hunk ranges that disagree with the parsed body** (AI-generated diffs),
realigns change-block pairing by line similarity, and defaults to
recover-and-log (`throwOnError: false`).

### Diff full file contents (`before`/`after`)

```ts
import { parseDiffFromFile } from "react-native-diff";

const diff = parseDiffFromFile(
  { name: "src/index.ts", contents: oldContents },
  { name: "src/index.ts", contents: newContents },
);
// isPartial === false: additionLines/deletionLines hold the complete file,
// so collapsed context can expand later.
```

### Rows (rendered diff rows)

```ts
import { computeDiffRows } from "react-native-diff";

// Convert a parsed DiffFile into flat, dense DiffRow[] for a render list.
const rows = computeDiffRows(diff, {
  diffStyle: "unified", // or 'split'
  expandUnchanged: true, // false => collapse unchanged gaps
  collapsedContextThreshold: 1,
  expandedRegions: new Map([[1, { fromStart: 2, fromEnd: 2 }]]),
});
```

- `DiffRow` = `DiffLineRow | DiffSeparatorRow` (a `DiffExpansionRow` kind is
  reserved for future affordances).
- Each line row carries per-column `LineCell`s (`deletion`/`addition`) with the
  1-based `lineNumber`, 0-based `lineIndex` into the file's line arrays, the
  rendered line type, dense `unifiedRow`/`splitRow` indices, and `noEOFCR`.
- Split change rows pair `max(additions, deletions)` rows; the shorter side's
  cell is `undefined` (an empty buffer column).
- Collapsed unchanged gaps produce one `separator` row with `collapsedUp` /
  `collapsedDown` counts and `expandable` (false for partial patches).
- `startRow`/`rowCount` slice the returned array in final row space.

### Word/char decorations

```ts
import { computeLineDiffDecorations } from "react-native-diff";

// For a changed (deletion, addition) line pair, get char ranges to emphasize.
const marks = computeLineDiffDecorations("const b = 2", "const b = 3", {
  lineDiffType: "word-alt", // 'word-alt' | 'word' | 'char' | 'none'
  maxLineDiffLength: 1000,
});
// marks.deletions / marks.additions: { start, length }[] — plain char offsets
// the renderer intersects with token offsets (no Shiki involvement).
```

`word-alt` (default) joins changed spans separated by a single neutral character
for coarser, prettier marks. Returns `null` when skipped (`none`, or a line
longer than `maxLineDiffLength`).

### Render a diff (React Native)

Peers to install in the host app (New Architecture required for the native
JSI engine):

```sh
pnpm add @shikijs/core react-native-shiki-engine @legendapp/list
pnpm add @shikijs/langs @shikijs/themes   # grammars + themes you want to ship
```

```tsx
import typescript from "@shikijs/langs/typescript";
import js from "@shikijs/langs/javascript";
import githubDark from "@shikijs/themes/github-dark";
import githubLight from "@shikijs/themes/github-light";
import { DiffHighlighterProvider, DiffView } from "react-native-diff/react-native";

function App() {
  return (
    <DiffHighlighterProvider langs={[typescript, js]} themes={[githubDark, githubLight]}>
      <DiffView
        diff={patchStringOrDiffFile}
        diffStyle="unified" // or 'split'
        scheme="system" // 'light' | 'dark' | 'system'
        syntaxTheme="github-dark" // shiki theme name for token colors
      />
    </DiffHighlighterProvider>
  );
}
```

`DiffView` accepts a parsed `DiffFile` or a raw patch string (parsed + LRU
cached), memoizes `computeDiffRows`, batches per-side tokenization with
multi-line grammar state, and renders word-level marks via
`computeLineDiffDecorations` × `intersectDecorationsWithTokens`.
`DiffHighlighterProvider` **auto-initializes** on mount and exposes `ready` on
its context value; views render plain text until the highlighter is ready, then
upgrade to syntax-colored tokens. If the JSI engine is unavailable, rendering
stays plain (availability over perfection).

**Interactivity (v0.3):**

```tsx
import { DiffLineAnnotation, LineSelection } from "react-native-diff";

<DiffView
  diff={diff}
  selectable
  onSelectionChange={(selection: LineSelection | null) => setSelection(selection)}
  expandedRegions={regions} // optional controlled expansion state
  onExpandChange={(regions) => setRegions(regions)} // separator ▲/▼ expansions
  annotations={[
    {
      side: "additions",
      lineNumber: 4,
      key: "sig",
      render: () => <Text>💬 signature changed</Text>,
    },
  ]}
/>;
```

Line selection is **side-specific** (`LineSelection.side` ∈
`deletions | additions`, 1-based inclusive `start`/`end`) so selections map
straight back to real file lines. Tap selects a line; long-press extends.
Hunk separators expand via `expandRegion` bookkeeping, and `render`-based
annotations (or file-level `lineNumber: 0`) render beneath their rows.

**Virtualization:** every diff renders through
[Legend List](https://www.legendapp.com/open-source/list) (`@legendapp/list`),
which measures rows itself — there is no `getItemLayout`, no prefix-sum layout
math and no ScrollView fallback to keep in sync. The view reports a height only
when it is certain: `hunkHeight` (28) for separators, which set their own height,
and `rowHeight` for a line row that cannot grow. A wrapped row, a row with
annotation blocks and a row with a no-end-of-file marker are handed to the list
to measure, because a wrong claim desyncs every offset after it.

Knobs, all optional: `drawDistance` (px rendered beyond the viewport, 250),
`estimatedItemSize`, `recycleItems` (true — row components are stateless, so
reuse is safe; note that a host annotation's own component state resets when its
row is recycled away), `maintainVisibleContentPosition` (`{ data: true }`, so
expanding a hunk above the viewport does not shift what you are reading),
`initialWindowRows` (50), `tokenWindowStep` (25) and `listRef` for `scrollToIndex`.

Rows are keyed by their content (the file lines they show, or a seam's hunk and
direction), not by position, so a row that merely moved keeps its container, its
measured size, and its place in the scroll anchor. Set `datasetKey` whenever
`diff` starts describing a **different** file: it scopes those keys and resets
the list's caches, whereas leaving it stable through same-file updates (streaming
patches, hunk expansion) is what lets `maintainVisibleContentPosition` hold the
reader's place.

Tokenization follows the viewport **as a prefix** — rows from the file start
through the visible window — never a mid-file slice, so Shiki keeps its
multi-line grammar state. A row the list reports as visible extends the prefix
at once (with `tokenWindowStep` rows of headroom), while growth for read-ahead
alone waits for that step, which bounds re-tokenizing to roughly one run per 25
rows. The prefix never shrinks: those rows are already tokenized, and dropping
them would only pay for them again.

`tokenizeMaxLength` (default 100 000 chars per side) is a property of the side,
not of the window: past it the whole side renders plain text, so highlighting
never depends on how far the reader has scrolled.

## Model & cache

```ts
import { LruCache, composeCacheKey, processFile } from "react-native-diff";
```

- `DiffFile` / `Hunk` / `ParsedPatch` are plain-JSON models (see `src/model.ts`).
- `processFile(patchString)` parses a single file-diff string.
- `LruCache` is a small LRU (default 32 entries) for parse/render caches;
  `composeCacheKey` builds collision-free keys. Cache invalidation is call-site
  responsibility — never mutate a cached model without supplying a fresh key.
- `getHunkSideStartBoundary` / `getHunkSideEndBoundary` convert a hunk side's
  start/count into its consumed-file range; `HunkExpansionRegion` describes a
  user-expanded slice of a collapsed gap.

## Example app

[`example-expo/`](./example-expo) is a runnable Expo SDK 57 app (created with
`create-expo-app`, blank-typescript) demonstrating the RN surface — patch and
full-file inputs, unified/split toggle, expand/collapse, scheme-aware themes,
with both the native JSI engine and the web WASM fallback. It imports the
library from source; see its `README.md`.

```sh
vp install        # installs all workspace deps (library + example)
cd example-expo
pnpm web          # web (WASM fallback)
pnpm android      # device/emulator (New Architecture required)
```

## Development

Prerequisites: Node (managed by Vite+), pnpm.

```sh
vp install    # install dependencies
vp test       # unit tests (vitest)
vp check      # format + lint + type-check (oxfmt / oxlint / tsgolint)
vp pack       # build the library (tsdown → dist/)
```

Root `vp check`/`vp test` ignore `example-expo/**` (it typechecks and bundles
against its own Expo toolchain with `pnpm -F example-expo typecheck` /
`expo export --platform android|web`).

Tests are fixture-driven. `tests/helpers/invariant.ts` carries the hunk-geometry
invariant checker: every fixture (including large synthetic patches) must
produce zero cross-field inconsistencies, and `tests/helpers/digest.ts` offers
compact snapshot digests.

## Limitations

- **Rendering is thin-view:** components are present and `vp pack` emits the
  `react-native-diff/react-native` subpath, but their render-layer tests
  (RTL/`react-test-renderer`) and the builder-bob build output are deferred to
  release prep — everything downstream of the JSX is pure and unit-tested.
- **Line selection / annotations (v0.3): not yet complete**; `onSelectionChange`
  / `onExpandChange` work, but multi-line drag selection and the imperative
  `clearSelection()` ref are covered only by the pure primitives; RTL render
  tests for them come at release prep.
- `parsePatchFiles` returns patch-local line arrays for patch input
  (`isPartial === true`) — those diffs cannot expand collapsed context; use
  `parseDiffFromFile` to get full-file context.
- React Native **New Architecture is required** for the JSI Oniguruma engine;
  the provider rejects with a clear error when the engine is unavailable.
  Tokenization degrades to plain text when no initialized highlighter exists.
- **Partial diffs cannot expand context** (see above); hydration from loaded file
  contents is not implemented.

## License

MIT
