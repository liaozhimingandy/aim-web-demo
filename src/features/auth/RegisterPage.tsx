import { useState } from 'react';
import { Alert, Box, Button, CircularProgress, Paper, Stack, TextField, Typography } from '@mui/material';
import { Link, useNavigate } from 'react-router-dom';
import { aimClient } from '../../services/aim/client';
import { useAuthStore } from '../../stores/auth';
import { ConnectionSettings } from './ConnectionSettings';
import { APP_NAME, IS_DEV_TEST_ENV } from '../../config';

export function RegisterPage() {
  const navigate = useNavigate();
  const setUser = useAuthStore((s) => s.setUser);
  const [form, setForm] = useState({ userID: '', nickname: '', faceURL: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setError('');
    try { setUser(await aimClient.register(form.userID.trim(), form.nickname.trim() || form.userID.trim(), form.faceURL.trim())); navigate('/app/conversations'); }
    catch (err) { setError(err instanceof Error ? err.message : '注册失败'); }
    finally { setBusy(false); }
  };
  return (
    <Box sx={{ minHeight: '100vh', display: 'grid', placeItems: 'center', p: 2, bgcolor: 'background.default' }}>
      <Stack spacing={1.5} sx={{ width: 440, maxWidth: '100%' }}>
        <Paper elevation={0} sx={{ width: '100%', p: 4, border: '1px solid', borderColor: 'divider' }}>
          <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', mb: 2 }}>
            <Box component="img" src={`${import.meta.env.BASE_URL}favicon.png`} alt={APP_NAME} sx={{ width: 40, height: 40, borderRadius: 2 }} />
            <Box>
              <Typography variant="h5" style={{ fontWeight: 700 }}>创建 {APP_NAME} 账号</Typography>
              <Typography color="text.secondary" variant="body2">注册后自动登录并同步消息</Typography>
            </Box>
          </Stack>
          {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
          <Box component="form" onSubmit={submit}>
            <Stack spacing={2}>
              <TextField label="用户 ID" value={form.userID} onChange={(e) => setForm({ ...form, userID: e.target.value })} required />
              <TextField label="昵称" value={form.nickname} onChange={(e) => setForm({ ...form, nickname: e.target.value })} required />
              <TextField label="头像 URL（可选）" value={form.faceURL} onChange={(e) => setForm({ ...form, faceURL: e.target.value })} />
              <Button type="submit" variant="contained" size="large" disabled={busy}>{busy ? <CircularProgress size={22} color="inherit" /> : '注册并登录'}</Button>
            </Stack>
          </Box>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 3 }}>已有账号？<Link to="/login">返回登录</Link></Typography>
        </Paper>
        {IS_DEV_TEST_ENV && <ConnectionSettings />}
      </Stack>
    </Box>
  );
}
