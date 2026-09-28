# Engineering decisions

Record of decisions made while implementing `react-native-diff`, and how they
diverge (or follow) the plan in [`GUIDE.md`](../GUIDE.md). These were validated
against the reference sources at `/home/atheeq/src/pierre` (`@pierre/diffs`
`packages/diffs`) and `/home/atheeq/src/jsdiff` (diff@9.0.0).

## Phase 1 — pure core (model, parser, full-file diffing)

- **Model keeps pierre's field vocabulary, not the guide's trimmed `ChangeBlock`.**
  The guide's §5 model collapses context runs out of a hunk. The reference uses
  `hunkContent: (ContextContent | ChangeContent)[]`, which the row walker, the
  geometry invariant checker, and the highlight slicing all depend on. We keep
  the guide's public names (`DiffFile`, `Hunk`) with pierre's field names
  (`additionLines/deletionLines`, `isPartial`, `splitLineCount/Start`,
  `unifiedLineCount/Start`, `noEOFCR*`, `hunkSpecs`/`hunkContext`, …).
- **`rename` is modeled as `rename-pure` | `rename-changed`**, not the guide's
  single `renamed`: a 100%-similarity rename has no hunks and renders as a
  bare file (name-only) row; `rename-changed` carries content. Dropping the
  distinction would be irreversible later.
- **`diff` (jsdiff) is a regular `dependencies` entry, not a peer.** There is
  no singleton constraint on jsdiff (unlike the Shiki highlighter), so forcing
  consumers to install it adds failure modes for no benefit. Matches pierre.
- **`detachString` / `TextEncoder.encodeInto` is dropped** (guide §5). Retained
  line strings keep the raw patch alive; Hermes does not guarantee the buffer
  path. Lone-surrogate and BOM characters survive naturally (verified by tests)
  because parsing is pure string math.
- **Recover-and-log default + `throwOnError` strict mode.** Ported verbatim:
  malformed first-char lines are salvaged, declared hunk ranges that disagree
  with the parsed body are **repaired** via `getHunkSideStartBoundary`, and
  format-patch `-- ` version trailers end hunks early.
- **Realignment is two passes**: `realignChangeContentBySimilarity` _and_
  `slideBlankBoundaryBlocksUp`, with guards
  `MAX_ALIGNMENT_COMPARISONS = 4096` and `MIN_IMPROVEMENT_PER_PAIR = 0.5`.
  The guide only mentions "pair by similarity"; the blank-run slide is part of
  the reference behavior and affects rendered pairing.
- **`tsconfig` uses `moduleResolution: bundler`** (guide §4). The scaffold was
  `nodenext`, which dragged in extension-mandatory imports. Bundler resolution
  is RN/Metro-friendly and keeps source imports extensionless; the tsdown build
  and vitest both accept it.

## Phase 2 — rows, decorations, Shiki-bridge pure units

- **Rows carry per-column `LineCell`s, not one row-level type.** A split
  change row legitimately has a `change-deletion` left column and a
  `change-addition` right column (or an empty buffer side). The row-level
  `lineType` is kept as a convenience for the unified view.
- **`computeDiffRows` slices windows in final row space** (separators included).
  The reference walker's `startingLine`/`totalLines` are _line-row_ space
  (separators excluded); the ported window machinery remains in the code for
  the virtualization pass (v0.4) but the public API slices the materialized
  array so a render list's `getItemLayout` indexing is exact.
- **Partial diffs collapse gaps even in `expandUnchanged` mode** — they carry
  no surrounding file content to render, so the gap becomes a non-expandable
  separator. This matches the reference `getExpandedRegion` early return.
- **`computeLineDiffDecorations` returns plain `{start,length}` ranges** and
  never bails on `lineDiffType: 'none'`/long lines return `null`. The renderer
  intersects ranges with token offsets (v0.4/phase 3) — no Shiki `decorations`.
- **Structural `TokenLike` type instead of importing `@shikijs/core`** in the
  segment intersection: keeps the pure core dependency-free and unit-testable.
- **Theme tokens keep syntax colors separate from chrome colors** (guide §12).
  Light backgrounds ~12% opaque, dark ~20%, per the reference tonal guidance;
  `mergeDiffThemes` accepts both nested and flat overrides via a deep partial.

## Codebase conventions

- All pure-core modules live under `src/` with no `react-native` imports.
- Tests use vitest through Vite+ (`vp test`); `tests/helpers/invariant.ts`
  carries the geometry invariant checker and is run against every fixture —
  the highest-value regression net (the guide's parser is the risky phase).
- `vp check` (format + lint + type-check) and `vp pack` are the CI gate; both
  are green (`vp check`, 139 unit tests across 14 files, dist build).

## Phase 3 — RN rendering surface (revisions applied during execution)

- **Version base = Expo SDK 57** (per request; verified in
  `/home/atheeq/src/expo` `templates/expo-template-default`): react 19.2.3,
  react-native 0.87.0, @types/react ~19.2.2. Shiki ^4.4.3, engine ^0.3.12.
- **Thin components + pure logic tests.** Every visual decision
  (`render/logic.ts`), decoration/row computation (`render/rendering.ts`), and
  the batched tokenize pipeline (`render/tokenize-pipeline.ts`) is pure,
  unit-tested in node. The RN components (`DiffRow`, `DiffSeparatorRow`,
  `DiffView`) are mechanical JSX over the logic.
- **RTL render-render tests and builder-bob output deferred to release prep**
  (deliberately postponed per plan review request).
- **Published `react-native-shiki-engine` v0.3.12 API differs from the local
  source** (`/home/atheeq/src/react-native-shiki-engine`): the published build
  exports only `createNativeEngine`/`isNativeEngineAvailable`/`Spec`,
  `createNativeEngine({ maxCacheSize })`, and no `attachMemoryPressureHandler`.
  The provider targets the **published** API; `attachMemoryPressureHandler`
  will be adopted if/when the engine publishes it.
- **`@shikijs/langs/*` modules export `LanguageRegistration[]`** (not a single
  registration). `HighlighterManagerDeps` / `DiffHighlighterProviderProps` use
  `LanguageInput[]`/`ThemeInput[]` (which accept the array form), and type-safe
  rendering keeps the native engine behind an injected factory so tests run on
  `@shikijs/engine-javascript` without any device.
- **`codeToTokensBase` is synchronous** on a fine-grained
  `createHighlighterCore` instance (the `Promise` overload belongs to the
  lazy singleton-shorthand API), matching the guide §10.2 usage.

## Phase 4 (v0.4) — review pass against the reference

Findings from re-reading the core against `@pierre/diffs` and fixing them, each
committed separately:

- **`intersectDecorationsWithTokens` mutated its input.** `normalizeRanges`
  seeded its merge list with the caller's first range object and grew it in
  place, so the memoized decoration maps widened on every re-render. Merging now
  returns fresh ranges.
- **Tokenization must take a prefix, not a window.** The v0.4 plan asserted that
  windowed highlighting "matches pierre's windowed-highlight behavior"; it does
  not — upstream forces `startingLine = 0; totalLines = Infinity` whenever it
  highlights, because a mid-file slice has no grammar state. `DiffView` now
  tokenizes `[0, windowEnd)` per side.
- **Languages resolve per side.** `resolveDiffLanguages` mirrors upstream's
  `getDiffLanguages`: an explicit override applies to both sides, otherwise
  deletions resolve from `prevName` and additions from `name`, and the model's
  `lang` from `parseDiffFromFile` reaches the view.
- **Plain-text rows no longer keep their line terminator.** Shiki strips it from
  tokenized lines; the plain fallback did not, so un-highlighted rows were one
  line taller than the layout reserved.
- **Annotations are indexed by side + line number.** `annotationsForRow` scanned
  the whole list and `DiffView` called it twice per row (layout extras +
  render); both now share one index per render pass.
- **One theme source.** `DiffScheme` was declared twice and `DiffView` ignored
  `DiffThemeProvider`, so the provider had no effect. The type and pure
  `resolveScheme`/`resolveChromeTheme` helpers live in `themes.ts`; `DiffView`
  defers to the nearest provider when it has no view-level overrides.
- **Rendered sizes come from the theme.** `DiffRow`/`DiffSeparatorRow` hardcoded
  20/28px while the layout math used the metric props, so overriding a metric
  desynced `getItemLayout` from what rendered; `DiffTheme.typography` had no
  consumer at all. Components now read typography + one shared `RowMetrics`, and
  `tabSize` drives a unit-tested `expandTabs` (RN has no `tab-size`).
- **The `react-native` subpath ships.** `index.rn.tsx` was orphaned; the build
  emits both entries and `react`/`react-native`/`@shikijs/core`/
  `react-native-shiki-engine` are optional peer dependencies, which also stops
  the bundler inlining React's jsx runtime.

Settled: **the ported row-window machinery was removed.** `computeDiffRows`
always walked the whole diff and sliced, so the binary-search seek, hull
clipping and range mapping in `rows.ts` never ran: they were a second windowing
implementation in _line-row_ space while the public window
(`startRow`/`rowCount`) is in _final-row_ space, separators included. Removing
them (466 lines) leaves one walker with no cursor state, and windowed
_derivation_ stays the render list's job — `FlatList` with exact
`getItemLayout` today, a recycler later. `tests/rows-matrix.test.ts` pins the
walker's invariants across 12 fixtures × styles × thresholds × expansion
states, which is what made the deletion safe: before/after row digests for all
720 combinations are byte-identical.

Deviations kept deliberately, now documented rather than claimed as parity:
`tokenizeMaxLength` counts **characters** here (upstream counts **lines**), and
partial diffs still cannot expand context (upstream hydrates them from loaded
file contents via `hydratePartialDiff`).

## Phase 5 — the render list: Legend List replaces FlatList

`FlatList` cannot render variable-height items without either measuring them or
being told their size, so the v0.4 pass maintained a parallel model of scroll
geometry (per-row heights + prefix sums) purely to satisfy `getItemLayout`. Every
annotation block, no-EOF marker and separator was a chance for that model to
disagree with what actually rendered.

The list is now `@legendapp/list` (3.4.0), and it measures. What changed:

- **`getFixedItemSize`** hands over the heights we know and returns `undefined`
  for rows with host-rendered annotation blocks, so the list measures exactly
  those. The estimate-versus-reality class of bug is gone rather than mitigated.
- **`extraData` is load-bearing.** The list memoizes each row container on
  `[itemKey, data, extraData]`, and our row objects are stable across renders, so
  changed token segments, selection or theme must travel through `extraData` or
  recycled rows render stale content. `DiffView` builds it as one memoized token.
- **Recycling needs stateless rows.** `recycleItems` is on because `DiffRow` owns
  no state (selection, expansion and theme live in `DiffView`). Per-row state
  added later must use the library's `useRecyclingState`/`useRecyclingEffect`.
- **The tokenization window comes from the list.** `onViewableItemsChanged`
  reports `start`/`end` plus buffered edges; `advanceListWindow` holds the prefix
  until the viewport moves `tokenWindowStep` (25) rows past it, because
  tokenizing re-runs Shiki over the whole prefix.
- **`maintainVisibleContentPosition` defaults to `{ data: true }`** so expanding
  or collapsing a hunk above the viewport keeps the reader's place.

Deleted: `DiffFlatList`, `render/window.ts` (viewability→window math the list now
performs), `computeRowLayout`/`RowLayout` (prefix sums), the `virtualize` /
`virtualizeThreshold` switch and the ScrollView path. `layout.ts` is down to row
metrics and the fixed-size rule. The whole Legend List surface lives in
`render/legend-list.ts` (pure, unit-tested prop mapping) plus
`render/DiffLegendList.tsx` (the JSX shell), so the library API is one file to
update on a version bump.

Tradeoff kept on purpose: a small diff now also goes through the list. The list
handles short lists fine, and keeping one code path is worth more than the
ScrollView mode it replaced.

### Review pass on the Legend List integration

An independent review of the swap found five things worth fixing; each landed as
its own commit:

- **A size claim is a promise.** The list caches a numeric `getFixedItemSize` and
  skips measuring, so the claim is only made when the height is certain:
  separators (they set their own height) and line rows that cannot grow. Wrapped
  rows (the default), rows with annotation blocks and rows with a no-EOF marker
  return `undefined` and are measured. `noEofHeight` and its claim are gone with
  it — the marker renders inline, so the claim was fiction. Related: the unified
  gutter stacked its two numbers in a column, which made every unified row taller
  than one line; the numbers now sit side by side.
- **The prefix must never lag a visible row.** Growth was gated on the _buffered_
  end, so a short diff in a tall viewport (never scrolled) and the tail of every
  scroll step rendered un-highlighted. The list's report now carries the visible
  end explicitly, and a visible row extends the prefix immediately with a step of
  headroom; read-ahead alone still waits for the step.
- **Rows are keyed by content, not position.** Index keys meant the list's scroll
  anchor restored a different row after expansion, and measured sizes were
  carried between files by index. `diffRowKey` derives identity from the lines a
  row shows (or a seam's hunk and direction); uniqueness is asserted across every
  fixture, style and expansion combination in `tests/rows-matrix.test.ts`, and
  `datasetKey` scopes keys so one file cannot inherit another's sizes.
- **The plain-text budget belongs to the side, not the window.** Comparing it to
  the batch (which is the ever-growing prefix) made a large diff degrade partway
  through scrolling and stay degraded, because the prefix never shrinks. It now
  measures the whole side, matching the reference's whole-diff `isDiffMassive`.
- **`extraData` was inert.** The memoized row token did not matter while
  `useSideSegments` returned a fresh object each render; both are stable now, so
  the list's row memo works. The token covers every value the row renderer reads,
  which is the contract the container memo relies on.

Deliberate deviations recorded by the review:

- **`recycleItems` defaults to `true`** where the library defaults to `false`.
  Our rows are stateless, so reuse is safe — with the documented caveat that a
  host annotation component's own state resets when its row is recycled away.
- **Annotated rows paint at `estimatedItemSize` until measured**, so a host
  annotation may briefly render at the wrong height; the library's
  `experimental_hideItemsUntilMeasured` is the lever if that ever shows.
- **`tokenizeMaxLength` counts characters** where the reference counts lines.

### Known warts

- In the `react-native-diff/react-native` entry, `DiffRow` resolves to the _row
  component_: the entry re-exports the core package (where `DiffRow` is the row
  union) and then exports the component under the same name, and an explicit
  export wins over a star export. The row union stays reachable from the core
  entry (`react-native-diff`). Renaming either one is a public-API change, so it
  is documented rather than fixed.
- `DiffRow`/`DiffSeparatorRow` require `metrics`: their `minHeight`/`height` must
  match what the list was told, so the values are not optional.
