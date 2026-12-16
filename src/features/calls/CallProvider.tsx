import { createContext, useContext, useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { Alert, Avatar, Box, Button, IconButton, Tooltip, Typography } from '@mui/material';
import type { SxProps, Theme } from '@mui/material/styles';
import {
  CallEnd, CloseFullscreen, Mic, MicOff, OpenInFull, Videocam, VideocamOff, PhotoCameraFront, PhoneInTalk, VideocamOutlined,
  PhoneOutlined,
} from '@mui/icons-material';
import { useQuery } from '@tanstack/react-query';
import { useRtcCall } from './useRtcCall';
import { CallState, CallType, type ServerCall } from '../../services/rtc/client';
import { aimClient } from '../../services/aim/client';
import { useAuthStore } from '../../stores/auth';
import { formatDuration } from '../../utils/format';

type CallApi = ReturnType<typeof useRtcCall>;
const CallContext = createContext<CallApi | null>(null);

export function useCall(): CallApi {
  const ctx = useContext(CallContext);
  if (!ctx) throw new Error('CallProvider missing');
  return ctx;
}

const stateText: Record<number, string> = {
  [CallState.Initiating]: '正在呼叫…',
  [CallState.Ringing]: '等待对方接听…',
  [CallState.Connected]: '通话中',
  [CallState.Ended]: '通话已结束',
  [CallState.Rejected]: '对方已拒绝',
  [CallState.Cancelled]: '已取消',
  [CallState.Failed]: '通话失败',
};

const ENDED_STATES: number[] = [CallState.Ended, CallState.Rejected, CallState.Cancelled, CallState.Failed];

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
  const { call, incoming, error, clearError } = api;

  if (!call && incoming.length === 0) return null;

  return (
    <>
      {error && (
        <Alert
          severity="warning"
          onClose={clearError}
          sx={{ position: 'fixed', top: 16, left: '50%', transform: 'translateX(-50%)', zIndex: 1501, maxWidth: 420, width: 'calc(100% - 32px)', boxShadow: 6 }}
        >
          {error}
        </Alert>
      )}
      {!call && incoming.length > 0 && <IncomingCallScreen key={incoming[0].callID} api={api} incoming={incoming} />}
      {call && <ActiveCallScreen key={call.callID} api={api} call={call} mediaState={api.mediaState} />}
    </>
  );
}

/** WhatsApp 风格暗色通话背景 */
const DARK_BG = 'radial-gradient(120% 90% at 50% 0%, #1f2c34 0%, #0b141a 62%, #060d11 100%)';

/**
 * 通话浮窗：
 * - 默认右下角小窗（不遮挡页面其他操作），右上角按钮可最大化/还原；
 * - 鼠标/触屏都不需要切换页面即可继续使用聊天等其他功能。
 * - 移动端窄屏下自动收缩到可视区域内。
 */
function callWindowSx(maximized: boolean, pos: { x: number; y: number } | null, dragging: boolean): SxProps<Theme> {
  const base: SxProps<Theme> = {
    position: 'fixed' as const,
    zIndex: 1400,
    color: '#fff',
    bgcolor: '#0b141a',
    background: DARK_BG,
    display: 'flex',
    flexDirection: 'column',
    overflow: 'hidden',
    fontFamily: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
    boxShadow: maximized ? 'none' : '0 20px 56px rgba(0, 0, 0, .48)',
    border: maximized ? 'none' : '1px solid rgba(255,255,255,.14)',
    transition: dragging ? 'none' : 'width .18s ease, height .18s ease, right .18s ease, bottom .18s ease, border-radius .18s ease',
    userSelect: dragging ? ('none' as const) : undefined,
  };
  if (maximized) return { ...base, inset: 0, width: 'auto', height: 'auto', borderRadius: 0 };
  const size: SxProps<Theme> = {
    width: { xs: 'calc(100vw - 16px)', sm: 392 },
    height: { xs: 'calc(100vh - 16px)', sm: 560 },
    borderRadius: { xs: '16px', sm: '20px' },
  };
  if (pos) {
    // 用户拖动过窗口：固定到左上角坐标，并限制在当前视口内
    return { ...base, left: pos.x, top: pos.y, right: 'auto', bottom: 'auto', ...size };
  }
  return {
    ...base,
    right: { xs: 8, sm: 24 },
    bottom: { xs: 8, sm: 24 },
    ...size,
  };
}

/** 小窗可拖动：按住顶部信息栏拖动，避免遮挡聊天输入框 */
function useFloatingWindow(maximized: boolean) {
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number; width: number; height: number } | null>(null);

  const onPointerDown = (e: ReactPointerEvent<HTMLElement>) => {
    if (maximized) return;
    if ((e.target as HTMLElement).closest('button')) return;
    const el = e.currentTarget.closest('[data-testid="call-window"]') as HTMLElement | null;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    dragRef.current = { startX: e.clientX, startY: e.clientY, origX: rect.left, origY: rect.top, width: rect.width, height: rect.height };
    setDragging(true);
    e.currentTarget.setPointerCapture(e.pointerId);
    e.preventDefault();
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLElement>) => {
    const d = dragRef.current;
    if (!d) return;
    const x = Math.min(Math.max(0, d.origX + e.clientX - d.startX), Math.max(0, window.innerWidth - d.width));
    const y = Math.min(Math.max(0, d.origY + e.clientY - d.startY), Math.max(0, window.innerHeight - d.height));
    setPos({ x, y });
  };
  const endDrag = (e: ReactPointerEvent<HTMLElement>) => {
    if (!dragRef.current) return;
    dragRef.current = null;
    setDragging(false);
    try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* 指针已释放 */ }
  };
  return { pos, dragging, dragHandleProps: { onPointerDown, onPointerMove, onPointerUp: endDrag, onPointerCancel: endDrag, sx: { cursor: maximized ? 'default' : 'grab', touchAction: 'none' as const } } };
}

function MaximizeButton({ maximized, onToggle }: { maximized: boolean; onToggle: () => void }) {
  return (
    <Tooltip title={maximized ? '还原窗口' : '最大化'}>
      <IconButton
        aria-label={maximized ? '还原窗口' : '最大化'}
        onClick={onToggle}
        size="small"
        sx={{
          position: 'absolute', top: 10, right: 10, zIndex: 6,
          width: 32, height: 32, color: '#fff', bgcolor: 'rgba(0,0,0,.34)', backdropFilter: 'blur(6px)',
          '&:hover': { bgcolor: 'rgba(0,0,0,.52)' },
        }}
      >
        {maximized ? <CloseFullscreen fontSize="small" /> : <OpenInFull fontSize="small" />}
      </IconButton>
    </Tooltip>
  );
}

function IncomingCallScreen({ api, incoming }: { api: CallApi; incoming: ServerCall[] }) {
  const item = incoming[0];
  const me = useAuthStore((s) => s.user);
  const peerID = item.callerID === me?.userID ? item.calleeID : item.callerID;
  const person = usePerson(peerID);
  const isVideo = item.callType === CallType.Video;
  const name = person.name || peerID;
  const [maximized, setMaximized] = useState(false);
  const { pos, dragging, dragHandleProps } = useFloatingWindow(maximized);

  return (
    <Box data-testid="call-window" sx={{ ...callWindowSx(maximized, pos, dragging), alignItems: 'center', justifyContent: 'space-between', px: maximized ? 3 : 2, py: maximized ? { xs: 8, sm: 10 } : 3 }}>
      <MaximizeButton maximized={maximized} onToggle={() => setMaximized((v) => !v)} />
      <Box {...dragHandleProps} sx={{ ...dragHandleProps.sx, textAlign: 'center', mt: maximized ? 0 : 0.5, width: '100%', pt: 0.5, pb: 0.5, borderRadius: 2 }}>
        <Typography variant="overline" sx={{ letterSpacing: 2, opacity: 0.75 }}>AIM 通话</Typography>
      </Box>

      <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: maximized ? 2 : 1.25 }}>
        <Box sx={{ position: 'relative', display: 'grid', placeItems: 'center' }}>
          {[0, 0.6].map((delay) => (
            <Box key={delay} sx={{
              position: 'absolute', width: maximized ? 132 : 108, height: maximized ? 132 : 108, borderRadius: '50%', border: '2px solid rgba(255,255,255,.35)',
              animation: 'incomingPulse 1.9s ease-out infinite', animationDelay: `${delay}s`,
              '@keyframes incomingPulse': { '0%': { transform: 'scale(1)', opacity: 0.7 }, '100%': { transform: 'scale(1.65)', opacity: 0 } },
            }} />
          ))}
          <Avatar src={person.faceURL} sx={{ width: maximized ? 124 : 104, height: maximized ? 124 : 104, fontSize: maximized ? 50 : 42, bgcolor: 'primary.main', boxShadow: '0 12px 40px rgba(0,0,0,.45)' }}>
            {(name || '?').slice(0, 1)}
          </Avatar>
        </Box>
        <Box sx={{ textAlign: 'center' }}>
          <Typography variant={maximized ? 'h4' : 'h6'} sx={{ fontWeight: 650, mb: 0.5 }} noWrap>{name}</Typography>
          <Typography variant="body2" sx={{ opacity: 0.75, display: 'flex', alignItems: 'center', gap: 0.75, justifyContent: 'center' }}>
            {isVideo ? <VideocamOutlined fontSize="small" /> : <PhoneOutlined fontSize="small" />}
            {isVideo ? '视频来电' : '语音来电'} · 正在呼叫你
          </Typography>
        </Box>
      </Box>

      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: maximized ? { xs: 10, sm: 16 } : 6 }}>
        <CallControlButton size={maximized ? 60 : 54} label="拒绝" color="#e53935" icon={<CallEnd />} onClick={() => void api.rejectCall(item)} />
        <CallControlButton size={maximized ? 60 : 54} big label="接听" color="#1fa855" icon={isVideo ? <Videocam /> : <PhoneInTalk />} onClick={() => void api.acceptCall(item)} />
      </Box>
      {incoming.length > 1 && (
        <Typography variant="caption" sx={{ position: 'absolute', bottom: 10, opacity: 0.65 }}>另有 {incoming.length - 1} 个未接来电</Typography>
      )}
    </Box>
  );
}

function ActiveCallScreen({ api, call, mediaState }: { api: CallApi; call: ServerCall; mediaState: string }) {
  const me = useAuthStore((s) => s.user);
  const { micEnabled, cameraEnabled, remoteStreams, localVideoStream } = api;
  const peerID = call.callerID === me?.userID ? call.calleeID : call.callerID;
  const person = usePerson(peerID);
  const name = person.name || peerID || call.roomName;
  const isVideo = call.callType === CallType.Video;
  const state = Number(call.state);
  const connected = state === CallState.Connected;
  const ended = ENDED_STATES.includes(state);
  const { elapsedMs } = useCallTimer(call);
  const [maximized, setMaximized] = useState(false);
  const { pos, dragging, dragHandleProps } = useFloatingWindow(maximized);

  const videoStreams = remoteStreams.filter((s) => s.kind === 'video');
  const audioStreams = remoteStreams.filter((s) => s.kind === 'audio');
  const remoteVideo = videoStreams[0]?.stream;

  let statusLine = stateText[state] ?? `状态 ${state}`;
  if (connected) {
    if (mediaState === 'reconnecting') statusLine = '网络不稳定，正在重连…';
    else statusLine = isVideo ? '视频通话' : '语音通话';
  }

  const compact = !maximized;

  return (
    <Box data-testid="call-window" sx={callWindowSx(maximized, pos, dragging)}>
      {/* 远端音频始终挂载播放 */}
      {audioStreams.map((s) => <AudioTile key={s.identity} stream={s.stream} />)}

      {/* 视频通话：远端视频铺满窗口；没有远端视频时显示等待画面 */}
      {isVideo && (
        remoteVideo ? (
          <VideoTile stream={remoteVideo} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', background: '#000' }} />
        ) : (
          <Box sx={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', background: 'linear-gradient(160deg,#1c2a33 0%,#0b141a 70%)' }}>
            <Box sx={{ textAlign: 'center' }}>
              <Avatar src={person.faceURL} sx={{ width: compact ? 96 : 132, height: compact ? 96 : 132, fontSize: compact ? 38 : 52, mx: 'auto', mb: 1.5, bgcolor: 'primary.main' }}>{(name || '?').slice(0, 1)}</Avatar>
              <Typography variant="body2" sx={{ opacity: 0.7 }}>
                {connected ? '等待对方视频画面…' : `${name}`}
              </Typography>
            </Box>
          </Box>
        )
      )}

      <MaximizeButton maximized={maximized} onToggle={() => setMaximized((v) => !v)} />

      {/* 顶部信息栏（右侧预留最大化按钮位置，可按住拖动小窗） */}
      <Box {...dragHandleProps} sx={{
        ...dragHandleProps.sx,
        position: 'relative', zIndex: 2, display: 'flex', alignItems: 'center', gap: compact ? 1 : 1.25,
        px: compact ? 1.75 : { xs: 2, sm: 3 }, py: compact ? 1.5 : 2, pr: compact ? 5.25 : { xs: 6.5, sm: 7 },
        background: isVideo ? 'linear-gradient(180deg, rgba(0,0,0,.62) 0%, rgba(0,0,0,0) 100%)' : 'none',
      }}>
        <Avatar src={person.faceURL} sx={{ width: compact ? 34 : 40, height: compact ? 34 : 40, bgcolor: 'primary.main', fontSize: compact ? 15 : 17 }}>{(name || '?').slice(0, 1)}</Avatar>
        <Box sx={{ minWidth: 0, flexGrow: 1 }}>
          <Typography variant={compact ? 'body2' : 'body1'} noWrap style={{ fontWeight: 600 }}>{name}</Typography>
          <Typography variant="caption" sx={{ opacity: 0.75 }} noWrap>
            {isVideo ? '视频通话' : '语音通话'}
            {connected ? ' · 已接通' : state === CallState.Initiating ? ' · 正在呼叫' : state === CallState.Ringing ? ' · 等待接听' : ''}
          </Typography>
        </Box>
        {!ended && (
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, px: compact ? 1 : 1.25, py: 0.4, borderRadius: 99, bgcolor: 'rgba(0,0,0,.35)', backdropFilter: 'blur(6px)', flexShrink: 0 }}>
            <Box sx={{ width: 7, height: 7, borderRadius: '50%', bgcolor: connected ? '#25d366' : '#ffb300', boxShadow: connected ? '0 0 8px #25d366' : 'none' }} />
            <Typography variant="caption" sx={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums', fontSize: compact ? 11 : 12 }} data-testid={connected ? 'call-top-timer' : undefined}>
              {connected ? formatDuration(elapsedMs) : state === CallState.Ringing ? '振铃中' : '呼叫中'}
            </Typography>
          </Box>
        )}
      </Box>

      {/* 语音通话：中央头像 + 名称 + 状态/计时（接通后显示计时） */}
      {!isVideo && (
        <Box sx={{ position: 'relative', zIndex: 1, flexGrow: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: compact ? 1.25 : 2, px: compact ? 1.5 : 3, pb: compact ? 2 : 0 }}>
          <Box sx={{ position: 'relative', display: 'grid', placeItems: 'center' }}>
            {!connected && !ended && (
              <Box sx={{
                position: 'absolute', width: compact ? 112 : 148, height: compact ? 112 : 148, borderRadius: '50%', border: '2px solid rgba(255,255,255,.28)',
                animation: 'callRingPulse 1.8s ease-out infinite',
                '@keyframes callRingPulse': { '0%': { transform: 'scale(1)', opacity: 0.7 }, '100%': { transform: 'scale(1.5)', opacity: 0 } },
              }} />
            )}
            <Avatar src={person.faceURL} sx={{ width: compact ? 104 : 144, height: compact ? 104 : 144, fontSize: compact ? 42 : 56, bgcolor: 'primary.main', boxShadow: '0 16px 48px rgba(0,0,0,.5)' }}>
              {(name || '?').slice(0, 1)}
            </Avatar>
          </Box>
          <Typography variant={compact ? 'h6' : 'h4'} sx={{ fontWeight: 600 }} align="center" noWrap>{name}</Typography>
          {ended ? (
            <Typography sx={{ opacity: 0.8, fontSize: compact ? 16 : 18 }}>{statusLine}</Typography>
          ) : connected ? (
            <Typography sx={{ fontSize: compact ? 22 : 26, fontWeight: 500, letterSpacing: 1, fontVariantNumeric: 'tabular-nums', opacity: 0.95 }} data-testid="call-timer">
              {formatDuration(elapsedMs)}
            </Typography>
          ) : (
            <Typography sx={{ opacity: 0.75, fontSize: compact ? 15 : 17 }}>{statusLine}</Typography>
          )}
          {connected && <Typography variant="caption" sx={{ opacity: 0.6 }}>{isVideo ? '视频通话' : '语音通话'} · 已接通</Typography>}
        </Box>
      )}

      {/* 视频通话：右上角本地画中画 */}
      {isVideo && !ended && (
        <Box sx={{
          position: 'absolute', zIndex: 3, right: compact ? 10 : { xs: 14, sm: 24 }, top: compact ? 62 : { xs: 78, sm: 86 },
          width: compact ? 76 : 132, height: compact ? 100 : 176, borderRadius: compact ? 2 : 3, overflow: 'hidden',
          bgcolor: '#182229', border: '1.5px solid rgba(255,255,255,.22)', boxShadow: '0 8px 28px rgba(0,0,0,.5)', display: 'grid', placeItems: 'center',
        }}>
          {localVideoStream ? (
            <VideoTile stream={localVideoStream} muted mirror style={{ width: '100%', height: '100%', objectFit: 'cover', transform: 'scaleX(-1)' }} />
          ) : (
            <Box sx={{ textAlign: 'center', opacity: 0.7 }}>
              <VideocamOff fontSize="small" />
              <Typography variant="caption" sx={{ display: 'block', mt: 0.5, fontSize: 10 }}>摄像头未开启</Typography>
            </Box>
          )}
        </Box>
      )}

      {/* 视频通话中央的连接状态提示（未接通/等待时） */}
      {isVideo && !connected && !ended && (
        <Box sx={{ position: 'relative', zIndex: 2, textAlign: 'center', mt: compact ? -1 : -2, px: 2 }}>
          <Typography variant={compact ? 'h6' : 'h5'} sx={{ fontWeight: 600, textShadow: '0 2px 12px rgba(0,0,0,.6)' }}>{name}</Typography>
          <Typography variant="body2" sx={{ opacity: 0.8, mt: 0.5 }}>{statusLine}</Typography>
        </Box>
      )}

      {/* 底部控制栏 */}
      {ended ? (
        <Box sx={{ position: 'relative', zIndex: 2, py: compact ? 3 : 5, textAlign: 'center' }}>
          <Typography variant="body2" sx={{ opacity: 0.75 }}>即将关闭通话窗口…</Typography>
        </Box>
      ) : (
        <Box sx={{
          position: 'relative', zIndex: 2, mt: 'auto', pb: compact ? 2 : { xs: 4, sm: 5 }, pt: compact ? 1 : 2,
          px: compact ? 1 : 2, display: 'flex', justifyContent: 'center', alignItems: 'flex-end',
          gap: compact ? 1.25 : { xs: 2, sm: 3.5 },
          background: isVideo ? 'linear-gradient(0deg, rgba(0,0,0,.62) 0%, rgba(0,0,0,0) 100%)' : 'none',
        }}>
          <ControlWithLabel label={micEnabled ? '麦克风' : '已静音'} compact={compact}>
            <Tooltip title={micEnabled ? '关闭麦克风' : '打开麦克风'} placement="top">
              <span>
                <CallControlButton
                  size={compact ? 44 : 56}
                  label={micEnabled ? '麦克风' : '已静音'}
                  color={micEnabled ? 'rgba(255,255,255,.16)' : '#fff'}
                  iconColor={micEnabled ? '#fff' : '#111b21'}
                  icon={micEnabled ? <Mic /> : <MicOff />}
                  onClick={() => void api.toggleMic()}
                  hideLabel
                />
              </span>
            </Tooltip>
          </ControlWithLabel>

          {isVideo && (
            <ControlWithLabel label={cameraEnabled ? '摄像头' : '已关摄像头'} compact={compact}>
              <Tooltip title={cameraEnabled ? '关闭摄像头' : '打开摄像头'} placement="top">
                <span>
                  <CallControlButton
                    size={compact ? 44 : 56}
                    label={cameraEnabled ? '摄像头' : '已关摄像头'}
                    color={cameraEnabled ? 'rgba(255,255,255,.16)' : '#fff'}
                    iconColor={cameraEnabled ? '#fff' : '#111b21'}
                    icon={cameraEnabled ? <Videocam /> : <VideocamOff />}
                    onClick={() => void api.toggleCamera()}
                    hideLabel
                  />
                </span>
              </Tooltip>
            </ControlWithLabel>
          )}

          {isVideo && (
            <ControlWithLabel label="合成画面" compact={compact}>
              <Tooltip title="没有摄像头时，用合成画面验证视频链路" placement="top">
                <span>
                  <CallControlButton
                    size={compact ? 44 : 56}
                    label="合成画面"
                    color="rgba(255,255,255,.16)"
                    iconColor="#fff"
                    icon={<PhotoCameraFront />}
                    onClick={() => { void api.publishSyntheticVideo().then(() => undefined, () => undefined); }}
                    hideLabel
                  />
                </span>
              </Tooltip>
            </ControlWithLabel>
          )}

          <ControlWithLabel label="挂断" compact={compact}>
            <Tooltip title="挂断" placement="top">
              <span>
                <CallControlButton size={compact ? 50 : 64} label="挂断" color="#e53935" iconColor="#fff" icon={<CallEnd />} onClick={() => void api.hangup()} hideLabel />
              </span>
            </Tooltip>
          </ControlWithLabel>
        </Box>
      )}
    </Box>
  );
}

function ControlWithLabel({ label, children, compact = false }: { label: string; children: ReactNode; compact?: boolean }) {
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: compact ? 0.4 : 0.75, minWidth: compact ? 48 : 64 }}>
      {children}
      <Typography variant="caption" sx={{ color: 'rgba(255,255,255,.85)', fontSize: compact ? 10.5 : 12, textShadow: '0 1px 4px rgba(0,0,0,.6)', whiteSpace: 'nowrap' }}>{label}</Typography>
    </Box>
  );
}

function CallControlButton({ label, icon, onClick, color, iconColor = '#fff', size = 60, big = false, hideLabel = false }: {
  label: string; icon: ReactNode; onClick: () => void; color: string; iconColor?: string; size?: number; big?: boolean; hideLabel?: boolean;
}) {
  return (
    <Button
      aria-label={label}
      onClick={onClick}
      sx={{
        minWidth: 0, width: big ? size + 4 : size, height: big ? size + 4 : size, p: 0, borderRadius: '50%',
        bgcolor: color, color: iconColor, boxShadow: '0 8px 24px rgba(0,0,0,.35)',
        '&:hover': { bgcolor: color, filter: 'brightness(1.08)' },
        '& .MuiSvgIcon-root': { fontSize: size <= 50 ? 22 : 26 },
        ...(hideLabel ? {} : {}),
      }}
    >
      {icon}
    </Button>
  );
}

/** 通话计时：服务端 answeredTime 为准，没有时用本地首次看到 Connected 的时刻 */
function useCallTimer(call: ServerCall) {
  const connected = Number(call.state) === CallState.Connected;
  const startRef = useRef<{ callID: string; at: number }>({ callID: '', at: 0 });
  const [now, setNow] = useState(() => Date.now());

  let startedAt = 0;
  if (connected) {
    if (startRef.current.callID !== call.callID || !startRef.current.at) {
      const serverAt = call.answeredTime && Math.abs(Date.now() - call.answeredTime) < 6 * 60 * 60 * 1000 ? call.answeredTime : Date.now();
      startRef.current = { callID: call.callID, at: serverAt };
    }
    startedAt = startRef.current.at;
  }

  useEffect(() => {
    if (!connected) return undefined;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, [connected, call.callID]);

  const elapsedMs = connected && startedAt ? Math.max(0, now - startedAt) : 0;
  return { connected, elapsedMs };
}

function usePerson(userID: string) {
  const query = useQuery({
    queryKey: ['call-user-info', userID],
    queryFn: async () => {
      const users = await aimClient.getUsersInfo([userID]);
      return users[0] ?? null;
    },
    enabled: Boolean(userID),
    staleTime: 60_000,
    retry: 0,
  });
  return { name: query.data?.nickname || '', faceURL: query.data?.faceURL || '' };
}

function AudioTile({ stream }: { stream: MediaStream }) {
  const ref = useRef<HTMLAudioElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    if (el.srcObject !== stream) el.srcObject = stream;
    void el.play().catch(() => undefined);
    return () => { el.srcObject = null; };
  }, [stream]);
  return <audio ref={ref} autoPlay style={{ position: 'absolute', width: 0, height: 0, opacity: 0, pointerEvents: 'none' }} />;
}

function VideoTile({ stream, muted = false, mirror = false, style }: { stream: MediaStream; muted?: boolean; mirror?: boolean; style?: CSSProperties }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    if (el.srcObject !== stream) el.srcObject = stream;
    void el.play().catch(() => undefined);
    return () => { el.srcObject = null; };
  }, [stream]);
  return <video ref={ref} autoPlay playsInline muted={muted} style={{ ...style, ...(mirror ? { transform: 'scaleX(-1)' } : {}) }} />;
}