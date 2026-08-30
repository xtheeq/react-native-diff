import { StatusBar } from 'expo-status-bar';

import { DiffThemeProvider } from '../src/theme';
import { HighlighterProvider } from './src/highlighter';
import { Demo } from './src/Demo';

export default function App() {
  return (
    <DiffThemeProvider scheme="system">
      <HighlighterProvider>
        <Demo />
        <StatusBar style="auto" />
      </HighlighterProvider>
    </DiffThemeProvider>
  );
}