# react-native-diff

A standalone, framework-agnostic React Native diff viewer library: syntax-
highlighted unified/split diffs with word-level change highlighting, collapsed
context, line selection, and annotations — powered by Shiki + the JSI Oniguruma
engine. See [`GUIDE.md`](./GUIDE.md) for the full engineering guide.

> **Status: Phase 1 (pure core).** This release contains the diff _model_,
> the hand-rolled _patch parser_, and the _full-file diffing_ entry point.
> Rendering (RN components, highlighting, themes, selection) lands in later
> phases. Everything in this layer is pure TypeScript with no react-native
> imports, so it runs and tests anywhere.

## Install

```sh
pnpm add react-native-diff diff
```

(Shiki-core and engine depend on `@shikijs/core` + `react-native-shiki-engine`,
which become peer dependencies once the highlighter phase lands.)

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

### Model & cache

```ts
import { LruCache, composeCacheKey, processFile } from "react-native-diff";
```

- `DiffFile` / `Hunk` / `ParsedPatch` are plain-JSON models (see `src/model.ts`).
- `processFile(patchString)` parses a single file-diff string.
- `LruCache` is a small LRU (default 32 entries) for parse/render caches;
  `composeCacheKey` builds collision-free keys. Cache invalidation is call-site
  responsibility — never mutate a cached model without supplying a fresh key.

## Development

Prerequisites: Node (managed by Vite+), pnpm.

```sh
vp install    # install dependencies
vp test       # unit tests (vitest)
vp check      # format + lint + type-check (oxfmt / oxlint / tsgolint)
vp pack       # build the library (tsdown → dist/)
```

Tests are fixture-driven. `tests/helpers/invariant.ts` carries the hunk-geometry
invariant checker: every fixture (including large synthetic patches) must
produce zero cross-field inconsistencies, and `tests/helpers/digest.ts` offers
compact snapshot digests.

## Limitations (phase 1)

- No rendering yet (components, themes, selection, annotations land in v0.2+).
- `parsePatchFiles` returns patch-local line arrays for patch input
  (`isPartial === true`); use `parseDiffFromFile` to get full-file context.
- React Native New Architecture is required once the highlighter (JSI
  Oniguruma) phase lands.

## License

MIT
