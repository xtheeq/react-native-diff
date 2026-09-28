/**
 * React Native entry point for `react-native-diff`.
 *
 * `react-native-diff` (the default export path) stays RN-free for node/Bun
 * consumers; this entry adds the RN rendering surface
 * (`DiffHighlighterProvider`, theme provider, `DiffView`, `DiffRow`,
 * `DiffSeparatorRow`). Hosts import it as `react-native-diff/react-native`.
 */

export * from "./index";

export { DiffHighlighterProvider } from "./highlighter/provider";
export type { DiffHighlighterProviderProps } from "./highlighter/provider";
export { DiffHighlighterContext } from "./highlighter/context";
export type { DiffHighlighterContextType } from "./highlighter/context";
export { useDiffHighlighter, useOptionalHighlighter } from "./highlighter/hooks";
export { createHighlighterManager } from "./highlighter/manager";
export type { HighlighterManager, HighlighterManagerDeps } from "./highlighter/manager";

export * from "./theme";

export { DiffView } from "./render/DiffView";
export type { DiffViewProps } from "./render/DiffView";
export { DiffRow } from "./render/DiffRow";
export type { DiffRowProps } from "./render/DiffRow";
export { DiffSeparatorRow } from "./render/DiffSeparatorRow";
export type { DiffSeparatorRowProps } from "./render/DiffSeparatorRow";
export { useLineSelection } from "./render/useLineSelection";
export type {
  LineSelectionHandlers,
  SelectionMode,
  UseLineSelectionOptions,
} from "./render/useLineSelection";
export { DiffLegendList } from "./render/DiffLegendList";
export type { DiffLegendListProps } from "./render/DiffLegendList";
// The window policy is ours and stable; the Legend List prop mapping is an
// implementation detail of the adapter, so it stays off the public surface.
export { advanceListWindow, prefixRows, windowFromViewport } from "./render/legend-list";
export type { DiffListConfig, ListViewportReport, ListWindow } from "./render/legend-list";
