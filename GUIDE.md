# Building `react-native-diff`

A complete engineering guide for building a **standalone, external, React Native–specific
diff viewer library** — syntax‑highlighted unified/split diffs, word‑level change
highlighting, collapsed context, selection hooks, and (later) annotations, powered by
Shiki + the JSI Oniguruma engine. Nothing in this guide assumes a host product; the
library is framework‑agnostic RN and publishes its own version.

---

## Table of contents

1. [TL;DR — outcome & build order](#1-tldr)
2. [Research findings](#2-research)
3. [Architecture & principles](#3-architecture)
4. [Package & toolchain setup](#4-toolchain)
5. [Data layer — the diff model](#5-model)
6. [Patch parser](#6-parser)
7. [Full‑file diffing (`before`/`after`)](#7-fullfile)
8. [Word/char decorations](#8-worddiff)
9. [Row iteration model](#9-rows)
10. [Syntax highlighting integration](#10-highlighter)
11. [RN rendering components](#11-render)
12. [Theming](#12-theme)
13. [Selection & annotations](#13-selection)
14. [Virtualization & performance](#14-performance)
15. [Testing strategy](#15-testing)
16. [Example apps](#16-examples)
17. [Distribution & release](#17-distribution)
18. [Reference map (files to read)](#18-references)
19. [Build checklist / roadmap](#19-roadmap)

---

## 1. TL;DR — outcome & build order

**Outcome:** an npm package that takes either a raw **patch string** (`git diff`/unified)
or **full `before`/`after` file contents**, and renders a pixel‑accurate, syntax‑highlighted,
unified/split diff with word‑level added/removed emphasis, collapsible unchanged context,
optional line selection, and a pluggable Shiki theme — while staying under 60 KB of own
JS before Shiki.

**Build order (each phase is independently shippable/testable):**

1. Diff model + patch parser (pure TS, no RN) — _the phase that carries the risk._
2. Word/char decoration computation (pure TS; jsdiff).
3. Row iteration model (pure TS) — unified then split.
4. Highlighter provider (RN context around `createHighlighterCore` + `createNativeEngine`).
5. Rendering components — unified view first, then split.
6. Theming tokens + dark/light.
7. Selection → annotations → comments (optional phases).
8. Virtualization + large‑file fallbacks.
9. Examples, docs, release.

---

## 2. Research findings

The design below is distilled from studying two production systems plus the RN/Shiki
ecosystem. All references are listed in §18.

### 2.1 The reference architecture: `@pierre/diffs`

Pierre's "Diffs" library (`@pierre/diffs`) is the state of the art for web diff viewing
and is **DOM‑based**: it parses patches to a JSON model, highlights per‑line with Shiki
HAST, then mounts HTML into shadow‑DOM web components. Its crucial architectural insight
for us is the strict split:

| Layer                                                                 | Portable to RN?                                                              |
| --------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Patch parsing → `FileDiffMetadata` (pure JSON model)                  | ✅ Fully portable                                                            |
| Row iteration (`iterateOverDiff`) & layout math (`processDiffResult`) | ✅ Portable (pure arithmetic)                                                |
| Word/char decorations via jsdiff                                      | ✅ Portable                                                                  |
| Shiki `codeToHast` with `decorations` + per‑line `lineInfo`           | ⚠️ `codeToHast` is DOM‑free as data, but the HTML/shadow‑DOM mounting is not |
| Web components, shadow DOM, CSS variables, `unsafeCSS`                | ❌ RN has none of these                                                      |
| Worker pool for off‑thread highlighting                               | ❌ RN worker story is poor; JSI engine replaces it                           |

**Conclusion:** port the **data + math half**, replace the **highlight + DOM half** with
`@shikijs/core` tokens + RN `<Text>`.

### 2.2 `react-native-shiki-engine` (JSI Oniguruma)

- Provides `createNativeEngine()` / `isNativeEngineAvailable()` — a synchronous,
  JSI-backed TurboModule implementing Shiki's regex engine (New Architecture only).
- Works with `@shikijs/core`'s `createHighlighterCore({ langs, themes, engine })`.
- **One highlighter instance per app**, initialized once; `codeToTokensBase` /
  `codeToTokens` are then synchronous.
- Process-wide compiled‑pattern cache with memory budget + `attachMemoryPressureHandler`.
- Its `examples/expo-app` is the compatibility baseline for Expo SDK + RN versions.
- Token → RN rendering pattern is shown by `examples/shared/components/TokenDisplay.tsx`:
  map `ThemedToken[][]` → nested `<Text>` with `color` + `fontStyle` from the token bitmask.

### 2.3 `@shikijs/*` (Shiki v3/v4)

- `@shikijs/core` is environment-agnostic (no DOM in `codeToTokens`/`codeToTokensBase`,
  which return `ThemedToken[][]` = `{ content, color, offset, fontStyle }[]`).
- `@shikijs/langs` ships each language as its own ES module (`import ts from
'@shikijs/langs/typescript'`) — Metro/static-import friendly; bundle only what you need.
- `@shikijs/themes` ships theme modules; or pass a raw theme object
  (`{ name, tokenColors, colors, bg, fg }`).
- `codeToTokens` supports dual `themes: { light, dark }` for scheme switching.

### 2.4 jsdiff (`diff`)

- Pure JS, no Node built-ins → Hermes-safe.
- `createTwoFilesPatch` — full-file diff generation.
- `diffChars` / `diffWordsWithSpace` — word/char-level decorations.
- `parsePatch` — lenient patch parsing (useful only for a fast-path check, not the model;
  see §6).

### 2.5 Key design lesson

Highlighting **cannot** be done by highlighting the raw patch text: added/deleted lines
must be paired across the two file versions so unchanged context aligns, line numbers
remain truthful, and split view can pair columns. Hence: **parse first, then highlight
each side's full-file content, then slice back to rows.** This is exactly what pierre's
`renderDiffWithHighlighter` does (build synthetic full contents per side, `codeToHast`,
`getLineNodes` → per-line nodes) and what we'll do with tokens.

### 2.6 Existing RN diff libraries — why none qualify (2026 survey)

| Library                                                                  | Verdict                                                                                                                                                                                                     |
| ------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `react-native-diff-view` (monolist)                                      | Abandoned (2018-era, npm health ~F). Its `gitdiff-parser` + widget model is brittle, no inline highlight, no split pairing maintained.                                                                      |
| `react-diff-view` / `react-diff-viewer` (praneshr/superblocksteam forks) | Web/DOM only; not RN.                                                                                                                                                                                       |
| `vercel-labs/react-native-diffs`                                         | Brand-new (2026), renders only _fenced diff/patch text_ via its own MarkdownView native markup. No token-level highlight, no split, no per-line extension, no selection/comments API, no sizable community. |
| Hand-rolled (this guide)                                                 | Full control over model, highlight, selection, annotations, styling; depends only on `@shikijs/core` + `react-native-shiki-engine` + `diff` (all actively maintained).                                      |

---

## 3. Architecture & principles

```
┌────────────────────────────────────────────────────────────┐
│  public API layer (components/hooks)                        │
│  DiffView  DiffRow  DiffSeparator  useDiffHighlighter       │
├────────────────────────────────────────────────────────────┤
│  render core (RN views, JSX, theme tokens, selection)       │
│    row → gutter + token <Text> + decorations overlay        │
├────────────────────────────────────────────────────────────┤
│  pure core (no react-native, no DOM, unit-testable)         │
│    parse-patch.ts  from-content.ts  rows.ts  word-diff.ts   │
│    model: DiffFile  Hunk  DiffLine  DiffRow                 │
├────────────────────────────────────────────────────────────┤
│  Shiki bridge (RN)                                          │
│    DiffHighlighterProvider  tokenizeLine  languageResolver  │
├────────────────────────────────────────────────────────────┤
│  deps: @shikijs/core, react-native-shiki-engine, diff       │
└────────────────────────────────────────────────────────────┘
```

**Principles**

1. **Pure core, thin view.** All algorithms (parsing, rows, decorations) live outside
   RN so they are fast to test and reuse in any JS environment.
2. **Highlight = tokens, not HTML.** `codeToTokensBase` → per-line `ThemedToken[]`;
   word-diff decorations are intersected with token offsets in JS (no Shiki `decorations`).
3. **Truthful model.** Never render patch text directly; always render from the parsed
   model with real per-side line numbers.
4. **Stability by identity.** Memoize rows/line-token outputs keyed on
   `cacheKey(patch or file hash)`; keep object identity stable across re-renders.
5. **Availability > perfection.** Large files degrade to plain text + `lineDiffType:
none` (mirroring the reference implementation's `isDiffMassive` guard).

---

## 4. Package & toolchain setup

**Repo shape** (single package with two example apps):

```
react-native-diff/
  package.json
  tsconfig.json
  src/                    # library source (TS)
  lib/                    # compiled JS + .d.ts (builder output)
  example/                # bare RN app (android/ios)
  example-expo/           # Expo app
  test/                   # unit tests (parser, rows, decorations)
  __snapshots__/
  docs/
```

**Tooling choices** (pick one set):

- **Package manager:** pnpm or bun. (Shiki engine example uses pnpm; both fine.)
- **TypeScript:** strict; `moduleResolution: bundler`.
- **Build:** `react-native-builder-bob` (the RN default; produces `lib/commonjs`,
  `lib/module`, and per-platform `.js`/`.d.ts`) **or** `tsup` with dual ESM/CJS.
  Do **not** publish raw `src/` only — consumers expect `main`/`module`/`types`.
- **Tests:** `vitest` + `@testing-library/react-native` or `jest-expo`. Pure-core tests
  run on node; component tests on jest-expo.
- **Lint/format:** eslint + prettier, CI on GitHub Actions (matrix: typecheck, unit,
  component).

**Base `package.json` skeleton:**

```jsonc
{
  "name": "react-native-diff",
  "version": "0.1.0",
  "main": "lib/commonjs/index.js",
  "module": "lib/module/index.js",
  "types": "lib/typescript/src/index.d.ts",
  "react-native": "lib/module/index.js",
  "files": ["lib/", "src/"],
  "peerDependencies": {
    "react": "*",
    "react-native": "*",
    "react-native-shiki-engine": "*",
    "@shikijs/core": "^3.0.0 || ^4.0.0",
    "diff": "^7 || ^8 || ^9",
  },
  "optionalPeerDependencies": {
    "@shikijs/langs": "*",
    "@shikijs/themes": "*",
  },
}
```

> `react-native-shiki-engine` and `@shikijs/core` are **peers** — the native module and
> the single highlighter must be owned by the host app, never duplicated per library.

---

## 5. Data layer — the diff model

Port the _shape_ of the reference `FileDiffMetadata`/`Hunk` model (trimmed to what RN
rendering needs). The model must be pure JSON (serializable) — this keeps the parser
cacheable and testable, and lets you persist/transport it later.

```ts
// src/model.ts
export type DiffFileType = "new" | "deleted" | "modified" | "renamed";
export type DiffLineType = "context" | "context-expanded" | "change-deletion" | "change-addition";

export interface ChangeBlock {
  deletions: number; // count of '-' lines in this block
  additions: number; // count of '+' lines in this block
  deletionLineIndex: number; // index into file.deletionLines[]
  additionLineIndex: number; // index into file.additionLines[]
}

export interface Hunk {
  additionStart: number; // '@@ -a,b +c,d @@' => c
  additionCount: number;
  deletionStart: number; // => a
  deletionCount: number;
  hunkContext?: string; // trailing text of the @@ header
  hunkSpecs?: string; // raw header, for separators
  collapsedBefore: number; // unchanged lines before this hunk
  changeBlocks: ChangeBlock[];
  // precomputed rendered-row bookkeeping for both styles:
  splitLineStart: number;
  splitLineCount: number;
  unifiedLineStart: number;
  unifiedLineCount: number;
  noEOFCRDeletions: boolean; // '\ No newline at end of file'
  noEOFCRAdditions: boolean;
}

export interface DiffFile {
  file: string;
  prevName?: string;
  type: DiffFileType;
  isPartial: boolean; // true => only patch lines, context can't expand
  additions: number;
  deletions: number;
  hunks: Hunk[];
  deletionLines: string[]; // old version (full file when !isPartial)
  additionLines: string[]; // new version (full file when !isPartial)
  language?: string; // explicit override
  mode?: string;
  newObjectId?: string;
  prevObjectId?: string;
  cacheKey?: string; // identity for memoization
}
```

**Design notes ported from the reference:**

- `isPartial` drives whether unchanged context can be expanded (partial patches don't
  carry the surrounding file content; use `loadFileContents` to hydrate them).
- Keep `deletionLines`/`additionLines` containing the **complete** content when
  available, so hidden context can be revealed later without re-parsing.
- Precompute `splitLineStart/Count` and `unifiedLineStart/Count` at parse time so row
  iteration and virtualization are cheap and deterministic (this is what enables
  windowed rendering later).
- **Memory:** the reference keeps a "string detach" scratch buffer
  (`TextEncoder.encodeInto`) so retained line strings don't pin the raw patch. On RN,
  **drop that optimization** (`encodeInto` isn't guaranteed on Hermes) — the model is
  still correct without it.

---

## 6. Patch parser

Port the reference parser's _semantics_ (it is hand-rolled precisely because generic
patch parsers are too lenient for AI-generated diffs). Do **not** use jsdiff's
`parsePatch` for the model.

**Responsibilities:**

1. **Split multi-file patches.** Git-style: split on `\ndiff --git ` boundaries.
   Unified-style (`--- / +++`): track hunk line counts to find file boundaries.
   Also strip format-patch header/commit metadata when present.
2. **Parse file headers.** `diff --git a/x b/x`, `+++ / ---` filenames (with
   `/dev/null` detection → `new`/`deleted`), `new file mode`/`deleted file mode`,
   `similarity index`, `index <sha>..<sha> <mode>`, `rename from/to`. Detect
   `renamed` vs `modified`.
3. **Parse hunk headers.** `@@ -a,b +c,d @@ <context>` — write a hand-rolled integer
   scanner (like the reference's `readPositiveInteger`) rather than regex-on-regex,
   since AI patches often corrupt ranges.
4. **Parse hunk body into lines + change blocks.** `' '` → context (pushed to both
   sides), `'-'` → deletion, `'+'` → addition, `'\'` → no-EOF metadata (flag the last
   line). Group consecutive `+`/`-` into `ChangeBlock`s (with `additionLineIndex` /
   `deletionLineIndex` into the per-side arrays — the reference calls this
   "realign by similarity": pair blocks by content similarity, not just position).
5. **Repair mismatched counts.** When the declared `-a,b`/`+c,d` don't match parsed
   lines, **recompute** the starts/counts (the reference computes repaired starts with
   `getHunkSideStartBoundary`, tolerating AI-generated diffs instead of throwing).
6. **Compute collapsed/line-count bookkeeping** — `collapsedBefore`, and the
   split/unified line arrays — exactly as the model requires.
7. **Partial vs full detection.** If we only have the patch, `isPartial = true` and
   `additionLines`/`deletionLines` contain only the patch's lines. If the patch is a
   **full-context single-hunk** diff, reconstruct full `before`/`after` via jsdiff
   `parsePatch` + manual hunk folding (the reference's `completePatchContents`
   heuristic: patch starts with `diff --git ` and `oldStart === 1 && newStart === 1`).

**Cache:** LRU `Map<string, DiffFile>` keyed `"${file}\0${patch}"` (cap ~16–32). Invalidate
on explicit API call only.

**Malformed-input policy:** default to _recover-and-log_ (file-level tolerance),
matching the reference's `throwOnError = false` mode. Provide `parsePatch(patch,
{ throwOnError: true })` for strict callers/tests.

---

## 7. Full-file diffing (`before`/`after`)

For consumers who have both versions (`edit`-style tools, file comparison):

```ts
function parseDiffFromFile(oldFile, newFile, options?): DiffFile {
  const patch = createTwoFilesPatch(
    oldFile.name,
    newFile.name,
    oldFile.contents,
    newFile.contents,
    oldFile.header,
    newFile.header,
    options,
  );
  // optional faster path: diffLines → model directly; but going through
  // the same parser guarantees identical output shape to parsePatch()
  return processFile(patch, { oldFile, newFile, isGitDiff: false });
}
```

Why `createTwoFilesPatch` + the _same_ parser (rather than a parallel `diffLines`
code path): one canonical model, one set of edge-case behaviors.

---

## 8. Word/char decorations

This is the piece that justifies taking `diff` as a dependency. Port the reference's
`computeLineDiffDecorations`:

```
for each changed line pair (deletion text vs addition text):
  if either exceeds maxLineDiffLength (default ~1000): skip (lineDiffType=none)
  compute jsdiff diff: 'char'  => diffChars
                       'word' / 'word-alt' => diffWordsWithSpace
  walk diff items; neutral items are copied to BOTH sides' spans;
  added/removed items go to the matching side's spans
  'word-alt' joins spans separated by a single neutral character
      (port pushOrJoinSpan's enableJoin behavior for coarser, prettier marks)
  output per side: array of { start, length } decorative ranges
      (decoration marks the *changed* character spans of that side)
```

No Shiki involvement here — decorations are plain char offsets you intersect with token
offsets in the renderer (§11).

**Edge cases:** strip trailing `\n` before diffing (it's visually trimmed); respect
`noEOF` lines; skip background for identical lines.

---

## 9. Row iteration model

Port the reference's `iterateOverDiff` + the layout decisions from
`processDiffResult`. This transforms `DiffFile` into a **flat row array** — the single
contract your virtualized list consumes.

```ts
export type DiffRow =
  | { kind: "line"; lineType: DiffLineType; deletion?: LineInfo; addition?: LineInfo } // unified: both or one side
  | {
      kind: "separator";
      hunkSpecs?: string;
      hunkContext?: string;
      collapsedUp: number;
      collapsedDown: number;
      expandable: boolean;
    }
  | { kind: "expansion" }; // triggered by user expand

export interface LineInfo {
  side: "deletions" | "additions";
  lineNumber: number; // 0 if absent (split-side buffer)
  lineIndex: number; // index into file.deletionLines/additionLines
  unifiedRow: number;
  splitRow: number;
}

function computeDiffRows(
  file: DiffFile,
  opts: {
    diffStyle: "split" | "unified";
    expandUnchanged: boolean; // 'expand' vs 'collapse' mode
    startRow?: number;
    rowCount?: number; // windowing/virtualization later
  },
): DiffRow[];
```

**Unified:** iterate hunk by hunk; emit `separator` when `collapsedBefore > 0` (or on
expanded hunks, the context rows); within a change block emit deletion rows then
addition rows (reference emits both sides as separate rows, using `max(deletions,
additions)` carefully — in unified each touched line is its own row).

**Split:** within a change block, render `max(additions, deletions)` rows; pair
deletion[i] with addition[i]; the column missing a line gets an empty buffer row
(port `createEmptyRowBuffer`). Context rows are shared → one row, two visible columns.

**Collapse mode** (`expandUnchanged: false`): context rows that aren't inside a
change block are replaced by seam runs; interaction (`collapsedUp/collapsedDown`)
calls the library's `expandHunk(up|down)` which re-runs `computeDiffRows` with an
expanded-region map. Port the reference's `HunkExpansionRegion` (`{ fromStart,
fromEnd }`) bookkeeping.

---

## 10. Syntax highlighting integration

### 10.1 Highlighter provider (RN context)

```tsx
// src/highlighter/provider.tsx
import { createNativeEngine, isNativeEngineAvailable } from "react-native-shiki-engine";
import { createHighlighterCore } from "@shikijs/core";

let instance: HighlighterCore | null;
let initPromise: Promise<void> | null;

export function DiffHighlighterProvider({
  languages,
  themes,
  engine = createNativeEngine(),
  children,
}: Props) {
  // one instance per app; mirror the shiki-engine expo example's ensure-once pattern
  const init = () => {
    initPromise ??= (async () => {
      if (!isNativeEngineAvailable())
        throw new Error("JSI engine unavailable — New Architecture required");
      instance = await createHighlighterCore({ langs: languages, themes, engine });
    })();
    return initPromise;
  };
  // context provides: init(), tokenizeLine(code, lang, scheme, options)
}
```

**Rules for consumers:**

- Provider goes at the **app root**; `init()` is idempotent; never create highlighters
  inside render/effects.
- Pass only the languages you ship (see resolver below). Keep the highlighter alive for
  the process lifetime.
- Warn (console.error / throw in dev) when `isNativeEngineAvailable()` is false — i.e.
  Android without new arch, Expo web with the WASM fallback absent.

### 10.2 Tokenizing a line

Use `codeToTokens` (dual-theme) or `codeToTokensBase`:

```ts
function tokenizeLine(code: string, lang: string, scheme: "light" | "dark") {
  const res = instance!.codeToTokensBase(code, { lang, theme: themeName(scheme) });
  // res: ThemedToken[][]; each line is ThemedToken[] { content, color, offset, fontStyle }
  return res;
}
```

### 10.3 Language resolution

A file's language comes from its extension (with optional explicit override). Because
bundle size matters on RN:

- Ship a curated **allowlist** mapping the common extensions to
  `@shikijs/langs/*` modules that the **host imports statically** and passes in
  (the library never imports grammars itself — it stays decoupled; consumers pass
  them to the provider).
- Resolve: `extensionToLang(path)` → alias table (`ts`→`typescript`, `js`→`javascript`,
  `py`→`python`, `sh`→`shell`, …) + unknown → `'text'` (the "plain" language).
- `'text'`/unsupported → skip tokenization entirely (render plain mono text).

### 10.4 Decorations × tokens intersection

For a changed line with word decorations `{start,length}[]` and tokens
`ThemedToken[]`:

1. Build char-offset walk over tokens (use `token.offset`; fall back to accumulation).
2. For each token, intersect with decoration ranges → split the token's text into
   segments: `{ text, color, fontStyle, diffMark: 'added'|'removed'|null }`.
3. Supply a **gutter/background role** per row from line type (§11), and per-segment
   `textBackgroundColor`/`color` emphasis for word marks (deletion emphasis stronger
   than addition, matching the reference's styling notes).

---

## 11. RN rendering components

### 11.1 `<DiffView>`

```tsx
export interface DiffViewProps {
  diff: DiffFile | string; // string => parsePatch internally
  diffStyle?: "unified" | "split"; // default 'unified'
  expandUnchanged?: boolean; // default true (show all)
  theme?: Partial<DiffTheme>;
  scheme?: "light" | "dark" | "system";
  languageOverride?: string;
  maxLineDiffLength?: number; // default 1000
  wrapLines?: boolean; // default true (wrap) or false (h-scroll)
  showLineNumbers?: boolean;
  onChangePress?: (row: DiffRow) => void;
  onSelectionChange?: (selection: LineSelection | null) => void;
  virtualize?: boolean; // auto: rows > threshold
  rowHeight?: number; // for getItemLayout
  renderHunkHeader?: (hunk) => ReactNode;
  renderFileHeader?: (file) => ReactNode;
}
```

Behavior:

- Derives `rows = computeDiffRows(file, opts)` via a memoized selector keyed on
  `file.cacheKey` + style/mode options; `file` parse is cached internally.
- Small diffs: plain `ScrollView`/`View` map.
- Large diffs (`virtualize` auto when rows > ~500): `FlatList` with `getItemLayout`
  using the fixed `rowHeight` and `initialNumToRender`. Rows must be **fixed-height
  rows** (token lines can use a single line-height in `Text` with horizontal
  overflow instead of wrapping, or wrap with a measured height — fixed height is
  required for stable virtualization).

> **Built differently (§14, v0.5).** The shipped library renders every diff
> through Legend List (`@legendapp/list`), which measures rows, so there is no
> `getItemLayout`, no per-row height model and no ScrollView mode. The list
> supplies the viewport for windowed tokenization. Read the section below as the
> guide's reasoning about the constraint; see `docs/decisions.md` §"Phase 5" for
> what shipped.

### 11.2 `<DiffRow>`

Unified row layout (row = fixed height):

```
[numbercol] [sign] [code text ............] [secondary number?]
   [old/new]  + / - / ␣
```

Split row layout (uses `flexDirection: 'row'`):

```
[deletion col: number | sign | text]  [divider]  [addition col: number | sign | text]
```

Key implementation notes:

- **Gutter numbers:** two numeric columns when both sides exist (old in deletion
  column, new in addition). Use a mono font with `fontVariant: ['tabular-nums']`.
- **Signs:** `+`/`−` colored by side; or a "bars" indicator in the gutter.
- **Line background:** solid `backgroundColor` per line type
  (`change-deletion`, `change-addition`, `context` transparent/alt stripe).
- **Code text:** `<Text>` fragments per segment (§10.4), single `fontFamily` mono,
  inherit `color` for untouched tokens, added/removed word marks via
  `textBackgroundColor` + foreground tint.
- **No-EOF rows:** render the `\ No newline at end of file` marker row (port the
  reference's `createNoNewlineElement` intent).
- **Accessibility:** `accessibilityLabel` per row = `"line {n}: {type} {text}"`;
  press feedback via `Pressable` for selection.

### 11.3 Separators & file header

- `DiffSeparator`: `@@ -a,b +c,d @@` with per-hunk context text, hunk colors, an
  expand affordance when `collapsed` is present — tapping it expands N lines in that
  direction (highlighter + row recompute).
- `DiffFileHeader` (optional, composed by consumers or built-in): filename, status
  chip (A/D/M/~), `+adds −dels` counts, diff-style toggle, expand/collapse toggle.

### 11.4 Theme plumbing

Pass a `DiffTheme` object (see §12) plus scheme into the tree; `DiffView` merges it
with defaults (`{ ...defaultTheme, ...theme }`) at the top and provides it via a plain
React context so rows don't re-render on prop-drill churn.

---

## 12. Theming

Two independent concerns — **never conflate**:

1. **Code/syntax colors** come from the **Shiki theme** (what `ThemedToken.color` gives
   you). Ship sensible defaults (`github-dark`/`github-light` from `@shikijs/themes`,
   or a bundled custom pair) but never override token colors with your own palette.
2. **Diff chrome colors** come from **your `DiffTheme` tokens**: line backgrounds,
   word marks, hunk faces, gutter, selection.

```ts
export interface DiffTheme {
  colors: {
    deletionBg: string;
    deletionFg: string;
    additionBg: string;
    additionFg: string;
    contextBg: string;
    hunkBg: string;
    hunkFg: string;
    gutterBg: string;
    gutterFg: string;
    gutterLinesFg: string;
    selectionBg: string;
    selectionFg: string;
    addedWordBg: string;
    removedWordBg: string;
    divider: string; // split gutter divider
    binaryFg: string;
  };
  typography: {
    codeFontSize: number;
    codeLineHeight: number;
    fontFamily: string; // mono
    gutterFontSize: number;
    tabSize: number;
  };
}

export const lightDiffTheme: DiffTheme;
export const darkDiffTheme: DiffTheme;
```

Keep background adequacy in mind: light- and dark-theme diff backgrounds have different
opacities in the reference (12% vs 20%) — codify the same tonal guidance in the tokens.

Scheme resolution: `'system'` → `useColorScheme()`; `'light'`/`'dark'` → direct.

---

## 13. Selection & annotations (foundation for comments)

Phase-gated; build the **selection** layer before any annotation API so comments can
anchor to real coordinates later.

- **Model:** `LineSelection = { side: 'deletions'|'additions', start: number, end: number }`
  (1-based line numbers), matching how consumers map back to file lines.
- **Gesture:** tap line-number column → select that line; long-press + drag → extend
  range (use `PanResponder` or `Pressable` + `onLongPress`/`onMoveShouldSetResponder`).
  Keep it RN-native; do not emulate web drag semantics.
- **Rendering:** selected rows get `selectionBg` on gutter **and** content (content
  text keeps `selectionFg`).
- **API:** `onSelectionChange`, `controlledSelection` + imperative `clearSelection()`.
- **Annotations (next phase):** `annotations: DiffLineAnnotation[]` where
  `{ side, lineNumber, render: (ctx) => ReactNode }`; render as an attached view below
  the row (the library reserves annotation space by expanding that single row height —
  a documented cost if you use fixed-height virtualization).

---

## 14. Virtualization & performance

The RN reality: the JSI engine tokenizes **synchronously** on the JS thread, so
tokenization time is render-blocking. Budget it:

- `tokenizeMaxLineLength` (default ~1000 chars) + `tokenizeMaxLength` for the whole
  file; beyond that render **plain** (fast) rows.
- `maxLineDiffLength` (default 1000) — skip word-decoration for very long changed lines.
- `lineDiffType: 'none'` switches off word diffs wholesale for huge diffs.
- Row/parse caches keyed by `cacheKey` (`${file}\0${patch}` or sampled content hash).
- Virtualize above ~500 rows with fixed `rowHeight`; windowed re-parse (`startRow`/
  `rowCount`) becomes possible because the model keeps per-hunk line indices.
- Memoize per-row token outputs; batch tokenize the whole additions/deletions column
  as one call per **file side** (never per row — Shiki tokenizes whole code blobs, not
  lines, so slicing per row is wasteful).
- Use `InteractionManager`/`requestAnimationFrame` budgeted re-tokenization when
  `expandHunk` reveals previously hidden context.

---

## 15. Testing strategy

| Layer         | Tool                                                 | Coverage                                                                                                                                                                        |
| ------------- | ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Parser        | vitest, node                                         | Golden fixtures: git diff, unified diff, multi-file, renames, new/deleted, `\ No newline`, **malformed/AI-generated ranges** (count repair), format-patch metadata, empty files |
| Full-file     | vitest                                               | `before/after` round-trips equal `parsePatch(createTwoFilesPatch(...))` model                                                                                                   |
| Word diff     | vitest                                               | char vs word vs word-alt on known pairs; long-line bail; no-EOF; snapshot segment output                                                                                        |
| Rows          | vitest                                               | unified/split row arrays, separator placement, collapse/expand, window slicing — snapshot per fixture                                                                           |
| Components    | jest-expo + @testing-library/react-native            | renders rows, line numbers, signs, backgrounds; interaction: tap number selects, long-press extends, expand button reveals rows; a11y labels                                    |
| Highlighter   | mock engine                                          | language resolution fallback to text; decorations×tokens intersection unit cases                                                                                                |
| Golden visual | storybook-style example + screenshot diff (optional) | parity with a known-good renderer                                                                                                                                               |

Parser fixtures are the highest-value investment (the reference library's own test suite
is the best place to mine realistic cases). Keep snapshots minimal; prefer assertion on
model fields over giant JSON snapshots to avoid noise.

---

## 16. Example apps

Ship **two** examples (they double as your compatibility smoke tests):

1. `example/` — bare RN app (`react-native init`, react-native-shiki-engine pods),
   New Architecture enabled. Shows: parse `git diff` text, before/after diff, unified +
   split toggle, expand/collapse, light/dark toggle, selection, perf harness with a
   generated 10k-line diff.
2. `example-expo/` — Expo SDK (mirror the shiki-engine expo example's provider
   structure, including the `.web.tsx` WASM fallback if you target web).

Document in README: New Architecture requirement, `expo prebuild` + `pod install`
steps, highlighter-provider wrap, and how to supply languages/themes.

---

## 17. Distribution & release

- **Publish targets:** npm package with `lib/commonjs`, `lib/module`, types.
- **Versioning:** independent semver; conventional commits + `release-it` or changesets
  (outside scope here, but standardize before v1).
- **CI:** typecheck → unit → component tests → build → (optionally) example e2e on
  GitHub-hosted iOS sim / Android emulator.
- **README:** API docs, example GIFs, migration/usage, Limitations section
  (no editing; commentary-gated selection; single highlighter contract; large-file degradation).
- **License:** MIT (all deps compatible).

---

## 18. Reference map (files to read before/while building)

These are the two upstream codebases the design is derived from:

**Pierre Diffs** (web diff library; `@pierre/diffs` on npm; repo `packages/diffs`):

- `src/types.ts` — the canonical `FileDiffMetadata`/`Hunk`/`ChangeContent`/`ContextContent` model.
- `src/utils/parsePatchFiles.ts` — the hand-rolled patch parser (hunk headers, repair,
  rename detection, partial/full, similarity realign).
- `src/utils/parseDiffFromFile.ts` — `createTwoFilesPatch` → model.
- `src/utils/renderDiffWithHighlighter.ts` — word/char decorations + per-side
  whole-content highlighting + line slicing.
- `src/utils/parseDiffDecorations.ts` — `pushOrJoinSpan` / `createDiffSpanDecoration`
  (word-alt join semantics).
- `src/utils/iterateOverDiff.ts` — row iteration for unified/split, separators,
  collapsed bookkeeping.
- `src/renderers/DiffHunksRenderer.ts` — `processDiffResult` layout (split pairing,
  buffer rows, separators, expansion).
- `src/utils/cleanLastNewline.ts`, `getHunkSideBoundaries.ts`, `virtualDiffLayout.ts`
  — supporting math.
- `src/utils/detachString.ts` — memory optimization to _drop_ in RN.
- `src/components/FileDiff.ts`, `src/components/File.ts` — web component plumbing
  (selection, annotations) to study for API surface, not ported.

**react-native-shiki-engine** (`github.com/skiniks/react-native-shiki-engine`):

- `README.md` — architecture, install (Expo + bare RN), provider pattern, memory
  pressure, platform matrix.
- `examples/expo-app/src/contexts/highlighter/index.tsx` — single-instance provider.
- `examples/shared/components/TokenDisplay.tsx` — `ThemedToken[][]` → `<Text>` mapping
  (color + fontStyle bitmask).

**Shiki** (`shiki.style`, `github.com/shikijs/shiki`):

- `createHighlighterCore` + `codeToTokensBase` / `codeToTokens` reference.
- `@shikijs/langs/<lang>` and `@shikijs/themes/<theme>` module formats.

**jsdiff** (`github.com/kpdecker/jsdiff`):

- `createTwoFilesPatch`, `diffChars`, `diffWordsWithSpace`, `parsePatch` (fast-path only).

**Survey (for the README's "why new" section):**

- `monolist/react-native-diff-view` (abandoned), `otakustay/react-diff-view` +
  `praneshr/react-diff-viewer` (web), `vercel-labs/react-native-diffs` (2026; fenced-text only).

---

## 19. Build checklist / roadmap

**v0.1 — read-only unified**

- [ ] Model types + parser + from-content (pure) with fixture tests
- [ ] Row model (unified) + separator + collapse/expand bookkeeping
- [ ] Highlighter provider + language resolver + text fallback
- [ ] `DiffView`/`DiffRow` unified rendering + theme tokens (light/dark)
- [ ] Full-file + patch inputs, LRU cache, docs

**v0.2 — split + word diffs**

- [ ] Split row pairing + buffer rows + divider
- [ ] Word/char decorations × tokens intersection
- [ ] Long-line/massive-file guards

**v0.3 — interactivity**

- [ ] Line selection (tap/long-press drag), `onSelectionChange`
- [ ] Hunk expansion interactions, diff-style + expand-mode controls
- [ ] Annotation render API

**v0.4 — performance & polish**

- [ ] FlatList virtualization w/ fixed row height; windowing
- [ ] Batched per-side tokenization; budgeted re-tokenize on expand
- [ ] Examples (bare RN + Expo), README, GIFs

**v1.0 — release**

- [ ] Public API freeze, semver, CI, npm publish
- [ ] Comment-anchoring examples for adopters

---

_Build the parser correctly and everything downstream is mechanical; it is the only
part where hand-rolling beats every existing library._
