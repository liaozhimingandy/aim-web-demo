import { createContext, useContext, useEffect, useRef, type ReactNode } from 'react';
import { Alert, Avatar, Box, Button, Chip, Divider, IconButton, Paper, Stack, Tooltip, Typography } from '@mui/material';
import { CallEnd, Mic, MicOff, Videocam, VideocamOff, PhotoCameraFront, PhoneInTalk } from '@mui/icons-material';
import { useRtcCall } from './useRtcCall';
import { CallState, CallType } from '../../services/rtc/client';

type CallApi = ReturnType<typeof useRtcCall>;
const CallContext = createContext<CallApi | null>(null);

export function useCall(): CallApi {
  const ctx = useContext(CallContext);
  if (!ctx) throw new Error('CallProvider missing');
  return ctx;
}

const stateText: Record<number, string> = {
  [CallState.Initiating]: '呼叫中',
  [CallState.Ringing]: '振铃中',
  [CallState.Connected]: '通话中',
  [CallState.Ended]: '已结束',
  [CallState.Rejected]: '已拒绝',
  [CallState.Cancelled]: '已取消',
  [CallState.Failed]: '失败',
};

export function CallProvider({ children }: { children: ReactNode }) {
  const api = useRtcCall();
  return (
    <CallContext.Provider value={api}>
      {children}
      <CallOverlay api={api} />
    </CallContext.Provider>
  );
}

function CallOverlay({ api }: { api: CallApi }) {
  const { call, incoming, mediaState, error, micEnabled, cameraEnabled, remoteStreams } = api;
  const audioRefs = useRef<Record<string, HTMLAudioElement | null>>({});
  const videoRefs = useRef<Record<string, HTMLVideoElement | null>>({});

  useEffect(() => {
    for (const item of remoteStreams) {
      if (item.kind === 'audio') {
        const el = audioRefs.current[item.identity];
        if (el) el.srcObject = item.stream;
      } else {
        const el = videoRefs.current[item.identity];
        if (el) el.srcObject = item.stream;
      }
    }
  }, [remoteStreams]);

  const videoTracks = remoteStreams.filter((item) => item.kind === 'video');
  const audioTracks = remoteStreams.filter((item) => item.kind === 'audio');

  if (!call && incoming.length === 0 && !error) return null;

  return (
    <Box sx={{ position: 'fixed', right: 16, bottom: 16, zIndex: 1300, width: { xs: 'calc(100% - 32px)', sm: 360 }, display: 'flex', flexDirection: 'column', gap: 1 }}>
      {error && <Alert severity="warning" onClose={() => void 0}>{error}</Alert>}

      {!call && incoming.map((item) => (
        <Paper key={item.callID} elevation={8} sx={{ p: 1.5, borderRadius: 3, border: '1px solid', borderColor: 'primary.main' }}>
          <Stack direction="row" spacing={1} sx={{ mb: 1, alignItems: 'center' }}>
            <Avatar sx={{ width: 34, height: 34 }}>{(item.callerID || '?').slice(0, 1)}</Avatar>
            <Box sx={{ minWidth: 0, flexGrow: 1 }}>
              <Typography variant="body2" style={{ fontWeight: 650 }} noWrap>{item.callerID}</Typography>
              <Typography variant="caption" color="text.secondary">{item.callType === CallType.Video ? '视频来电' : '语音来电'} · 振铃中</Typography>
            </Box>
            <Chip size="small" color="primary" label="来电" />
          </Stack>
          <Stack direction="row" spacing={1}>
            <Button fullWidth variant="contained" size="small" startIcon={<PhoneInTalk />} onClick={() => void api.acceptCall(item)}>接听</Button>
            <Button fullWidth variant="outlined" size="small" color="error" onClick={() => void api.rejectCall(item)}>拒绝</Button>
          </Stack>
        </Paper>
      ))}

      {call && (
        <Paper elevation={8} sx={{ borderRadius: 3, overflow: 'hidden', border: '1px solid', borderColor: 'divider' }}>
          <Box sx={{ p: 1.5, pb: 1 }}>
            <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
              <Avatar sx={{ width: 32, height: 32 }}>{(call.calleeID || '?').slice(0, 1)}</Avatar>
              <Box sx={{ minWidth: 0, flexGrow: 1 }}>
                <Typography variant="body2" style={{ fontWeight: 650 }} noWrap>{call.roomName}</Typography>
                <Typography variant="caption" color="text.secondary">{stateText[call.state] ?? `状态 ${call.state}`} · 媒体 {mediaState}</Typography>
              </Box>
              <Chip size="small" color={call.state === CallState.Connected ? 'success' : 'default'} label={call.callType === CallType.Video ? '视频' : '语音'} />
            </Stack>
          </Box>
          {videoTracks.length > 0 && (
            <Box sx={{ bgcolor: 'black', display: 'grid', gap: 0.5, p: 0.5 }}>
              {videoTracks.map((item) => (
                <video key={item.identity} ref={(el) => { videoRefs.current[item.identity] = el; }} autoPlay playsInline muted style={{ width: '100%', maxHeight: 220, borderRadius: 8 }} />
              ))}
            </Box>
          )}
          {audioTracks.map((item) => (
            <audio key={item.identity} ref={(el) => { audioRefs.current[item.identity] = el; }} autoPlay />
          ))}
          <Divider />
          <Stack direction="row" spacing={0.5} sx={{ p: 1 }}>
            <Tooltip title={micEnabled ? '关闭麦克风' : '打开麦克风'}><IconButton color={micEnabled ? 'primary' : 'default'} onClick={() => void api.toggleMic()}>{micEnabled ? <Mic /> : <MicOff />}</IconButton></Tooltip>
            {call.callType === CallType.Video && (
              <Tooltip title={cameraEnabled ? '关闭摄像头' : '打开摄像头'}><IconButton color={cameraEnabled ? 'primary' : 'default'} onClick={() => void api.toggleCamera()}>{cameraEnabled ? <Videocam /> : <VideocamOff />}</IconButton></Tooltip>
            )}
            {call.callType === CallType.Video && (
              <Tooltip title="无摄像头时用合成画面验证链路"><IconButton onClick={() => void api.publishSyntheticVideo()}><PhotoCameraFront /></IconButton></Tooltip>
            )}
            <Box sx={{ flexGrow: 1 }} />
            <Button color="error" variant="contained" size="small" startIcon={<CallEnd />} onClick={() => void api.hangup()}>挂断</Button>
          </Stack>
        </Paper>
      )}
    </Box>
  );
}
