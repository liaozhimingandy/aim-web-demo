import { create } from 'zustand';
import type { ConnectionState } from '../types/aim';
interface RuntimeState {
  connection: ConnectionState;
  lastHeartbeatAt: number;
  lastError: string;
  totalUnread: number;
  setConnection: (s: ConnectionState) => void;
  setDiagnostics: (v: { lastHeartbeatAt?: number; lastError?: string }) => void;
  setTotalUnread: (n: number) => void;
}
export const useRuntimeStore = create<RuntimeState>((set) => ({
  connection: 'idle',
  lastHeartbeatAt: 0,
  lastError: '',
  totalUnread: 0,
  setConnection: (connection) => set({ connection }),
  setDiagnostics: (v) => set(v),
  setTotalUnread: (totalUnread) => set({ totalUnread: Math.max(0, totalUnread) }),
}));
