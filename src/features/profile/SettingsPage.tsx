import { Box, Button, Divider, List, ListItem, ListItemText, Paper, Switch, Typography } from '@mui/material';
import { useNavigate } from 'react-router-dom';
import { aimClient } from '../../services/aim-client/AIMClient';
import { useUiStore } from '../../stores/ui';
import { APP_NAME, APP_VERSION, AIM_ENV, ENABLE_DEVTOOLS } from '../../config';

export function SettingsPage() {
  const { themeMode, toggleTheme } = useUiStore();
  const navigate = useNavigate();
  return (
    <Box sx={{ maxWidth: 760, mx: 'auto', p: { xs: 2, md: 4 } }}>
      <Typography variant="h5" style={{ fontWeight: 700 }} sx={{ mb: 3 }}>设置</Typography>
      <Paper elevation={0} sx={{ border: '1px solid', borderColor: 'divider' }}>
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
    </Box>
  );
}
