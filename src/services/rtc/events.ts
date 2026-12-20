import type { Room } from 'livekit-client';
import type { ServerCall } from './client';

export type MediaState = 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'failed';

export interface RemoteStream {
  identity: string;
  kind: 'audio' | 'video';
  stream: MediaStream;
}

/**
 * RTC 本地事件总线：业务通话状态、来电列表、LiveKit 房间/轨道变化都先转成事件，
 * 再由回调统一更新 React UI；页面/全局浮层也可订阅同一批事件做提醒。
 */
export interface RtcEventMap {
  call: ServerCall | null;
  incoming: ServerCall[];
  /** 新到一通来电（用于未来扩展来电提示音/系统通知） */
  incomingCall: ServerCall;
  mediaState: MediaState;
  error: string;
  mic: boolean;
  camera: boolean;
  remoteStreams: RemoteStream[];
  localVideoStream: MediaStream | null;
  room: Room | null;
  callConnected: ServerCall;
  callEnded: ServerCall;
}

type Handler<K extends keyof RtcEventMap> = (payload: RtcEventMap[K]) => void;

class RtcEventBus {
  private listeners = new Map<keyof RtcEventMap, Set<Handler<never>>>();

  on<K extends keyof RtcEventMap>(event: K, handler: Handler<K>): () => void {
    const set = this.listeners.get(event) ?? new Set<Handler<never>>();
    set.add(handler as Handler<never>);
    this.listeners.set(event, set);
    return () => {
      set.delete(handler as Handler<never>);
      if (set.size === 0) this.listeners.delete(event);
    };
  }

  emit<K extends keyof RtcEventMap>(event: K, payload: RtcEventMap[K]): void {
    const set = this.listeners.get(event);
    if (!set) return;
    set.forEach((handler) => {
      try {
        (handler as Handler<K>)(payload);
      } catch (error) {
        console.error(`[rtcEvents] ${String(event)} listener failed`, error);
      }
    });
  }
}

export const rtcEvents = new RtcEventBus();