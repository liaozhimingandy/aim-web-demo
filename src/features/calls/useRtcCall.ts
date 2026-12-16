import { useCallback, useEffect, useMemo, useState } from 'react';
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

export type MediaState = 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'failed';

export interface RemoteStream {
  identity: string;
  kind: 'audio' | 'video';
  stream: MediaStream;
}

const INCOMING_POLL_MS = 1500;

/**
 * 通话状态分三层，UI 必须分开显示：
 * 1) AIM 业务通话状态（ServerCall.state，服务端权威）
 * 2) LiveKit 房间连接状态（mediaState）
 * 3) 本地轨道开关（micEnabled/cameraEnabled）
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

const ACTIVE_CALL_STATES: number[] = [CallState.Initiating, CallState.Ringing, CallState.Connected];

  const active = Boolean(call && ACTIVE_CALL_STATES.includes(Number(call.state)));

  const refreshCall = useCallback(async (callID: string) => {
    try {
      const { call: latest } = await rtcApi.getCallState(callID);
      setCall(latest);
      return latest;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return null;
    }
  }, []);

  useEffect(() => {
    if (!active) {
      const timer = setInterval(async () => {
        try {
          const { calls } = await rtcApi.incoming();
          setIncoming(calls);
        } catch {
          /* 轮询失败不打扰用户 */
        }
      }, INCOMING_POLL_MS);
      return () => clearInterval(timer);
    }
    return undefined;
  }, [active]);

  // 业务状态以服务端为准：接通/结束都可能由对方驱动，定期对齐。
  useEffect(() => {
    if (!active || !call) return undefined;
    // 接通前 1 秒对齐一次状态（呼叫方尽快看到对方已接听并开始计时），接通后 2.5 秒一次即可
    const interval = Number(call.state) === CallState.Connected ? 2500 : 1000;
    const timer = setInterval(() => {
      void refreshCall(call.callID);
    }, interval);
    return () => clearInterval(timer);
  }, [active, call, refreshCall]);

  // 对方挂断/拒绝时，本地只会从服务端看到终态；必须同步断掉媒体，避免"通话已结束但仍在收流"。
  useEffect(() => {
    if (!call || ACTIVE_CALL_STATES.includes(Number(call.state))) return undefined;
    let disposed = false;
    const timer = setTimeout(() => setCall(null), 2200);
    void (async () => {
      await room?.disconnect();
      if (disposed) return;
      setRoom(null);
      setRemoteStreams([]);
      setLocalVideoStream(null);
      setMicEnabled(false);
      setCameraEnabled(false);
      setMediaState('idle');
    })();
    return () => {
      disposed = true;
      clearTimeout(timer);
    };
  }, [call, room]);

  const connectRoom = useCallback(async (join: JoinToken) => {
    const r = new Room({ adaptiveStream: true, dynacast: true });
    r.on(RoomEvent.ConnectionStateChanged, (state) => {
      switch (state) {
        case ConnectionState.Connected:
          setMediaState('connected');
          break;
        case ConnectionState.Reconnecting:
          setMediaState('reconnecting');
          break;
        case ConnectionState.Disconnected:
          setMediaState('idle');
          break;
        default:
          setMediaState('connecting');
      }
    });
    r.on(RoomEvent.TrackSubscribed, (track: RemoteTrack, _pub, participant: RemoteParticipant) => {
      if (track.kind !== Track.Kind.Audio && track.kind !== Track.Kind.Video) return;
      const stream = new MediaStream([track.mediaStreamTrack]);
      setRemoteStreams((prev) => [
        ...prev.filter((item) => !(item.identity === participant.identity && item.kind === track.kind)),
        { identity: participant.identity, kind: track.kind as 'audio' | 'video', stream },
      ]);
    });
    r.on(RoomEvent.TrackUnsubscribed, (track: RemoteTrack, _pub, participant: RemoteParticipant) => {
      setRemoteStreams((prev) => prev.filter((item) => !(item.identity === participant.identity && item.kind === track.kind)));
    });
    r.on(RoomEvent.LocalTrackPublished, (publication: LocalTrackPublication) => {
      if (publication.kind === Track.Kind.Video && publication.track) {
        setLocalVideoStream(new MediaStream([publication.track.mediaStreamTrack]));
      }
    });
    r.on(RoomEvent.LocalTrackUnpublished, (publication: LocalTrackPublication) => {
      if (publication.kind === Track.Kind.Video) setLocalVideoStream(null);
    });
    r.on(RoomEvent.Disconnected, () => setMediaState('idle'));
    setMediaState('connecting');
    await r.connect(join.url, join.token);
    setRoom(r);
    return r;
  }, []);

  const publishDefaults = useCallback(async (r: Room, withCamera: boolean) => {
    try {
      await r.localParticipant.setMicrophoneEnabled(true);
      setMicEnabled(true);
    } catch (e) {
      setError(`麦克风不可用：${e instanceof Error ? e.message : String(e)}`);
    }
    if (withCamera) {
      try {
        await r.localParticipant.setCameraEnabled(true);
        setCameraEnabled(true);
      } catch (e) {
        setError(`摄像头不可用：${e instanceof Error ? e.message : String(e)}`);
      }
    }
  }, []);

  const startCall = useCallback(async (calleeID: string, callType: number) => {
    setError('');
    try {
      const { call: created } = await rtcApi.startCall(calleeID, callType);
      setCall(created);
      const join = await rtcApi.getToken(created.callID);
      const r = await connectRoom(join);
      await publishDefaults(r, callType === 2);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [connectRoom, publishDefaults]);

  const acceptCall = useCallback(async (target: ServerCall) => {
    setError('');
    try {
      const { call: accepted, join } = await rtcApi.acceptCall(target.callID);
      setCall(accepted);
      setIncoming([]);
      const r = await connectRoom(join);
      await publishDefaults(r, accepted.callType === 2);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [connectRoom, publishDefaults]);

  const rejectCall = useCallback(async (target: ServerCall) => {
    try {
      await rtcApi.rejectCall(target.callID, 'rejected');
      setIncoming((prev) => prev.filter((item) => item.callID !== target.callID));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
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
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      await room?.disconnect();
      setRoom(null);
      setRemoteStreams([]);
      setLocalVideoStream(null);
      setMicEnabled(false);
      setCameraEnabled(false);
      setMediaState('idle');
      setCall(null);
    }
  }, [call, room]);

  const toggleMic = useCallback(async () => {
    if (!room) return;
    const next = !micEnabled;
    try {
      await room.localParticipant.setMicrophoneEnabled(next);
      setMicEnabled(next);
    } catch (e) {
      setError(`麦克风切换失败：${e instanceof Error ? e.message : String(e)}`);
    }
  }, [room, micEnabled]);

  const toggleCamera = useCallback(async () => {
    if (!room) return;
    const next = !cameraEnabled;
    try {
      await room.localParticipant.setCameraEnabled(next);
      setCameraEnabled(next);
      if (!next) setLocalVideoStream(null);
    } catch (e) {
      setError(`摄像头切换失败：${e instanceof Error ? e.message : String(e)}`);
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
    setCameraEnabled(true);
    return track;
  }, [room]);

  useEffect(() => () => {
    void room?.disconnect();
  }, [room]);

  const clearError = useCallback(() => setError(''), []);

  return useMemo(() => ({
    call, incoming, mediaState, error, micEnabled, cameraEnabled, remoteStreams, localVideoStream,
    startCall, acceptCall, rejectCall, hangup, toggleMic, toggleCamera, publishSyntheticVideo, clearError,
  }), [call, incoming, mediaState, error, micEnabled, cameraEnabled, remoteStreams, localVideoStream,
    startCall, acceptCall, rejectCall, hangup, toggleMic, toggleCamera, publishSyntheticVideo, clearError]);
}

