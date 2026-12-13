import { create } from 'zustand';
import type { AIMUser } from '../types/aim';
import { aimClient } from '../services/aim-client/AIMClient';
interface AuthState { user: AIMUser | null; ready: boolean; setUser: (u: AIMUser | null) => void; setReady: (v: boolean) => void; restore: () => void; }
export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  ready: false,
  setUser: (user) => set({ user }),
  setReady: (ready) => set({ ready }),
  restore: () => { aimClient.initialize().then(() => set({ user: aimClient.getCurrentUser() })); },
}));
