import { useCallback, useEffect, useState } from 'react';
import {
  Alert, Box, Button, Chip, CircularProgress, Paper, Stack, Tab, Tabs, TextField, Typography,
} from '@mui/material';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { aimClient } from '../../services/aim/client';
import { useAuthStore } from '../../stores/auth';
import { ConnectionSettings } from './ConnectionSettings';
import { QrLoginPanel } from './QrLoginPanel';
import { ALLOW_SERVER_CONFIG, ALLOW_TOKEN_LOGIN, APP_NAME, IS_DEV_TEST_ENV } from '../../config';
import { saveQrCredentials, type QrLoginToken } from '../../services/auth/qrLogin';

type LoginMode = 'qr' | 'token';

export function LoginPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const setUser = useAuthStore((s) => s.setUser);
  const setReady = useAuthStore((s) => s.setReady);
  // 登录页空闲时先预取应用壳/消息页 chunk，扫码成功后可立即渲染，避免白屏等待或动态加载失败
  useEffect(() => {
    const timer = window.setTimeout(() => {
      void import('../../components/layout/AppShell');
      void import('../conversations/ConversationsPage');
    }, 120);
    return () => window.clearTimeout(timer);
  }, []);
  // 生产环境只有扫码登录；测试/开发环境额外允许直接粘贴 AIM Token（?mode=token 可直接打开）。
  const [mode, setMode] = useState<LoginMode>(
    ALLOW_TOKEN_LOGIN && searchParams.get('mode') === 'token' ? 'token' : 'qr',
  );
  const [tokenValue, setTokenValue] = useState('');
  const [tokenUserID, setTokenUserID] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(() => {
    // 自动恢复会话失败被送回登录页时，把原因带过来展示一次。
    // StrictMode 下初始化函数会被调用两次，所以这里只读不删，统一在 effect 里清理。
    return sessionStorage.getItem('aim.loginNotice') || '';
  });
  useEffect(() => { sessionStorage.removeItem('aim.loginNotice'); }, []);

  const submitToken = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tokenValue.trim() || busy) return;
    setBusy(true); setError('');
    try {
      const user = await aimClient.loginWithToken(tokenValue, tokenUserID);
      setReady(true);
      setUser(user);
      navigate('/app/conversations', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : '登录失败');
    } finally {
      setBusy(false);
    }
  };

  // 扫码确认后：服务端已为该浏览器单独创建 Device + Session，这里用它的 AIM Token 建连。
  const handleQrSuccess = useCallback(async (login: QrLoginToken) => {
    setError('');
    try {
      const user = await aimClient.loginWithToken(login.access_token, login.user_id);
      saveQrCredentials(login);
      // 登录页可能早于 Bootstrap 的 ready 状态完成切换：先把 ready 置 true，防止 AppShell 首帧返回空
      setReady(true);
      setUser(user);
      navigate('/app/conversations', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : '扫码登录失败');
    }
  }, [navigate, setReady, setUser]);

  return (
    <Box sx={{ minHeight: '100vh', display: 'grid', placeItems: 'center', p: 2, bgcolor: 'background.default' }}>
      <Stack spacing={1.5} sx={{ width: 420, maxWidth: '100%' }}>
        <Paper elevation={0} sx={{ width: '100%', p: 4, borderRadius: 3, border: '1px solid', borderColor: 'divider' }}>
          <Stack spacing={2.5}>
            <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
              <Box
                sx={{
                  width: 44,
                  height: 44,
                  borderRadius: 2,
                  display: 'grid',
                  placeItems: 'center',
                  color: '#fff',
                  fontWeight: 700,
                  fontSize: 20,
                  background: (theme) => `linear-gradient(135deg, ${theme.palette.primary.light}, ${theme.palette.primary.dark})`,
                }}
              >
                A
              </Box>
              <Box sx={{ minWidth: 0 }}>
                <Typography variant="h5" sx={{ fontWeight: 700, letterSpacing: -0.3 }}>{APP_NAME}</Typography>
                <Typography variant="caption" color="text.secondary">
                  {IS_DEV_TEST_ENV ? '测试环境 · 仅用于联调验证' : '安全、独立的即时通讯客户端'}
                </Typography>
              </Box>
              {IS_DEV_TEST_ENV && (
                <Chip size="small" label="测试" color="warning" variant="outlined" sx={{ ml: 'auto' }} />
              )}
            </Stack>

            {error && <Alert severity="error">{error}</Alert>}

            {ALLOW_TOKEN_LOGIN && (
              <Tabs
                value={mode}
                onChange={(_event, value: LoginMode) => { setMode(value); setError(''); }}
                variant="fullWidth"
                sx={{ minHeight: 36, borderBottom: '1px solid', borderColor: 'divider' }}
              >
                <Tab value="qr" label="扫码登录" sx={{ minHeight: 36 }} />
                <Tab value="token" label="Token 登录" sx={{ minHeight: 36 }} />
              </Tabs>
            )}

            {mode === 'qr' ? (
              <QrLoginPanel onSuccess={handleQrSuccess} />
            ) : (
              <Box component="form" onSubmit={submitToken}>
                <Stack spacing={2}>
                  <TextField
                    label="用户 Token"
                    value={tokenValue}
                    onChange={(e) => setTokenValue(e.target.value)}
                    required
                    autoFocus
                    fullWidth
                    multiline
                    minRows={3}
                    placeholder="粘贴 /auth/get_user_token 返回的 token"
                    helperText="支持带 Bearer 前缀；Token 只保存在当前浏览器"
                  />
                  <TextField
                    label="用户 ID（可选）"
                    value={tokenUserID}
                    onChange={(e) => setTokenUserID(e.target.value)}
                    fullWidth
                    helperText="留空时从 JWT 的 UserID 自动解析"
                  />
                  <Button type="submit" variant="contained" size="large" disabled={busy || !tokenValue.trim()}>
                    {busy ? <CircularProgress size={22} color="inherit" /> : '用 Token 进入'}
                  </Button>
                  {busy && (
                    <Typography variant="caption" color="text.secondary" sx={{ textAlign: 'center' }}>
                      正在连接网关并同步会话，通常几秒内完成。
                    </Typography>
                  )}
                </Stack>
              </Box>
            )}
          </Stack>
        </Paper>
        {ALLOW_SERVER_CONFIG && <ConnectionSettings />}
      </Stack>
    </Box>
  );
}
