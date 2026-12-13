import { useState } from 'react';
import { Alert, Avatar, Box, Button, Paper, Stack, TextField, Typography } from '@mui/material';
import { aimClient } from '../../services/aim-client/AIMClient';
import { useAuthStore } from '../../stores/auth';
import { useRuntimeStore } from '../../stores/runtime';

export function ProfilePage() {
  const user = useAuthStore((s) => s.user)!;
  const setUser = useAuthStore((s) => s.setUser);
  const connection = useRuntimeStore((s) => s.connection);
  const [form, setForm] = useState({ nickname: user.nickname, faceURL: user.faceURL });
  const [msg, setMsg] = useState(''); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true); setMsg(''); setError('');
    try { await aimClient.updateProfile(form); setUser({ ...user, ...form }); setMsg('资料已更新'); }
    catch (e) { setError(e instanceof Error ? e.message : '更新失败'); } finally { setBusy(false); }
  };
  return (
    <Box sx={{ maxWidth: 720, mx: 'auto', p: { xs: 2, md: 4 } }}>
      <Typography variant="h5" style={{ fontWeight: 700 }} sx={{ mb: 3 }}>个人资料</Typography>
      <Paper elevation={0} sx={{ p: 3, border: '1px solid', borderColor: 'divider' }}>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={3} sx={{ alignItems: { sm: 'center' } }}>
          <Avatar src={form.faceURL} sx={{ width: 88, height: 88, fontSize: 34 }}>{form.nickname?.slice(0, 1)}</Avatar>
          <Stack spacing={2} sx={{ flexGrow: 1 }}>
            <TextField label="用户 ID" value={user.userID} disabled />
            <TextField label="昵称" value={form.nickname} onChange={(e) => setForm({ ...form, nickname: e.target.value })} />
            <TextField label="头像 URL" value={form.faceURL} onChange={(e) => setForm({ ...form, faceURL: e.target.value })} />
            {msg && <Alert severity="success">{msg}</Alert>}{error && <Alert severity="error">{error}</Alert>}
            <Box><Button variant="contained" onClick={save} disabled={busy}>保存资料</Button></Box>
          </Stack>
        </Stack>
      </Paper>
      <Paper elevation={0} sx={{ p: 3, mt: 2, border: '1px solid', borderColor: 'divider' }}>
        <Typography style={{ fontWeight: 600 }} sx={{ mb: 1.5 }}>客户端运行状态</Typography>
        <Stack spacing={1}><Row k="连接状态" v={connection} /><Row k="平台" v="Web / platformID=5" /><Row k="Gateway" v={aimClient.gatewayURL} /><Row k="API" v={aimClient.apiURL || '同源代理'} /></Stack>
      </Paper>
    </Box>
  );
}
function Row({ k, v }: { k: string; v: string }) { return <Stack direction="row" spacing={2}><Typography variant="body2" color="text.secondary" sx={{ width: 100 }}>{k}</Typography><Typography variant="body2" sx={{ wordBreak: 'break-all' }}>{v}</Typography></Stack>; }
