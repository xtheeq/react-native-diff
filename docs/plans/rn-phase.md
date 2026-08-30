# Phase 3 — RN rendering surface: plan

Status: **planned** (research validated against local sources). Builds on the
completed pure core (Phase 1–2, see `decisions.md`).

## 1. Scope

Deliver the renderable half of `react-native-diff` per GUIDE §10–§11, §12:

1. Highlighter provider (`DiffHighlighterProvider`) over `@shikijs/core` +
   `react-native-shiki-engine` (New Architecture).
2. Theme plumbing (`DiffTheme` + scheme resolution via React context).
3. Unified `<DiffView>` / `<DiffRow>` with separators, gutter numbers/signs,
   per-line token rendering, word-mark decorations (tokens × decorations).
4. Split view: paired columns, buffer rows, divider.
5. Tokenize guardrails + batching (GUIDE §14 budget rules).
6. Tests for all of the above, plus the language resolver and `'text'` fallback
   (pure parts already tested).

Explicitly **deferred** to later phases: line selection & annotations (v0.3),
FlatList virtualization & windowed re-parse (v0.4), example apps (v0.4).

## 2. Ground-truth research (local sources)

| Source                                        | Version/facts                                                                                                                                                                                                                                                                                                                                                                                          |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `/home/atheeq/src/react-native-shiki-engine`  | **v0.3.12**. Built with `react-native-builder-bob` → `lib/module` + `lib/typescript`. Peers: `react >=19`, `react-native >=0.73`, `@shikijs/core ^4`, `@shikijs/types ^4`, `@shikijs/vscode-textmate ^10`. Workspace catalogs RT **0.87.0**, **react 19.2.x**, **shiki 4.4.3**. Tests run in **vitest `node` env** with `vi.mock('react-native', …)` and a real `createHighlighterCore` (wasm engine). |
| `examples/shared/contexts/highlighter/*`      | Canonical provider: module-level singletons, `initializationPromise` ensure-once, `createNativeEngine` + `attachMemoryPressureHandler`, `createHighlighterCore({ langs, themes, engine })`, `codeToTokensBase`, unmount cleanup via `disposeTimer`. Context = `{ initialize, tokenize, dispose }`.                                                                                                     |
| `examples/shared/components/TokenDisplay.tsx` | `ThemedToken[][]` → nested `<Text>`; `color` from token; `fontStyle` italic via `(fontStyle & 1)`. Our `intersectDecorationsWithTokens` produces exactly the segments this renders.                                                                                                                                                                                                                    |
| `/home/atheeq/src/react`                      | React 19.x (context consumed with `use()`).                                                                                                                                                                                                                                                                                                                                                            |
| `/home/atheeq/src/react-native`               | RN ≥ 0.73 for New Architecture (JSI/TurboModule).                                                                                                                                                                                                                                                                                                                                                      |

## 3. Key decisions

### 3.1 Build pipeline → `react-native-builder-bob` (recommended)

- Our tsdown `dist/index.mjs` (ESM-only) is not the shape RN/Metro consumers
  expect. The reference **engine itself uses builder-bob**, and GUIDE §4
  recommends it. Bob emits `lib/commonjs`, `lib/module`, `lib/typescript`.
- package.json: `main` → `lib/commonjs/index.js`, `module` → `lib/module/index.js`,
  `types` → `lib/typescript/src/index.d.ts`, `react-native` → module build.
- Keep `vite-plus` for tests/lint/fmt (bob only handles compilation);
  add `react-native-builder-bob` as devDep with a `react-native-builder-bob`
  config block mirroring the engine's.
- **Node-only entry stays pure.** The library exports two subpaths:
  - `react-native-diff` — pure model/parser/rows (today's `src/index.ts`; no RN
    import any where; still usable from node).
  - `react-native-diff/react-native` — RN components + provider (new
    `src/index.rn.tsx`). Mirrors `@pierre/diffs/react` subpath-style:
    `exports` map with two entries.
- tsconfig: keep `moduleResolution: bundler` for sources; bob uses its own
  build tsconfig (as the engine does).

### 3.2 Test stack → vitest (node env) with mocked RN + real Shiki (recommended)

- Follow the engine repo's proven pattern: keep `vite-plus/test`, set
  `environment: 'node'`, and mock the RN surface in tests.
- `react-native` mocked (TurboModuleRegistry/AppState/Platform/`View`/`Text`…)
  — use `@testing-library/react-native`'s jest preset analogs or explicit
  `vi.mock('react-native')`, exactly as the engine repo does.
- Highlighter in tests: real `@shikijs/core` + **JavaScript regex engine**
  (`@shikijs/engine-javascript`) so tokenize runs in node without native
  bindings; provider tests mock `react-native-shiki-engine`'s
  `createNativeEngine` with that JS engine (identical `RegexEngine` shape).
- Component render assertions via `react-test-renderer` (react 19) — no device.
- This keeps ONE runner (`vp test`) across pure + RN layers.

### 3.3 Dependency layout

- `peerDependencies` (host owns): `react`, `react-native`,
  `react-native-shiki-engine`, `@shikijs/core`.
- `peerDependenciesMeta.optional`: `@shikijs/langs`, `@shikijs/themes`
  (host imports grammars/themes statically).
- `dependencies`: `diff` (unchanged — one canonical jsdiff instance).
- `devDependencies` (this repo): `react`, `react-native`,
  `react-test-renderer`, `@testing-library/react-native`, `@shikijs/*`,
  `@shikijs/engine-javascript`, `react-native-shiki-engine`,
  `react-native-builder-bob`.

## 4. Module map

```
src/
  index.ts                 (existing) pure entry — unchanged API
  index.rn.tsx             NEW RN entry: re-exports pure + RN exports
  highlighter/
    context.ts             HighlighterContext + DiffHighlighterContextType
    provider.tsx           DiffHighlighterProvider (singleton ensure-once)
    hooks.ts               useDiffHighlighter / useHighlightedLine
    tokenizer.ts           tokenizeLine(code, lang, scheme) facade +
                           plain-text fallback + guards
  theme/
    ThemeProvider.tsx      DiffThemeProvider (scheme + mergeDiffThemes)
    useDiffTheme.ts
  render/
    DiffView.tsx           orchestrates rows (unified first, then split)
    DiffRow.tsx            gutter + code column(s) + word marks
    DiffSeparatorRow.tsx   seam row + expand affordance
    DiffFileHeader.tsx     optional composed header
    useDiffRows.ts         memoized computeDiffRows + cache key
    useLineSegments.ts     per-line tokens × decorations intersection
```

## 5. Component behavior contracts (from GUIDE §11)

- `DiffViewProps` exactly as GUIDE §11.1 (`diff: DiffFile | string`,
  `diffStyle`, `expandUnchanged`, `theme`, `scheme`, `languageOverride`,
  `maxLineDiffLength`, `wrapLines`, `showLineNumbers`, `onChangePress`,
  `onSelectionChange`, `virtualize`, `rowHeight`, `renderHunkHeader`,
  `renderFileHeader`).
- Row derivation: `useDiffRows` memoizes `computeDiffRows(file, opts)` keyed
  on `file.cacheKey ?? patch` + style/mode options (pure). `diff` string →
  `parsePatchFiles` internally (cached).
- Encoding of rows → views: `DiffRow` binds `LineCell`/`DiffSeparatorRow` to
  the RN layout in GUIDE §11.2 (gutter number column(s), `+`/`−`/`␣` sign,
  line background, token `<Text>` fragments, `textBackgroundColor` for word
  marks, `\ No newline at end of file` marker, `accessibilityLabel`).
- Tokens: `tokenizeLine(sideText, lang, scheme)` via `codeToTokensBase`;
  changed lines go through `computeLineDiffDecorations` +
  `intersectDecorationsWithTokens(deletion→'removed', addition→'added')`.
- Guards: `tokenizeMaxLineLength` (~1000) and whole-side
  `tokenizeMaxLength` → render as plain text; `maxLineDiffLength` → skip word
  marks (guide §14).
- Split: rows with one `LineCell` render the other column as a buffer;
  divider from `DiffTheme.colors.divider`.

## 6. Sequencing (each step shippable/testable)

| #    | Step         | Deliverable                                                                                      | Exit criterion                                                                    |
| ---- | ------------ | ------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------- |
| 3.1  | Toolchain    | bob build config, exports map, peers, devDeps; keep `vp check/test` green; add `theme/` provider | `vp pack` emits `lib/{commonjs,module,typescript}`; pure tests still pass         |
| 3.2  | Provider     | `highlighter/` provider+hooks+tokenizer; JS-engine mocks                                         | provider ensure-once/dispose/missing-engine tests green                           |
| 3.3  | Unified view | `render/DiffView` + `DiffRow` + `DiffSeparatorRow` (unified), token pipeline, lint guards        | renders patch + full-file diffs; decorations×tokens on changed lines; a11y labels |
| 3.4  | Split view   | paired columns, buffer side, divider                                                             | split fixture rows render correct column cells                                    |
| 3.5+ | Later        | selection (v0.3), virtualization (v0.4), examples                                                | documented roadmap                                                                |

## 7. Risks & mitigations

| Risk                                                           | Mitigation                                                                                                                                                                                   |
| -------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Component tests can't run on a device here                     | `react-test-renderer` + mocked `react-native` mirror the engine repo's proven `vi.mock('react-native')` pattern; any native-only path is guarded and separately smoke-tested in example apps |
| React 19 + `react-test-renderer` deprecation churn             | Prefer `@testing-library/react-native` if it renders without RN native bits; otherwise keep the pinned `react-test-renderer` devDep and a thin render harness                                |
| New Architecture required (no engine on old arch / web)        | `isNativeEngineAvailable()` guard → clear error; host supplies WASM fallback on Expo web (guide §16)                                                                                         |
| ESM-only consumers                                             | bob `lib/commonjs` + `main` field covers Metro/CJS; keep `module` for bundlers                                                                                                               |
| RN library importing `react-native` breaks node-only host code | Subpath split (`react-native-diff` pure vs `.../react-native` RN) keeps node consumers clean                                                                                                 |

## 8. Acceptance criteria

- `vp check` green; `vp test` green for new provider/component suites with
  mocked RN + real (JS-engine) Shiki tokenization.
- `vp pack` produces `lib/commonjs` + `lib/module` + `lib/typescript`;
  `react-native-diff/react-native` subpath resolves.
- Basic unified + split diffs render correct rows, numbers, backgrounds,
  signs, and word-level marks for representative fixtures; `text` fallback and
  guard bails verified.
- Pure-core suites remain green (no behavior regression); decisions doc
  updated.

## Update log

- **2026-08 (plan→execution, per review):** deps pinned to **Expo SDK 57** (react
  19.2.3, RN 0.87.0, shiki ^4.4.3, engine ^0.3.12). Decided to **defer the
  builder-bob switch and the RTL render-render tests to release prep**; ship
  thin components + pure logic tests now. Discovered the **published** engine
  v0.3.12 API (`createNativeEngine({ maxCacheSize })`, no
  `attachMemoryPressureHandler`) differs from the local source — the provider
  targets the published API. `@shikijs/langs/*` default exports are
  `LanguageRegistration[]`, so manager/provider types use `LanguageInput[]` /
  `ThemeInput[]`. Confirmed `codeToTokensBase` is sync on a fine-grained
  `createHighlighterCore`.
- Executed: highlighter manager/provider, theme provider, unified + split
  `DiffView`/`DiffRow`/`DiffSeparatorRow`, batched per-side tokenize pipeline
  (multi-line grammar state) with word-mark intersection, guards
  (`tokenizeMaxLineLength`, `maxLineDiffLength`, plain fallback), 20 new unit
  tests (real Shiki via `@shikijs/engine-javascript` in node). Remaining from
  this phase's original plan: builder-bob + subpath wiring, RTL render tests,
  example apps — deferred to release prep.
