import { create } from 'zustand';
export type ThemeMode = 'light' | 'dark' | 'system';

function readBool(key: string, fallback: boolean): boolean {
  const raw = localStorage.getItem(key);
  if (raw === null) return fallback;
  return raw !== '0';
}

function writeBool(key: string, value: boolean): void {
  localStorage.setItem(key, value ? '1' : '0');
}

export const useUiStore = create<{
  themeMode: ThemeMode;
  notifyEnabled: boolean;
  soundEnabled: boolean;
  ringSoundEnabled: boolean;
  notifyPreview: boolean;
  enterToSend: boolean;
  showMessageTime: boolean;
  showAvatars: boolean;
  setThemeMode: (m: ThemeMode) => void;
  setNotifyEnabled: (v: boolean) => void;
  setSoundEnabled: (v: boolean) => void;
  setRingSoundEnabled: (v: boolean) => void;
  setNotifyPreview: (v: boolean) => void;
  setEnterToSend: (v: boolean) => void;
  setShowMessageTime: (v: boolean) => void;
  setShowAvatars: (v: boolean) => void;
}>((set) => ({
  themeMode: (localStorage.getItem('aim.theme') as ThemeMode) || 'system',
  notifyEnabled: readBool('aim.notify', true),
  soundEnabled: readBool('aim.sound', true),
  ringSoundEnabled: readBool('aim.sound.ring', true),
  notifyPreview: readBool('aim.notify.preview', true),
  enterToSend: readBool('aim.enterToSend', true),
  showMessageTime: readBool('aim.showMessageTime', true),
  showAvatars: readBool('aim.showAvatars', true),
  setThemeMode: (mode) => { localStorage.setItem('aim.theme', mode); set({ themeMode: mode }); },
  setNotifyEnabled: (value) => { writeBool('aim.notify', value); set({ notifyEnabled: value }); },
  setSoundEnabled: (value) => { writeBool('aim.sound', value); set({ soundEnabled: value }); },
  setRingSoundEnabled: (value) => { writeBool('aim.sound.ring', value); set({ ringSoundEnabled: value }); },
  setNotifyPreview: (value) => { writeBool('aim.notify.preview', value); set({ notifyPreview: value }); },
  setEnterToSend: (value) => { writeBool('aim.enterToSend', value); set({ enterToSend: value }); },
  setShowMessageTime: (value) => { writeBool('aim.showMessageTime', value); set({ showMessageTime: value }); },
  setShowAvatars: (value) => { writeBool('aim.showAvatars', value); set({ showAvatars: value }); },
}));