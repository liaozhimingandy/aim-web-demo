import { useEffect, useState } from 'react';
import {
  Alert, Box, Button, Divider, FormControl, FormControlLabel, FormLabel, List, ListItem,
  ListItemText, Paper, Radio, RadioGroup, Snackbar, Switch, Typography,
} from '@mui/material';
import { useNavigate } from 'react-router-dom';
import { aimClient } from '../../services/aim/client';
import { useUiStore } from '../../stores/ui';
import { APP_NAME, APP_VERSION, AIM_ENV, ENABLE_DEVTOOLS } from '../../config';

const POLICY_OPTIONS = [
  { value: 2, label: '所有人', desc: '任何人（含非好友）都能直接给我发消息' },
  { value: 1, label: '允许陌生人消息请求（推荐）', desc: '陌生人首次发消息进入“消息请求”，连续发送受限，我可以接受/拒绝/屏蔽' },
  { value: 0, label: '仅好友', desc: '非好友无法给我发消息，直接被服务端拒绝' },
];

export function SettingsPage() {
  const { themeMode, toggleTheme } = useUiStore();
  const navigate = useNavigate();
  const [policy, setPolicy] = useState<number | null>(null);
  const [policyBusy, setPolicyBusy] = useState(false);
  const [policyError, setPolicyError] = useState('');
  const [toast, setToast] = useState('');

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

  return (
    <Box sx={{ maxWidth: 760, mx: 'auto', p: { xs: 2, md: 4 } }}>
      <Typography variant="h5" style={{ fontWeight: 700 }} sx={{ mb: 3 }}>设置</Typography>

      <Paper elevation={0} sx={{ p: 2.5, border: '1px solid', borderColor: 'divider' }}>
        <Typography style={{ fontWeight: 600 }}>隐私与安全 · 消息权限</Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5, mb: 1.5 }}>
          控制非好友能否给我发消息；权限由服务端强制执行，HTTP 与 WebSocket 都会拦截。
        </Typography>
        {policyError && <Alert severity="error" sx={{ mb: 1.5 }}>{policyError}</Alert>}
        <FormControl disabled={policy === null || policyBusy}>
          <FormLabel>谁可以给我发消息</FormLabel>
          <RadioGroup value={policy ?? 1} onChange={(e) => setPolicy(Number(e.target.value))}>
            {POLICY_OPTIONS.map((option) => (
              <FormControlLabel
                key={option.value}
                value={option.value}
                control={<Radio size="small" />}
                label={(
                  <Box>
                    <Typography variant="body2">{option.label}</Typography>
                    <Typography variant="caption" color="text.secondary">{option.desc}</Typography>
                  </Box>
                )}
              />
            ))}
          </RadioGroup>
        </FormControl>
        <Button variant="contained" sx={{ mt: 1 }} disabled={policy === null || policyBusy} onClick={savePolicy}>
          {policyBusy ? '保存中...' : '保存消息权限'}
        </Button>
      </Paper>

      <Paper elevation={0} sx={{ border: '1px solid', borderColor: 'divider', mt: 2 }}>
        <List>
          <ListItem><ListItemText primary="深色模式" secondary="切换浅色 / 深色主题" /><Switch checked={themeMode === 'dark'} onChange={toggleTheme} /></ListItem>
          <Divider component="li" />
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
      <Paper elevation={0} sx={{ p: 2.5, mt: 2, border: '1px solid', borderColor: 'divider' }}>
        <Typography style={{ fontWeight: 600 }}>安全说明</Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>登录 token 由服务端 Token Broker 签发，浏览器不持有 admin secret；Token 只保存在本地会话，不写入日志。</Typography>
        <Button sx={{ mt: 2 }} color="error" variant="outlined" onClick={() => aimClient.logout().then(() => navigate('/login'))}>退出登录</Button>
      </Paper>
      <Snackbar open={Boolean(toast)} autoHideDuration={2500} onClose={() => setToast('')} message={toast} />
    </Box>
  );
}
