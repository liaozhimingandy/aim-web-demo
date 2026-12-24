import { useEffect, useRef, useState } from 'react';
import { Alert, Avatar, Box, Button, CircularProgress, Paper, Stack, TextField, Typography } from '@mui/material';
import { PhotoCameraOutlined } from '@mui/icons-material';
import { aimClient } from '../../services/aim/client';
import { useAuthStore } from '../../stores/auth';
import { useRuntimeStore } from '../../stores/runtime';
import { IS_DEV_TEST_ENV } from '../../config';

/** 与服务端 username 包一致的输入格式（仅用于输入时的即时提示）。 */
const USERNAME_PATTERN = /^[A-Za-z][A-Za-z0-9_]{2,31}$/;

export function ProfilePage() {
  const user = useAuthStore((s) => s.user)!;
  const setUser = useAuthStore((s) => s.setUser);
  const connection = useRuntimeStore((s) => s.connection);
  const [form, setForm] = useState({ nickname: user.nickname, faceURL: user.faceURL });
  const [msg, setMsg] = useState(''); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(0);
  const fileRef = useRef<HTMLInputElement>(null);
  // 用户名（user_name）：可空、全局唯一、大小写不敏感；与昵称完全分开
  const [userName, setUserNameValue] = useState('');
  const [userNameDraft, setUserNameDraft] = useState('');
  const [userNameHint, setUserNameHint] = useState<{ text: string; ok: boolean } | null>(null);
  const [userNameBusy, setUserNameBusy] = useState(false);

  // 进入页面先读自己的用户名（空串表示未设置，这是正常状态）
  useEffect(() => {
    let alive = true;
    void aimClient.getUserName()
      .then((state) => {
        if (!alive) return;
        setUserNameValue(state.userName);
        setUserNameDraft(state.userName);
      })
      .catch(() => { /* 未登录或网络异常时保持空状态，不阻塞页面 */ });
    return () => { alive = false; };
  }, []);

  // 其他端更新本人资料时，SDK 事件回调同步当前页面与全局登录用户
  useEffect(() => {
    const off = aimClient.subscribeEvents('selfInfo', (next) => {
      if (!next) return;
      setUser(next);
      setForm({ nickname: next.nickname || '', faceURL: next.faceURL || '' });
      setUserNameValue(next.userName || '');
      setUserNameDraft(next.userName || '');
    });
    return off;
  }, [setUser]);

  const save = async () => {
    setBusy(true); setMsg(''); setError('');
    try { await aimClient.updateProfile(form); setUser({ ...user, ...form }); setMsg('资料已更新'); }
    catch (e) { setError(e instanceof Error ? e.message : '更新失败'); } finally { setBusy(false); }
  };

  const checkUserNameDraft = async (input: string) => {
    const value = input.trim();
    setUserNameDraft(value);
    setUserNameHint(null);
    if (!value) return;
    if (!USERNAME_PATTERN.test(value)) {
      setUserNameHint({ text: '用户名需 3–32 位，字母开头，只能包含英文字母、数字与下划线', ok: false });
      return;
    }
    try {
      const result = await aimClient.checkUserName(value);
      if (result.available) setUserNameHint({ text: '用户名可用', ok: true });
      else if (result.reason === 'taken') setUserNameHint({ text: '该用户名已被占用', ok: false });
      else if (result.reason === 'reserved') setUserNameHint({ text: '该用户名为系统保留字', ok: false });
      else setUserNameHint({ text: '用户名格式不正确', ok: false });
    } catch (e) {
      setUserNameHint({ text: e instanceof Error ? e.message : '用户名检查失败', ok: false });
    }
  };

  const saveUserName = async (value: string) => {
    setUserNameBusy(true); setMsg(''); setError('');
    try {
      const saved = await aimClient.setUserName(value.trim());
      setUserNameValue(saved.userName);
      setUserNameDraft(saved.userName);
      setUserNameHint(saved.userName ? { text: '用户名已保存', ok: true } : null);
      setUser({ ...user, userName: saved.userName });
      setMsg(saved.userName ? `用户名已更新为 @${saved.userName}` : '已清除用户名');
    } catch (e) {
      // 失败时服务端不落库，原用户名保持不变
      setError(e instanceof Error ? e.message : '用户名保存失败');
      try {
        const state = await aimClient.getUserName();
        setUserNameValue(state.userName);
        setUserNameDraft(state.userName);
      } catch { /* 忽略回读失败 */ }
    } finally { setUserNameBusy(false); }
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
        <Typography style={{ fontWeight: 600 }} sx={{ mb: 1 }}>用户名</Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
          {userName ? `当前用户名：@${userName}` : '当前未设置用户名（不影响登录、聊天与好友功能）'}
        </Typography>
        <Stack spacing={1.5}>
          <TextField
            label="用户名"
            value={userNameDraft}
            placeholder="例如 zhangsan"
            onChange={(e) => void checkUserNameDraft(e.target.value)}
            error={userNameHint ? !userNameHint.ok : false}
          />
          <Typography
            variant="caption"
            sx={{ mt: -0.5, color: userNameHint ? (userNameHint.ok ? 'success.main' : 'error.main') : 'text.secondary' }}
          >
            {userNameHint?.text ?? '3–32 位，字母开头，只能包含英文字母、数字与下划线；不区分大小写，全局唯一'}
          </Typography>
          <Stack direction="row" spacing={1}>
            <Button variant="contained" onClick={() => void saveUserName(userNameDraft)} disabled={userNameBusy || !userNameDraft.trim()}>
              {userNameBusy ? '保存中...' : userName ? '修改用户名' : '设置用户名'}
            </Button>
            {userName && (
              <Button color="inherit" onClick={() => void saveUserName('')} disabled={userNameBusy}>清除用户名</Button>
            )}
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

