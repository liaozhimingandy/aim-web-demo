import { create } from 'zustand';
export type ThemeMode = 'light' | 'dark';
interface UiState { themeMode: ThemeMode; setThemeMode: (m: ThemeMode) => void; toggleTheme: () => void; }
export const useUiStore = create<UiState>((set, get) => ({
  themeMode: (localStorage.getItem('aim.theme') as ThemeMode) || 'light',
  setThemeMode: (mode) => { localStorage.setItem('aim.theme', mode); set({ themeMode: mode }); },
  toggleTheme: () => get().setThemeMode(get().themeMode === 'light' ? 'dark' : 'light'),
}));
