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

## Android: pinned `fbjni` (why the dev build crashed)

A dev build of this app crashed instantly on launch, before any JS ran. The
cause is a native dependency conflict, not the JavaScript:

- `react-native-shiki-engine` declares `com.facebook.fbjni:fbjni:+` (a floating
  version). It resolved to **fbjni 0.8.1** (published 2026-09-25), newer than the
  **0.7.0** React Native 0.86.3 pins.
- fbjni 0.8.1's prebuilt `libfbjni.so` imports the C++ symbol
  `__cxa_init_primary_exception`, which exists only in the libc++abi shipped with
  NDK 28+. React Native 0.86.3 pins NDK 27.1, so the APK packages NDK 27's
  `libc++_shared.so`, which does not export it.
- At startup `MainApplication.onCreate` loads `libfbjni.so`, `dlopen` fails to
  resolve the symbol, and the process dies (`SoLoaderDSONotFoundError`).

`plugins/with-fbjni-pin.js` forces `com.facebook.fbjni:fbjni:0.7.0` into the
generated `android/build.gradle`, keeping `libfbjni.so` and `libc++_shared.so` on
the same libc++. It is applied automatically by `expo prebuild` (run by
`expo run:android`), and is idempotent. Remove it once `react-native-shiki-engine`
stops using `fbjni:+`.

If you have an existing (already-prebuilded) `android/` directory, re-run
`npx expo prebuild -p android --clean` so the override lands, or add the
`resolutionStrategy.force` line to `android/build.gradle` by hand.
