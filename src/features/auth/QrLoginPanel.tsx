import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Box, Button, CircularProgress, Stack, Typography } from '@mui/material';
import { CheckCircleOutlined, PhoneIphoneOutlined, QrCode2Outlined, RefreshOutlined } from '@mui/icons-material';
import QRCode from 'qrcode';
import { cancelQrLogin, createQrLogin, pollQrLogin, webDeviceName, type QrCreateResult, type QrLoginToken } from '../../services/auth/qrLogin';

type QrPhase = 'loading' | 'waiting' | 'scanned' | 'confirmed' | 'expired' | 'rejected' | 'cancelled' | 'error';

const POLL_FALLBACK_MS = 2000;

const phaseHint: Record<QrPhase, string> = {
  loading: '正在生成登录二维码…',
  waiting: '打开 AIM App，在「发现 → 扫一扫」扫描二维码',
  scanned: '已扫码，请在手机上确认本次登录',
  confirmed: '手机已确认，正在下发登录凭证…',
  expired: '二维码已过期，请刷新后重新扫描',
  rejected: '已在手机上拒绝本次登录',
  cancelled: '本次扫码登录已取消',
  error: '二维码加载失败',
};

export function QrLoginPanel({ onSuccess }: { onSuccess: (login: QrLoginToken) => Promise<void> | void }) {
  const [image, setImage] = useState('');
  const [phase, setPhase] = useState<QrPhase>('loading');
  const [notice, setNotice] = useState('');
  const [remaining, setRemaining] = useState(0);

  const sessionRef = useRef<{ id: string; secret: string } | null>(null);
  const intervalRef = useRef(0);
  const deadlineRef = useRef(0);
  const finishedRef = useRef(false);
  const mountedRef = useRef(true);

  const start = useCallback(async () => {
    const previous = sessionRef.current;
    sessionRef.current = null;
    if (previous) void cancelQrLogin(previous.id, previous.secret);

    finishedRef.current = false;
    setImage('');
    setNotice('');
    setPhase('loading');
    try {
      const created: QrCreateResult = await createQrLogin();
      if (!mountedRef.current) {
        void cancelQrLogin(created.qr_login_id, created.poll_secret);
        return;
      }
      sessionRef.current = { id: created.qr_login_id, secret: created.poll_secret };
      intervalRef.current = created.poll_interval > 0 ? created.poll_interval : POLL_FALLBACK_MS;
      deadlineRef.current = Date.now() + created.expires_in * 1000;
      setRemaining(created.expires_in);
      const dataUrl = await QRCode.toDataURL(created.qr_code, {
        margin: 1,
        width: 560,
        errorCorrectionLevel: 'M',
        color: { dark: '#0B1220', light: '#FFFFFF' },
      });
      if (!mountedRef.current) return;
      setImage(dataUrl);
      setPhase('waiting');
    } catch (error) {
      if (!mountedRef.current) return;
      setPhase('error');
      setNotice(error instanceof Error ? error.message : '二维码加载失败');
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    void start();
    return () => {
      mountedRef.current = false;
      const session = sessionRef.current;
      sessionRef.current = null;
      if (session) void cancelQrLogin(session.id, session.secret);
    };
  }, [start]);

  // 倒计时：二维码过期后立刻停止轮询并提示刷新，避免用户在过期二维码上干等。
  // 已确认（confirmed）后不再把状态改成过期，否则登录凭证换取的几秒里会被倒计时打断。
  useEffect(() => {
    if (phase !== 'waiting' && phase !== 'scanned') return undefined;
    const timer = window.setInterval(() => {
      const left = Math.max(0, Math.ceil((deadlineRef.current - Date.now()) / 1000));
      setRemaining(left);
      if (left <= 0) setPhase('expired');
    }, 1000);
    return () => window.clearInterval(timer);
  }, [phase]);

  // 轮询状态机：WAITING → SCANNED → CONFIRMED → COMPLETED。只有 COMPLETED 才带 AIM 令牌。
  useEffect(() => {
    if (image === '' || (phase !== 'waiting' && phase !== 'scanned' && phase !== 'confirmed')) return undefined;
    let stopped = false;
    let timer = 0;

    const tick = async () => {
      const session = sessionRef.current;
      if (!session || stopped || finishedRef.current) return;
      try {
        const result = await pollQrLogin(session.id, session.secret);
        if (stopped || finishedRef.current) return;
        switch (result.status) {
          case 'COMPLETED':
            if (result.login?.access_token) {
              finishedRef.current = true;
              // 已完成领取：清掉会话引用，组件卸载时不需要再调 cancel
              sessionRef.current = null;
              setPhase('confirmed');
              setNotice('登录成功，正在同步消息…');
              await onSuccess(result.login);
            }
            break;
          case 'CONFIRMED':
            setPhase('confirmed');
            break;
          case 'SCANNED':
            setPhase('scanned');
            break;
          case 'REJECTED':
            finishedRef.current = true;
            setPhase('rejected');
            break;
          case 'EXPIRED':
            finishedRef.current = true;
            setPhase('expired');
            break;
          case 'CANCELLED':
            finishedRef.current = true;
            setPhase('cancelled');
            break;
          default:
            break;
        }
      } catch {
        // 单次轮询失败（断网/抖动）不打断流程，下一轮继续；二维码过期由倒计时兜底。
      } finally {
        if (!stopped && !finishedRef.current) timer = window.setTimeout(tick, intervalRef.current);
      }
    };

    timer = window.setTimeout(tick, intervalRef.current);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [image, phase, onSuccess]);

  const blocking = phase === 'expired' || phase === 'rejected' || phase === 'cancelled' || phase === 'error';

  return (
    <Stack spacing={2} sx={{ alignItems: 'center' }}>
      <Box
        sx={{
          position: 'relative',
          width: 224,
          height: 224,
          p: 1.25,
          borderRadius: 3,
          bgcolor: '#fff',
          border: '1px solid',
          borderColor: 'divider',
          display: 'grid',
          placeItems: 'center',
        }}
      >
        {image ? (
          <Box component="img" src={image} alt="扫码登录二维码" sx={{ width: '100%', height: '100%', display: 'block' }} />
        ) : (
          <CircularProgress size={26} />
        )}
        {(phase === 'scanned' || phase === 'confirmed' || blocking) && (
          <Box
            sx={{
              position: 'absolute',
              inset: 1.25,
              borderRadius: 2,
              bgcolor: 'rgba(11,18,32,0.82)',
              color: '#fff',
              display: 'grid',
              placeItems: 'center',
              textAlign: 'center',
              px: 2,
            }}
          >
            {phase === 'scanned' && (
              <Stack spacing={1} sx={{ alignItems: 'center' }}>
                <PhoneIphoneOutlined />
                <Typography variant="body2">已扫码</Typography>
                <Typography variant="caption" sx={{ opacity: 0.8 }}>请在手机上确认登录</Typography>
              </Stack>
            )}
            {phase === 'confirmed' && (
              <Stack spacing={1} sx={{ alignItems: 'center' }}>
                <CheckCircleOutlined />
                <Typography variant="body2">已确认</Typography>
                <Typography variant="caption" sx={{ opacity: 0.8 }}>正在同步消息…</Typography>
              </Stack>
            )}
            {blocking && (
              <Stack spacing={1.25} sx={{ alignItems: 'center' }}>
                <QrCode2Outlined />
                <Typography variant="caption" sx={{ opacity: 0.85 }}>{phaseHint[phase]}</Typography>
                <Button
                  size="small"
                  variant="contained"
                  color="inherit"
                  startIcon={<RefreshOutlined />}
                  onClick={() => { void start(); }}
                  sx={{ color: '#0B1220', bgcolor: '#fff', '&:hover': { bgcolor: '#e8ecf3' } }}
                >
                  刷新二维码
                </Button>
              </Stack>
            )}
          </Box>
        )}
      </Box>

      <Typography variant="body2" color="text.secondary" sx={{ textAlign: 'center' }}>
        {phaseHint[phase]}
      </Typography>

      {(phase === 'waiting' || phase === 'scanned') && remaining > 0 && (
        <Typography variant="caption" color="text.disabled">二维码 {remaining} 秒后过期</Typography>
      )}

      {notice && phase !== 'error' && (
        <Alert severity="success" sx={{ width: '100%' }}>{notice}</Alert>
      )}
      {phase === 'error' && notice && (
        <Alert severity="error" sx={{ width: '100%' }}>{notice}</Alert>
      )}

      <Typography variant="caption" color="text.disabled" sx={{ textAlign: 'center', maxWidth: 300 }}>
        本次登录设备：{webDeviceName()}。二维码只用于确认身份，手机上确认后才会为本浏览器单独签发登录凭证。
      </Typography>
    </Stack>
  );
}
