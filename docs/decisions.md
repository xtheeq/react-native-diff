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
