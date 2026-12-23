import { useEffect, useRef, useState } from 'react';
import { Alert, Avatar, Box, Button, CircularProgress, Paper, Stack, TextField, Typography } from '@mui/material';
import { PhotoCameraOutlined } from '@mui/icons-material';
import { aimClient } from '../../services/aim/client';
import { useAuthStore } from '../../stores/auth';
import { useRuntimeStore } from '../../stores/runtime';
import { IS_DEV_TEST_ENV } from '../../config';

export function ProfilePage() {
  const user = useAuthStore((s) => s.user)!;
  const setUser = useAuthStore((s) => s.setUser);
  const connection = useRuntimeStore((s) => s.connection);
  const [form, setForm] = useState({ nickname: user.nickname, faceURL: user.faceURL });
  const [msg, setMsg] = useState(''); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(0);
  const fileRef = useRef<HTMLInputElement>(null);

  // 其他端更新本人资料时，SDK 事件回调同步当前页面与全局登录用户
  useEffect(() => {
    const off = aimClient.subscribeEvents('selfInfo', (next) => {
      if (!next) return;
      setUser(next);
      setForm({ nickname: next.nickname || '', faceURL: next.faceURL || '' });
    });
    return off;
  }, [setUser]);

  const save = async () => {
    setBusy(true); setMsg(''); setError('');
    try { await aimClient.updateProfile(form); setUser({ ...user, ...form }); setMsg('资料已更新'); }
    catch (e) { setError(e instanceof Error ? e.message : '更新失败'); } finally { setBusy(false); }
  };

  const uploadAvatar = async (file: File) => {
    setMsg(''); setError(''); setUploading(1);
    try {
      const result = await aimClient.uploadFile(file, setUploading);
      const uploadedUrl = result.url;
      setForm((prev) => ({ ...prev, faceURL: uploadedUrl }));
      await aimClient.updateProfile({ ...form, faceURL: uploadedUrl });
      setUser({ ...user, ...form, faceURL: uploadedUrl });
      setMsg('头像已上传并保存');
    } catch (e) { setError(e instanceof Error ? e.message : '头像上传失败'); }
    finally { setUploading(0); if (fileRef.current) fileRef.current.value = ''; }
  };

  return (
    <Box sx={{ maxWidth: 720, mx: 'auto', p: { xs: 2, md: 4 } }}>
      <Typography variant="h5" style={{ fontWeight: 700 }} sx={{ mb: 3 }}>个人资料</Typography>
      <Paper elevation={0} sx={{ p: 3, border: '1px solid', borderColor: 'divider' }}>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={3} sx={{ alignItems: { sm: 'center' } }}>
          <Box sx={{ textAlign: 'center' }}>
            <Box sx={{ position: 'relative', display: 'inline-block' }}>
              <Avatar src={form.faceURL} sx={{ width: 92, height: 92, fontSize: 34 }}>{form.nickname?.slice(0, 1)}</Avatar>
              <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void uploadAvatar(f); }} />
              <Button size="small" variant="contained" onClick={() => fileRef.current?.click()} disabled={uploading > 0}
                sx={{ position: 'absolute', bottom: -6, left: '50%', transform: 'translateX(-50%)', minWidth: 0, px: 1.25, borderRadius: 99 }}
                startIcon={uploading > 0 ? <CircularProgress size={12} color="inherit" /> : <PhotoCameraOutlined sx={{ fontSize: 16 }} />}>
                {uploading > 0 ? `${uploading}%` : '更换头像'}
              </Button>
            </Box>
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 2 }}>支持 JPG / PNG / GIF / WebP</Typography>
          </Box>
          <Stack spacing={2} sx={{ flexGrow: 1 }}>
            <TextField label="用户 ID" value={user.userID} disabled />
            <TextField label="昵称" value={form.nickname} onChange={(e) => setForm({ ...form, nickname: e.target.value })} />
            <TextField label="头像 URL" value={form.faceURL} onChange={(e) => setForm({ ...form, faceURL: e.target.value })} helperText="也可以直接粘贴图片 URL" />
            {msg && <Alert severity="success">{msg}</Alert>}{error && <Alert severity="error">{error}</Alert>}
            <Box><Button variant="contained" onClick={() => void save()} disabled={busy}>{busy ? '保存中...' : '保存资料'}</Button></Box>
          </Stack>
        </Stack>
      </Paper>
      <Paper elevation={0} sx={{ p: 3, mt: 2, border: '1px solid', borderColor: 'divider' }}>
        <Typography style={{ fontWeight: 600 }} sx={{ mb: 1.5 }}>账号与设备信息</Typography>
        <Stack spacing={1}>
          <Row k="连接状态" v={connection} />
          <Row k="当前设备" v={`${navigator.platform || '未知平台'} · ${navigator.userAgent.includes('Edg') ? 'Edge' : navigator.userAgent.includes('Chrome') ? 'Chrome' : navigator.userAgent.includes('Firefox') ? 'Firefox' : '浏览器'}`} />
          <Row k="界面语言" v={navigator.language} />
          <Row k="屏幕" v={`${window.screen.width} × ${window.screen.height}`} />
          <Row k="登录方式" v="Token（Web 平台 platformID=5）" />
          {IS_DEV_TEST_ENV && (
            <>
              <Row k="Gateway" v={aimClient.gatewayURL} />
              <Row k="API" v={aimClient.apiURL || '同源代理'} />
            </>
          )}
        </Stack>
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 2 }}>身份认证与账户安全由 AIM / Logto 账户中心负责，Web 客户端不保存密码或实现独立认证体系。</Typography>
      </Paper>
    </Box>
  );
}
function Row({ k, v }: { k: string; v: string }) { return <Stack direction="row" spacing={2}><Typography variant="body2" color="text.secondary" sx={{ width: 100, flexShrink: 0 }}>{k}</Typography><Typography variant="body2" sx={{ wordBreak: 'break-all' }}>{v}</Typography></Stack>; }

