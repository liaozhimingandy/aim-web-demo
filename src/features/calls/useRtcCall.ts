import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ConnectionState,
  Room,
  RoomEvent,
  Track,
  type LocalTrackPublication,
  type RemoteParticipant,
  type RemoteTrack,
} from 'livekit-client';
import { CallState, deviceID, rtcApi, type JoinToken, type ServerCall } from '../../services/rtc/client';
import { rtcEvents, type MediaState, type RemoteStream } from '../../services/rtc/events';

export type { MediaState, RemoteStream } from '../../services/rtc/events';

const INCOMING_POLL_MS = 1500;
const ACTIVE_CALL_STATES: number[] = [CallState.Initiating, CallState.Ringing, CallState.Connected];

/**
 * 通话状态分三层，UI 必须分开显示：
 * 1) AIM 业务通话状态（ServerCall.state，服务端权威）
 * 2) LiveKit 房间连接状态（mediaState）
 * 3) 本地轨道开关（micEnabled/cameraEnabled）
 *
 * 所有状态变更先发布到 rtcEvents，再通过回调统一更新 React state 与 UI；
 * 业务信令仍使用 /rtc/* 兜底轮询（服务端未提供推送通道）。
 */
export function useRtcCall() {
  const [call, setCall] = useState<ServerCall | null>(null);
  const [incoming, setIncoming] = useState<ServerCall[]>([]);
  const [mediaState, setMediaState] = useState<MediaState>('idle');
  const [error, setError] = useState<string>('');
  const [micEnabled, setMicEnabled] = useState(false);
  const [cameraEnabled, setCameraEnabled] = useState(false);
  const [remoteStreams, setRemoteStreams] = useState<RemoteStream[]>([]);
  const [localVideoStream, setLocalVideoStream] = useState<MediaStream | null>(null);
  const [room, setRoom] = useState<Room | null>(null);
  const callRef = useRef<ServerCall | null>(null);
  const incomingRef = useRef<ServerCall[]>([]);
  const remoteStreamsRef = useRef<RemoteStream[]>([]);

  // 事件回调 → React state：后面所有业务方法只负责 emit 事件，不直接散落 setState
  useEffect(() => {
    const offs = [
      rtcEvents.on('call', (next) => {
        const prev = callRef.current;
        const prevActive = Boolean(prev && ACTIVE_CALL_STATES.includes(Number(prev.state)));
        callRef.current = next;
        setCall(next);
        if (next && Number(next.state) === CallState.Connected && Number(prev?.state) !== CallState.Connected) {
          rtcEvents.emit('callConnected', next);
        }
        if (next && prevActive && !ACTIVE_CALL_STATES.includes(Number(next.state))) {
          rtcEvents.emit('callEnded', next);
        }
      }),
      rtcEvents.on('incoming', (calls) => {
        const known = new Set(incomingRef.current.map((item) => item.callID));
        incomingRef.current = calls;
        setIncoming(calls);
        calls.filter((item) => !known.has(item.callID)).forEach((item) => rtcEvents.emit('incomingCall', item));
      }),
      rtcEvents.on('mediaState', setMediaState),
      rtcEvents.on('error', setError),
      rtcEvents.on('mic', setMicEnabled),
      rtcEvents.on('camera', setCameraEnabled),
      rtcEvents.on('remoteStreams', (streams) => { remoteStreamsRef.current = streams; setRemoteStreams(streams); }),
      rtcEvents.on('localVideoStream', setLocalVideoStream),
      rtcEvents.on('room', setRoom),
    ];
    return () => offs.forEach((off) => off());
  }, []);

  const active = Boolean(call && ACTIVE_CALL_STATES.includes(Number(call.state)));

  const refreshCall = useCallback(async (callID: string) => {
    try {
      const { call: latest } = await rtcApi.getCallState(callID);
      rtcEvents.emit('call', latest);
      return latest;
    } catch (e) {
      rtcEvents.emit('error', e instanceof Error ? e.message : String(e));
      return null;
    }
  }, []);

  useEffect(() => {
    if (active) return undefined;
    let stopped = false;
    const pollIncoming = async () => {
      try {
        const { calls } = await rtcApi.incoming();
        if (!stopped) rtcEvents.emit('incoming', calls);
      } catch {
        /* 网络抖动不打扰用户，下个周期自动重试 */
      }
    };
    void pollIncoming();
    const timer = window.setInterval(() => { void pollIncoming(); }, INCOMING_POLL_MS);
    const onVisibility = () => { if (!document.hidden) void pollIncoming(); };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [active]);

  // 业务状态以服务端为准：接通/结束都可能由对方驱动，定期对齐并发布事件。
  useEffect(() => {
    if (!active || !call) return undefined;
    // 接通前 1 秒对齐一次状态（呼叫方尽快看到对方已接听并开始计时），接通后 2.5 秒一次即可
    const interval = Number(call.state) === CallState.Connected ? 2500 : 1000;
    const timer = window.setInterval(() => {
      void refreshCall(call.callID);
    }, interval);
    return () => window.clearInterval(timer);
  }, [active, call, refreshCall]);

  // 对方挂断/拒绝时，本地只会从服务端看到终态；必须同步断掉媒体，避免"通话已结束但仍在收流"。
  useEffect(() => {
    if (!call || ACTIVE_CALL_STATES.includes(Number(call.state))) return undefined;
    let disposed = false;
    const timer = window.setTimeout(() => rtcEvents.emit('call', null), 2200);
    void (async () => {
      await room?.disconnect();
      if (disposed) return;
      rtcEvents.emit('room', null);
      rtcEvents.emit('remoteStreams', []);
      rtcEvents.emit('localVideoStream', null);
      rtcEvents.emit('mic', false);
      rtcEvents.emit('camera', false);
      rtcEvents.emit('mediaState', 'idle');
    })();
    return () => {
      disposed = true;
      window.clearTimeout(timer);
    };
  }, [call, room]);

  const connectRoom = useCallback(async (join: JoinToken) => {
    const r = new Room({ adaptiveStream: true, dynacast: true });
    r.on(RoomEvent.ConnectionStateChanged, (state) => {
      switch (state) {
        case ConnectionState.Connected:
          rtcEvents.emit('mediaState', 'connected');
          break;
        case ConnectionState.Reconnecting:
          rtcEvents.emit('mediaState', 'reconnecting');
          break;
        case ConnectionState.Disconnected:
          rtcEvents.emit('mediaState', 'idle');
          break;
        default:
          rtcEvents.emit('mediaState', 'connecting');
      }
    });
    r.on(RoomEvent.TrackSubscribed, (track: RemoteTrack, _pub, participant: RemoteParticipant) => {
      if (track.kind !== Track.Kind.Audio && track.kind !== Track.Kind.Video) return;
      const stream = new MediaStream([track.mediaStreamTrack]);
      const next = [
        ...remoteStreamsRef.current.filter((item) => !(item.identity === participant.identity && item.kind === track.kind)),
        { identity: participant.identity, kind: track.kind as 'audio' | 'video', stream },
      ];
      remoteStreamsRef.current = next;
      rtcEvents.emit('remoteStreams', next);
    });
    r.on(RoomEvent.TrackUnsubscribed, (track: RemoteTrack, _pub, participant: RemoteParticipant) => {
      const next = remoteStreamsRef.current.filter((item) => !(item.identity === participant.identity && item.kind === track.kind));
      remoteStreamsRef.current = next;
      rtcEvents.emit('remoteStreams', next);
    });
    r.on(RoomEvent.LocalTrackPublished, (publication: LocalTrackPublication) => {
      if (publication.kind === Track.Kind.Video && publication.track) {
        rtcEvents.emit('localVideoStream', new MediaStream([publication.track.mediaStreamTrack]));
      }
    });
    r.on(RoomEvent.LocalTrackUnpublished, (publication: LocalTrackPublication) => {
      if (publication.kind === Track.Kind.Video) rtcEvents.emit('localVideoStream', null);
    });
    r.on(RoomEvent.Disconnected, () => rtcEvents.emit('mediaState', 'idle'));
    rtcEvents.emit('mediaState', 'connecting');
    await r.connect(join.url, join.token);
    rtcEvents.emit('room', r);
    return r;
  }, []);

  const publishDefaults = useCallback(async (r: Room, withCamera: boolean) => {
    try {
      await r.localParticipant.setMicrophoneEnabled(true);
      rtcEvents.emit('mic', true);
    } catch (e) {
      rtcEvents.emit('error', `麦克风不可用：${e instanceof Error ? e.message : String(e)}`);
    }
    if (withCamera) {
      try {
        await r.localParticipant.setCameraEnabled(true);
        rtcEvents.emit('camera', true);
      } catch (e) {
        rtcEvents.emit('error', `摄像头不可用：${e instanceof Error ? e.message : String(e)}`);
      }
    }
  }, []);

  const startCall = useCallback(async (calleeID: string, callType: number) => {
    rtcEvents.emit('error', '');
    try {
      const { call: created } = await rtcApi.startCall(calleeID, callType);
      rtcEvents.emit('call', created);
      const join = await rtcApi.getToken(created.callID);
      const r = await connectRoom(join);
      await publishDefaults(r, callType === 2);
    } catch (e) {
      rtcEvents.emit('error', e instanceof Error ? e.message : String(e));
    }
  }, [connectRoom, publishDefaults]);

  const acceptCall = useCallback(async (target: ServerCall) => {
    rtcEvents.emit('error', '');
    try {
      const { call: accepted, join } = await rtcApi.acceptCall(target.callID);
      rtcEvents.emit('call', accepted);
      rtcEvents.emit('incoming', []);
      const r = await connectRoom(join);
      await publishDefaults(r, accepted.callType === 2);
    } catch (e) {
      rtcEvents.emit('error', e instanceof Error ? e.message : String(e));
    }
  }, [connectRoom, publishDefaults]);

  const rejectCall = useCallback(async (target: ServerCall) => {
    try {
      await rtcApi.rejectCall(target.callID, 'rejected');
      rtcEvents.emit('incoming', incomingRef.current.filter((item) => item.callID !== target.callID));
    } catch (e) {
      rtcEvents.emit('error', e instanceof Error ? e.message : String(e));
    }
  }, []);

  const hangup = useCallback(async () => {
    if (!call) return;
    try {
      if (call.state === CallState.Ringing || call.state === CallState.Initiating) {
        await rtcApi.cancelCall(call.callID);
      } else {
        await rtcApi.endCall(call.callID, 'hangup');
      }
    } catch (e) {
      rtcEvents.emit('error', e instanceof Error ? e.message : String(e));
    } finally {
      await room?.disconnect();
      rtcEvents.emit('room', null);
      rtcEvents.emit('remoteStreams', []);
      rtcEvents.emit('localVideoStream', null);
      rtcEvents.emit('mic', false);
      rtcEvents.emit('camera', false);
      rtcEvents.emit('mediaState', 'idle');
      rtcEvents.emit('call', null);
    }
  }, [call, room]);

  const toggleMic = useCallback(async () => {
    if (!room) return;
    const next = !micEnabled;
    try {
      await room.localParticipant.setMicrophoneEnabled(next);
      rtcEvents.emit('mic', next);
    } catch (e) {
      rtcEvents.emit('error', `麦克风切换失败：${e instanceof Error ? e.message : String(e)}`);
    }
  }, [room, micEnabled]);

  const toggleCamera = useCallback(async () => {
    if (!room) return;
    const next = !cameraEnabled;
    try {
      await room.localParticipant.setCameraEnabled(next);
      rtcEvents.emit('camera', next);
      if (!next) rtcEvents.emit('localVideoStream', null);
    } catch (e) {
      rtcEvents.emit('error', `摄像头切换失败：${e instanceof Error ? e.message : String(e)}`);
    }
  }, [room, cameraEnabled]);

  /** 无摄像头环境下的真实视频源：canvas 合成流，仍走 LiveKit 真实发布/订阅链路。 */
  const publishSyntheticVideo = useCallback(async () => {
    if (!room) throw new Error('room not connected');
    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 360;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('canvas 2d unavailable');
    let frame = 0;
    const draw = () => {
      frame += 1;
      ctx.fillStyle = `hsl(${(frame * 3) % 360} 70% 45%)`;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = '#fff';
      ctx.font = '28px sans-serif';
      ctx.fillText(`AIM RTC ${deviceID()}`, 20, 60);
      ctx.fillText(new Date().toISOString().slice(11, 19), 20, 100);
    };
    draw();
    const timer = window.setInterval(draw, 200);
    const stream = canvas.captureStream(5);
    stream.addEventListener('inactive', () => window.clearInterval(timer));
    const { LocalVideoTrack } = await import('livekit-client');
    const track = new LocalVideoTrack(stream.getVideoTracks()[0]);
    await room.localParticipant.publishTrack(track);
    rtcEvents.emit('camera', true);
    return track;
  }, [room]);

  useEffect(() => () => {
    void room?.disconnect();
  }, [room]);

  const clearError = useCallback(() => rtcEvents.emit('error', ''), []);

  return useMemo(() => ({
    call, incoming, mediaState, error, micEnabled, cameraEnabled, remoteStreams, localVideoStream,
    startCall, acceptCall, rejectCall, hangup, toggleMic, toggleCamera, publishSyntheticVideo, clearError,
  }), [call, incoming, mediaState, error, micEnabled, cameraEnabled, remoteStreams, localVideoStream,
    startCall, acceptCall, rejectCall, hangup, toggleMic, toggleCamera, publishSyntheticVideo, clearError]);
}