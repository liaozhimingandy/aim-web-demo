import { create } from 'zustand';
import type { ConnectionState } from '../types/aim';
interface RuntimeState { connection: ConnectionState; lastHeartbeatAt: number; lastError: string; setConnection: (s: ConnectionState) => void; setDiagnostics: (v: { lastHeartbeatAt?: number; lastError?: string }) => void; }
export const useRuntimeStore = create<RuntimeState>((set) => ({
  connection: 'idle', lastHeartbeatAt: 0, lastError: '',
  setConnection: (connection) => set({ connection }),
  setDiagnostics: (v) => set(v),
}));
