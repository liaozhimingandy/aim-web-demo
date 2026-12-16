import { useEffect, useState } from 'react';
import {
  Alert, Box, Button, Chip, Divider, FormControl, FormControlLabel, FormLabel, List, ListItem,
  ListItemText, Paper, Radio, RadioGroup, Snackbar, Stack, Switch, Typography,
} from '@mui/material';
import { useNavigate } from 'react-router-dom';
import { aimClient } from '../../services/aim/client';
import { useUiStore } from '../../stores/ui';
import { APP_NAME, APP_VERSION, AIM_ENV, ENABLE_DEVTOOLS } from '../../config';
import { clearAllDrafts } from '../../utils/drafts';

const POLICY_OPTIONS = [
  { value: 2, label: '所有人', desc: '任何人（含非好友）都能直接给我发消息' },
  { value: 1, label: '允许陌生人消息请求（推荐）', desc: '陌生人首次发消息进入“消息请求”，连续发送受限，我可以接受/拒绝/屏蔽' },
  { value: 0, label: '仅好友', desc: '非好友无法给我发消息，直接被服务端拒绝' },
];

const SHORTCUTS = [
  ['Enter', '发送消息（关闭“Enter 发送”后为换行，输入法组合输入时不会误发送）'],
  ['Ctrl / Cmd + Enter', '关闭 Enter 发送后仍可用该快捷键发送'],
  ['Shift + Enter', '输入框内换行'],
  ['Esc', '关闭弹窗 / 表情面板 / 退出当前浮层'],
  ['Ctrl / Cmd + K', '打开全局搜索（会话 / 好友 / 群组 / 消息）'],
  ['Ctrl / Cmd + F', '在聊天页打开会话内搜索'],
  ['Ctrl / Cmd + Shift + M', '切换当前会话消息免打扰'],
  ['↑ / ↓ / ← / →', '在表情面板与搜索结果中导航'],
];

export function SettingsPage() {
  const themeMode = useUiStore((s) => s.themeMode);
  const setThemeMode = useUiStore((s) => s.setThemeMode);
  const notifyEnabled = useUiStore((s) => s.notifyEnabled);
  const setNotifyEnabled = useUiStore((s) => s.setNotifyEnabled);
  const soundEnabled = useUiStore((s) => s.soundEnabled);
  const setSoundEnabled = useUiStore((s) => s.setSoundEnabled);
  const notifyPreview = useUiStore((s) => s.notifyPreview);
  const setNotifyPreview = useUiStore((s) => s.setNotifyPreview);
  const enterToSend = useUiStore((s) => s.enterToSend);
  const setEnterToSend = useUiStore((s) => s.setEnterToSend);
  const showMessageTime = useUiStore((s) => s.showMessageTime);
  const setShowMessageTime = useUiStore((s) => s.setShowMessageTime);
  const showAvatars = useUiStore((s) => s.showAvatars);
  const setShowAvatars = useUiStore((s) => s.setShowAvatars);
  const navigate = useNavigate();
  const [policy, setPolicy] = useState<number | null>(null);
  const [policyBusy, setPolicyBusy] = useState(false);
  const [policyError, setPolicyError] = useState('');
  const [toast, setToast] = useState('');
  const [permission, setPermission] = useState<NotificationPermission | 'unsupported'>(() =>
    typeof Notification === 'undefined' ? 'unsupported' : Notification.permission);

  useEffect(() => {
    let alive = true;
    aimClient.getStrangerMsgPolicy()
      .then((value) => { if (alive) setPolicy(value); })
      .catch((error) => { if (alive) setPolicyError(error instanceof Error ? error.message : '读取消息权限失败'); });
    return () => { alive = false; };
  }, []);

  const savePolicy = async () => {
    if (policy === null) return;
    setPolicyBusy(true);
    setPolicyError('');
    try {
      await aimClient.setStrangerMsgPolicy(policy);
      setToast('消息权限已保存，服务端即时生效');
    } catch (error) {
      setPolicyError(error instanceof Error ? error.message : '保存消息权限失败');
    } finally {
      setPolicyBusy(false);
    }
  };

  const requestNotification = async () => {
    if (typeof Notification === 'undefined') { setToast('当前浏览器不支持桌面通知'); return; }
    try {
      const result = await Notification.requestPermission();
      setPermission(result);
      if (result === 'granted') setToast('桌面通知权限已开启');
      else if (result === 'denied') setToast('桌面通知已被拒绝，可在浏览器站点设置中重新开启');
    } catch { setToast('请求通知权限失败'); }
  };

  return (
    <Box sx={{ maxWidth: 760, mx: 'auto', p: { xs: 2, md: 4 }, pb: 8 }}>
      <Typography variant="h5" style={{ fontWeight: 700 }} sx={{ mb: 3 }}>设置</Typography>

      <Paper elevation={0} sx={{ p: 2.5, border: '1px solid', borderColor: 'divider', mb: 2 }}>
        <Typography style={{ fontWeight: 600 }}>个人资料</Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5, mb: 1.5 }}>头像、昵称与登录账号信息</Typography>
        <Button variant="outlined" onClick={() => navigate('/app/profile')}>打开个人资料</Button>
      </Paper>

      <Paper elevation={0} sx={{ p: 2.5, border: '1px solid', borderColor: 'divider', mb: 2 }}>
        <Typography style={{ fontWeight: 600 }}>外观主题</Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5, mb: 1 }}>选择浅色、深色，或自动跟随操作系统主题</Typography>
        <FormControl>
          <RadioGroup value={themeMode} onChange={(e) => setThemeMode(e.target.value as 'light' | 'dark' | 'system')}>
            <FormControlLabel value="light" control={<Radio size="small" />} label="浅色模式" />
            <FormControlLabel value="dark" control={<Radio size="small" />} label="深色模式" />
            <FormControlLabel value="system" control={<Radio size="small" />} label="跟随系统" />
          </RadioGroup>
        </FormControl>
      </Paper>

      <Paper elevation={0} sx={{ border: '1px solid', borderColor: 'divider', mb: 2 }}>
        <Box sx={{ px: 2.5, pt: 2.5 }}>
          <Typography style={{ fontWeight: 600 }}>聊天体验</Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>以下偏好保存在当前浏览器，修改后立即生效</Typography>
        </Box>
        <List>
          <ListItem>
            <ListItemText primary="Enter 发送消息" secondary={enterToSend ? '按 Enter 发送，Shift + Enter 换行' : '按 Enter 换行，Ctrl / Cmd + Enter 发送'} />
            <Switch checked={enterToSend} onChange={(e) => setEnterToSend(e.target.checked)} slotProps={{ input: { 'aria-label': 'Enter 发送消息' } }} />
          </ListItem>
          <Divider component="li" />
          <ListItem>
            <ListItemText primary="显示消息时间" secondary="在消息气泡与时间分隔条中显示发送时间" />
            <Switch checked={showMessageTime} onChange={(e) => setShowMessageTime(e.target.checked)} slotProps={{ input: { 'aria-label': '显示消息时间' } }} />
          </ListItem>
          <Divider component="li" />
          <ListItem>
            <ListItemText primary="显示对方头像" secondary="关闭后仅隐藏聊天记录中的头像，不影响通讯录和会话题头像" />
            <Switch checked={showAvatars} onChange={(e) => setShowAvatars(e.target.checked)} slotProps={{ input: { 'aria-label': '显示对方头像' } }} />
          </ListItem>
        </List>
      </Paper>

      <Paper elevation={0} sx={{ border: '1px solid', borderColor: 'divider', mb: 2 }}>
        <Box sx={{ px: 2.5, pt: 2.5 }}>
          <Typography style={{ fontWeight: 600 }}>通知与提醒</Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>页面在后台或其它会话收到新消息时提醒；免打扰会话不会弹出通知</Typography>
        </Box>
        <List>
          <ListItem>
            <ListItemText primary="桌面通知" secondary={permission === 'unsupported' ? '当前浏览器不支持 Notification' : `浏览器权限：${permission === 'granted' ? '已授权' : permission === 'denied' ? '已拒绝' : '未授权'}`} />
            {permission !== 'granted' && permission !== 'unsupported' && <Button size="small" variant="outlined" onClick={() => void requestNotification()}>开启通知权限</Button>}
            {permission === 'granted' && <Chip size="small" color="success" label="已开启" />}
          </ListItem>
          <Divider component="li" />
          <ListItem>
            <ListItemText primary="接收新消息通知" secondary="已授权桌面通知后生效" />
            <Switch checked={notifyEnabled} onChange={(e) => setNotifyEnabled(e.target.checked)} slotProps={{ input: { 'aria-label': '接收新消息通知' } }} />
          </ListItem>
          <Divider component="li" />
          <ListItem>
            <ListItemText primary="通知显示消息预览" secondary="关闭后桌面通知只显示“你有一条新消息”，不展示发送者和正文" />
            <Switch checked={notifyPreview} onChange={(e) => setNotifyPreview(e.target.checked)} slotProps={{ input: { 'aria-label': '通知显示消息预览' } }} />
          </ListItem>
          <Divider component="li" />
          <ListItem>
            <ListItemText primary="新消息提示音" secondary="收到新消息时播放轻提示音" />
            <Switch checked={soundEnabled} onChange={(e) => setSoundEnabled(e.target.checked)} slotProps={{ input: { 'aria-label': '新消息提示音' } }} />
          </ListItem>
          <Divider component="li" />
          <ListItem>
            <ListItemText primary="页面标题未读数" secondary="有未读消息时在浏览器标签页显示 (数量) AIM" />
            <Chip size="small" label="已启用" variant="outlined" />
          </ListItem>
        </List>
      </Paper>

      <Paper elevation={0} sx={{ border: '1px solid', borderColor: 'divider', mb: 2 }}>
        <Box sx={{ px: 2.5, pt: 2.5 }}>
          <Typography style={{ fontWeight: 600 }}>键盘快捷键</Typography>
        </Box>
        <List dense>
          {SHORTCUTS.map(([key, desc]) => (
            <ListItem key={key}><ListItemText primary={<Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}><Chip size="small" label={key} sx={{ fontFamily: 'monospace' }} /><span>{desc}</span></Stack>} /></ListItem>
          ))}
        </List>
      </Paper>

      <Paper elevation={0} sx={{ p: 2.5, border: '1px solid', borderColor: 'divider', mb: 2 }}>
        <Typography style={{ fontWeight: 600 }}>隐私与安全 · 消息权限</Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5, mb: 1.5 }}>控制非好友能否给我发消息；权限由服务端强制执行，HTTP 与 WebSocket 都会拦截。</Typography>
        {policyError && <Alert severity="error" sx={{ mb: 1.5 }}>{policyError}</Alert>}
        <FormControl disabled={policy === null || policyBusy}>
          <FormLabel>谁可以给我发消息</FormLabel>
          <RadioGroup value={policy ?? 1} onChange={(e) => setPolicy(Number(e.target.value))}>
            {POLICY_OPTIONS.map((option) => (
              <FormControlLabel key={option.value} value={option.value} control={<Radio size="small" />}
                label={<Box><Typography variant="body2">{option.label}</Typography><Typography variant="caption" color="text.secondary">{option.desc}</Typography></Box>} />
            ))}
          </RadioGroup>
        </FormControl>
        <Button variant="contained" sx={{ mt: 1 }} disabled={policy === null || policyBusy} onClick={() => void savePolicy()}>{policyBusy ? '保存中...' : '保存消息权限'}</Button>
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1.5 }}>好友分组/标签、个性签名等字段当前服务端未提供；浏览器本地保存项会在对应界面明确标注。字号、气泡密度与消息已读回执因缺少对应 SDK/主题能力暂未提供。</Typography>
      </Paper>

      <Paper elevation={0} sx={{ border: '1px solid', borderColor: 'divider', mb: 2 }}>
        <List>
          <ListItem><ListItemText primary="应用版本" secondary={`${APP_NAME} Web ${APP_VERSION}`} /></ListItem>
          <Divider component="li" />
          <ListItem><ListItemText primary="运行环境" secondary={AIM_ENV} /></ListItem>
          <Divider component="li" />
          <ListItem><ListItemText primary="测试控制台" secondary={ENABLE_DEVTOOLS ? '已启用 /dev-tools' : '生产环境已禁用'} /></ListItem>
          <Divider component="li" />
          <ListItem><ListItemText primary="API 地址" secondary={aimClient.apiURL || '通过 Vite 代理 /api 连接'} /></ListItem>
          <Divider component="li" />
          <ListItem><ListItemText primary="Gateway 地址" secondary={aimClient.gatewayURL} /></ListItem>
          <Divider component="li" />
          <ListItem><ListItemText primary="Token Broker" secondary={aimClient.brokerURL} /></ListItem>
          <Divider component="li" />
          <ListItem><ListItemText primary="修改连接地址" secondary="退出后在登录页打开“连接设置”修改" /></ListItem>
        </List>
      </Paper>

      <Paper elevation={0} sx={{ p: 2.5, border: '1px solid', borderColor: 'divider' }}>
        <Typography style={{ fontWeight: 600 }}>关于与账户安全</Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>登录 token 由服务端 Token Broker 签发，浏览器不持有 admin secret；Token 只保存在本地会话，不写入日志。账户密码、验证码等安全操作由 AIM / Logto 账户中心负责。</Typography>
        <Button sx={{ mt: 2 }} color="error" variant="outlined" onClick={() => { clearAllDrafts(); void aimClient.logout().then(() => navigate('/login')); }}>退出登录</Button>
      </Paper>
      <Snackbar open={Boolean(toast)} autoHideDuration={2500} onClose={() => setToast('')} message={toast} />
    </Box>
  );
}


