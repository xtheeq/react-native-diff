# react-native-diff — Expo example

A minimal Expo app exercising `react-native-diff`'s RN surface: patch-string
and full-file inputs, unified/split toggle, expand/collapse, and scheme-aware
syntax themes. Created with `create-expo-app` (blank-typescript, **Expo SDK
57**: expo ~57.0.18, react 19.2.3, react-native 0.86.3).

## Run

```sh
pnpm install        # workspace-aware (from repo root: vp install)
pnpm web            # web (WASM Oniguruma fallback)
pnpm android        # device/emulator (JSI engine — New Architecture)
pnpm ios            # macOS + Xcode
```

`npm run export`/`expo export --platform android|web` performs a production
Metro bundle (used as the CI smoke test for the library's source imports).

## Layout

| File | Purpose |
| ---- | ------- |
| `App.tsx` / `App.web.tsx` | Native and web entries (platform split). |
| `src/highlighter/index.tsx` | `DiffHighlighterProvider` wired to the native JSI Oniguruma engine. |
| `src/highlighter/index.web.tsx` | Web provider: one highlighter via `@shikijs/engine-oniguruma` WASM. |
| `src/Demo.tsx` | Toggles + `DiffView` rendering (`../src` library source import). |
| `src/diffs.ts` | Sample patch string and before/after file contents. |

## Note on library imports

The example imports `react-native-diff` directly from its TypeScript source
(`../src/...`) — the standard pre-release monorepo pattern. Once the
builder-bob build (with the `react-native-diff/react-native` subpath) lands at
release prep, these imports switch to the real package.
## The diff pane

`DiffView` renders through `@legendapp/list` (a declared dependency of this app,
and an optional peer of the library). The demo pane therefore has a bounded
height (460px) so the list virtualizes instead of growing with the diff; the
`large` source is an 800-line diff for scrolling/perf smoke tests, and the
`recycle rows` toggle flips `recycleItems`.
