import { useEffect, useState } from 'react';
import {
  Alert, Box, Button, CircularProgress, Paper, Stack, TextField, ToggleButton, ToggleButtonGroup, Typography,
} from '@mui/material';
import { Link, useNavigate } from 'react-router-dom';
import { aimClient } from '../../services/aim/client';
import { useAuthStore } from '../../stores/auth';
import { ConnectionSettings } from './ConnectionSettings';
import { IS_DEV_TEST_ENV } from '../../config';

type LoginMode = 'broker' | 'token';

export function LoginPage() {
  const navigate = useNavigate();
  const setUser = useAuthStore((s) => s.setUser);
  const [mode, setMode] = useState<LoginMode>('broker');
  const [userID, setUserID] = useState('');
  const [token, setToken] = useState('');
  const [tokenUserID, setTokenUserID] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(() => {
    // 自动恢复会话失败被送回登录页时，把原因带过来展示一次。
    // StrictMode 下初始化函数会被调用两次，所以这里只读不删，统一在 effect 里清理。
    return sessionStorage.getItem('aim.loginNotice') || '';
  });
  useEffect(() => { sessionStorage.removeItem('aim.loginNotice'); }, []);

  const canSubmit = mode === 'broker' ? Boolean(userID.trim()) : Boolean(token.trim());

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    setBusy(true); setError('');
    try {
      const user = mode === 'broker'
        ? await aimClient.login(userID.trim())
        : await aimClient.loginWithToken(token, tokenUserID);
      setUser(user);
      navigate('/app/conversations');
    } catch (err) {
      setError(err instanceof Error ? err.message : '登录失败');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Box sx={{ minHeight: '100vh', display: 'grid', placeItems: 'center', p: 2, bgcolor: 'background.default' }}>
      <Stack spacing={1.5} sx={{ width: 440, maxWidth: '100%' }}>
        <Paper elevation={0} sx={{ width: '100%', p: 4, border: '1px solid', borderColor: 'divider' }}>
          <Typography variant="h4" sx={{ fontWeight: 700, letterSpacing: -0.5 }}>AIM</Typography>
          <Typography color="text.secondary" sx={{ mt: 0.5, mb: 3 }}>安全、独立的即时通讯客户端</Typography>
          {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
          <Box component="form" onSubmit={submit}>
            <Stack spacing={2}>
              <ToggleButtonGroup
                value={mode}
                exclusive
                fullWidth
                size="small"
                onChange={(_event, value: LoginMode | null) => { if (value) { setMode(value); setError(''); } }}
              >
                <ToggleButton value="broker">{IS_DEV_TEST_ENV ? 'Token Broker' : '账号登录'}</ToggleButton>
                <ToggleButton value="token">直接填 Token</ToggleButton>
              </ToggleButtonGroup>

              {mode === 'broker' ? (
                <TextField
                  label="用户 ID"
                  value={userID}
                  onChange={(e) => setUserID(e.target.value)}
                  required
                  autoFocus
                  helperText="由字母、数字、下划线或点组成"
                />
              ) : (
                <>
                  <TextField
                    label="用户 Token"
                    value={token}
                    onChange={(e) => setToken(e.target.value)}
                    required
                    autoFocus
                    multiline
                    minRows={3}
                    placeholder={IS_DEV_TEST_ENV ? '粘贴 /auth/get_user_token 返回的 token' : '粘贴用户 Token'}
                    helperText="支持带 Bearer 前缀；Token 只保存在当前浏览器"
                  />
                  <TextField
                    label="用户 ID（可选）"
                    value={tokenUserID}
                    onChange={(e) => setTokenUserID(e.target.value)}
                    helperText="留空时从 JWT 的 UserID 自动解析"
                  />
                  <Alert severity="info" sx={{ alignItems: 'flex-start' }}>
                    {IS_DEV_TEST_ENV ? (
                      <Typography variant="body2">
                        先用管理员凭据调用 /auth/get_admin_token，再带管理员 token 调用 /auth/get_user_token
                        （userID + platformID=5）拿到用户 token。此模式不经过 Broker，Broker 不可用时也能进入。
                      </Typography>
                    ) : (
                      <Typography variant="body2">使用已有用户 Token 直接登录，Token 只保存在当前浏览器。</Typography>
                    )}
                  </Alert>
                </>
              )}

              <Button type="submit" variant="contained" size="large" disabled={busy || !canSubmit}>
                {busy
                  ? <CircularProgress size={22} color="inherit" />
                  : mode === 'broker' ? '登录' : '用 Token 进入'}
              </Button>
              {busy && (
                <Typography variant="caption" color="text.secondary" sx={{ textAlign: 'center' }}>
                  正在连接网关并同步会话，通常几秒内完成；超过 25 秒会自动报超时，不会一直转圈。
                </Typography>
              )}
            </Stack>
          </Box>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 3 }}>
            还没有账号？<Link to="/register">注册 AIM 账号</Link>
          </Typography>
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 2 }}>
            {IS_DEV_TEST_ENV
              ? 'Broker 模式由服务端 admin 凭据签发真实 AIM 用户 token，浏览器不会接触 admin secret。'
              : '登录后将自动同步消息与会话，Token 只保存在当前浏览器。'}
          </Typography>
        </Paper>
        {IS_DEV_TEST_ENV && <ConnectionSettings />}
      </Stack>
    </Box>
  );
}
