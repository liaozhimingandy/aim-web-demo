import { useEffect, useState } from 'react';
import {
  AppBar, Avatar, Box, Divider, Drawer, IconButton, List, ListItemButton, ListItemIcon, ListItemText,
  Menu, MenuItem, Snackbar, Toolbar, Tooltip, Typography, useMediaQuery, useTheme, Alert, Badge, Button,
} from '@mui/material';
import { ChatBubbleOutlined, GroupOutlined, PeopleOutlined, PersonOutlined, SettingsOutlined, DarkModeOutlined, LightModeOutlined, Menu as MenuIcon, Logout, BugReport, Wifi, WifiOff } from '@mui/icons-material';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { aimClient, AIM_TRANSPORT_LABEL } from '../../services/aim/client';
import { useAuthStore } from '../../stores/auth';
import { useRuntimeStore } from '../../stores/runtime';
import { useUiStore } from '../../stores/ui';
import { ENABLE_DEVTOOLS } from '../../config';
import { CallProvider } from '../../features/calls/CallProvider';

const nav = [
  { label: '消息', path: '/app/conversations', icon: <ChatBubbleOutlined /> },
  { label: '好友', path: '/app/contacts', icon: <PeopleOutlined /> },
  { label: '群组', path: '/app/groups', icon: <GroupOutlined /> },
  { label: '个人资料', path: '/app/profile', icon: <PersonOutlined /> },
  { label: '设置', path: '/app/settings', icon: <SettingsOutlined /> },
];
const width = 232;

export function AppShell() {
  const theme = useTheme();
  const mobile = useMediaQuery(theme.breakpoints.down('md'));
  const navigate = useNavigate();
  const location = useLocation();
  const user = useAuthStore((s) => s.user);
  const ready = useAuthStore((s) => s.ready);
  const connection = useRuntimeStore((s) => s.connection);
  const setConnection = useRuntimeStore((s) => s.setConnection);
  const setDiagnostics = useRuntimeStore((s) => s.setDiagnostics);
  const { themeMode, toggleTheme } = useUiStore();
  const [drawer, setDrawer] = useState(false);
  const [anchor, setAnchor] = useState<null | HTMLElement>(null);
  const [toast, setToast] = useState('');

  useEffect(() => {
    const offConn = aimClient.subscribeEvents('connection', (state) => { setConnection(state); setDiagnostics({ lastHeartbeatAt: aimClient.lastHeartbeatAt, lastError: aimClient.lastError }); });
    const offBeat = aimClient.subscribeEvents('heartbeat', (at) => { setDiagnostics({ lastHeartbeatAt: at }); });
    const offErr = aimClient.subscribeEvents('error', (message) => { setToast(message); setDiagnostics({ lastError: message }); });
    // 被踢下线时只清本地会话：token 本身仍可能有效，调用 logout 会把服务端 token 一并作废，导致再用同一 token 登录报 1507
    const offKick = aimClient.subscribeEvents('kick', (message) => { setToast(message); aimClient.clearSession(); navigate('/login'); });
    return () => { offConn(); offBeat(); offErr(); offKick(); };
  }, [navigate, setConnection, setDiagnostics]);

  useEffect(() => {
    if (mobile) setDrawer(false);
  }, [location.pathname, mobile]);

  useEffect(() => { if (ready && !user) navigate('/login'); }, [ready, user, navigate]);
  if (!ready) return null;
  if (!user) return null;
  const connected = connection === 'connected';
  const content = (
    <>
      <Toolbar sx={{ px: 2 }}>
        <Typography variant="h6" sx={{ fontWeight: 800, letterSpacing: -0.5, flexGrow: 1 }}>AIM</Typography>
        <Tooltip title={themeMode === 'light' ? '深色模式' : '浅色模式'}><IconButton onClick={toggleTheme}>{themeMode === 'light' ? <DarkModeOutlined /> : <LightModeOutlined />}</IconButton></Tooltip>
      </Toolbar>
      <Divider />
      <List dense sx={{ px: 1, py: 1.5 }}>
        {nav.map((item) => (
          <ListItemButton key={item.path} selected={location.pathname === item.path} onClick={() => navigate(item.path)} sx={{ borderRadius: 2, mb: 0.5 }}>
            <ListItemIcon sx={{ minWidth: 38 }}>{item.icon}</ListItemIcon><ListItemText primary={item.label} />
          </ListItemButton>
        ))}
        {ENABLE_DEVTOOLS && <><Divider sx={{ my: 1 }} /><ListItemButton selected={location.pathname === '/dev-tools'} onClick={() => navigate('/dev-tools')} sx={{ borderRadius: 2 }}><ListItemIcon sx={{ minWidth: 38 }}><BugReport /></ListItemIcon><ListItemText primary="测试控制台" /></ListItemButton></>}
      </List>
      <Box sx={{ flexGrow: 1 }} />
      <Divider />
      <Box sx={{ p: 1.5 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1 }}>
          <Badge color={connected ? 'success' : connection === 'reconnecting' ? 'warning' : 'error'} variant="dot" overlap="circular"><Avatar src={user.faceURL} sx={{ width: 34, height: 34 }}>{user.nickname?.slice(0, 1)}</Avatar></Badge>
          <Box sx={{ minWidth: 0, flexGrow: 1 }}><Typography variant="body2" style={{ fontWeight: 600 }} noWrap>{user.nickname}</Typography><Typography variant="caption" color="text.secondary" noWrap>{connected ? '在线' : connection === 'reconnecting' ? '重连中' : '离线'}</Typography></Box>
          <Tooltip title="账号菜单"><IconButton size="small" onClick={(e) => setAnchor(e.currentTarget)}><SettingsOutlined fontSize="small" /></IconButton></Tooltip>
        </Box>
        <Button fullWidth size="small" startIcon={connected ? <Wifi /> : <WifiOff />} color={connected ? 'success' : 'inherit'} onClick={() => navigate('/dev-tools')} sx={{ justifyContent: 'flex-start' }}>{connection}</Button>
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.75, textAlign: 'center' }}>内核：{AIM_TRANSPORT_LABEL}</Typography>
      </Box>
      <Menu anchorEl={anchor} open={Boolean(anchor)} onClose={() => setAnchor(null)}>
        <MenuItem onClick={() => { setAnchor(null); navigate('/app/profile'); }}>个人资料</MenuItem>
        <MenuItem onClick={async () => { setAnchor(null); await aimClient.logout(); navigate('/login'); }}><ListItemIcon><Logout fontSize="small" /></ListItemIcon>退出登录</MenuItem>
      </Menu>
    </>
  );
  return (
    <Box sx={{ display: 'flex', minHeight: '100vh', bgcolor: 'background.default' }}>
      {mobile ? <AppBar position="fixed" color="inherit" elevation={0} sx={{ borderBottom: '1px solid', borderColor: 'divider' }}><Toolbar><IconButton edge="start" onClick={() => setDrawer(true)}><MenuIcon /></IconButton><Typography style={{ fontWeight: 700 }} sx={{ flexGrow: 1 }}>AIM</Typography></Toolbar></AppBar> : null}
      <Drawer variant={mobile ? 'temporary' : 'permanent'} open={mobile ? drawer : true} onClose={() => setDrawer(false)} sx={{ width, flexShrink: 0, '& .MuiDrawer-paper': { width, boxSizing: 'border-box', borderRight: '1px solid', borderColor: 'divider' } }}>{content}</Drawer>
      <Box component="main" sx={{ flexGrow: 1, minWidth: 0, pt: mobile ? 7 : 0 }}><CallProvider><Outlet /></CallProvider></Box>
      <Snackbar open={Boolean(toast)} autoHideDuration={5000} onClose={() => setToast('')} anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}><Alert severity="warning" onClose={() => setToast('')}>{toast}</Alert></Snackbar>
    </Box>
  );
}
