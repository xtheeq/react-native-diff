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