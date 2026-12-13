import { useState } from 'react';
import { Alert, Box, Button, CircularProgress, Paper, Stack, TextField, Typography } from '@mui/material';
import { Link, useNavigate } from 'react-router-dom';
import { aimClient } from '../../services/aim-client/AIMClient';
import { useAuthStore } from '../../stores/auth';
import { ConnectionSettings } from './ConnectionSettings';

export function LoginPage() {
  const navigate = useNavigate();
  const setUser = useAuthStore((s) => s.setUser);
  const [userID, setUserID] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setError('');
    try { setUser(await aimClient.login(userID.trim())); navigate('/app/conversations'); }
    catch (err) { setError(err instanceof Error ? err.message : '登录失败'); }
    finally { setBusy(false); }
  };
  return (
    <Box sx={{ minHeight: '100vh', display: 'grid', placeItems: 'center', p: 2, bgcolor: 'background.default' }}>
      <Stack spacing={1.5} sx={{ width: 400, maxWidth: '100%' }}>
        <Paper elevation={0} sx={{ width: '100%', p: 4, border: '1px solid', borderColor: 'divider' }}>
          <Typography variant="h4" sx={{ fontWeight: 700, letterSpacing: -0.5 }}>AIM</Typography>
          <Typography color="text.secondary" sx={{ mt: 0.5, mb: 3 }}>安全、独立的即时通讯客户端</Typography>
          {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
          <Box component="form" onSubmit={submit}>
            <Stack spacing={2}>
              <TextField label="用户 ID" value={userID} onChange={(e) => setUserID(e.target.value)} required autoFocus helperText="由字母、数字、下划线或点组成" />
              <Button type="submit" variant="contained" size="large" disabled={busy || !userID.trim()}>{busy ? <CircularProgress size={22} color="inherit" /> : '登录'}</Button>
            </Stack>
          </Box>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 3 }}>还没有账号？<Link to="/register">注册 AIM 账号</Link></Typography>
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 2 }}>登录由 Token Broker 使用服务端 admin 凭据签发真实 AIM 用户 token，浏览器不会接触 admin secret。</Typography>
        </Paper>
        <ConnectionSettings />
      </Stack>
    </Box>
  );
}
