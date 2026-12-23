import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert, AppBar, Avatar, Badge, Box, CircularProgress, Divider, Drawer, IconButton, List, ListItemButton, ListItemIcon,
  ListItemText, Snackbar, Toolbar, Tooltip, Typography, useMediaQuery, useTheme,
} from '@mui/material';
import { ChatBubbleOutlined, ContactsOutlined, SettingsOutlined, Menu as MenuIcon, Logout } from '@mui/icons-material';
import { Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { aimClient } from '../../services/aim/client';
import { clearQrCredentials } from '../../services/auth/qrLogin';
import { useAuthStore } from '../../stores/auth';
import { useRuntimeStore } from '../../stores/runtime';
import { useUiStore } from '../../stores/ui';
import { APP_NAME } from '../../config';
import { conversationPreview } from '../../utils/messagePreview';
import { directConversationID, groupConversationID } from '../../utils/conversation';
import { decodeMessageText } from '../../services/aim-client/protocol';
import { clearAllDrafts } from '../../utils/drafts';
import { soundPlayer } from '../../services/soundPlayer';
import { showSystemNotification } from '../../services/systemNotify';

const nav = [
  { label: '消息', path: '/app/conversations', icon: <ChatBubbleOutlined /> },
  { label: '通讯录', path: '/app/contacts', icon: <ContactsOutlined /> },
  { label: '设置', path: '/app/settings', icon: <SettingsOutlined /> },
];
const width = 232;
const brandIcon = `${import.meta.env.BASE_URL}favicon.png`;

export function AppShell() {
  const theme = useTheme();
  const mobile = useMediaQuery(theme.breakpoints.down('md'));
  const navigate = useNavigate();
  const location = useLocation();
  const user = useAuthStore((s) => s.user);
  const setUser = useAuthStore((s) => s.setUser);
  const ready = useAuthStore((s) => s.ready);
  const connection = useRuntimeStore((s) => s.connection);
  const setConnection = useRuntimeStore((s) => s.setConnection);
  const setDiagnostics = useRuntimeStore((s) => s.setDiagnostics);
  const totalUnread = useRuntimeStore((s) => s.totalUnread);
  const setTotalUnread = useRuntimeStore((s) => s.setTotalUnread);
  const [drawer, setDrawer] = useState(false);
  const [toast, setToast] = useState('');
  const notifiedRef = useRef<Set<string>>(new Set());

  // 提前初始化提示音播放器：在任意点击/按键手势时解锁浏览器自动播放限制
  useEffect(() => {
    soundPlayer.init();
    return () => { soundPlayer.dispose(); };
  }, []);

  const refreshUnread = useCallback(async () => {
    try {
      const conversations = await aimClient.getConversations();
      const sum = conversations.reduce((acc, c) => acc + (c.recvMsgOpt === 2 ? 0 : c.unreadCount || 0), 0);
      setTotalUnread(sum);
    } catch {
      const fromSdk = await aimClient.getTotalUnread().catch(() => 0);
      setTotalUnread(fromSdk);
    }
  }, [setTotalUnread]);

  useEffect(() => {
    if (!user) return undefined;
    void refreshUnread();
    const goLogin = (message: string) => {
      sessionStorage.setItem('aim.loginNotice', message || '登录已过期，请重新登录');
      aimClient.clearSession();
      clearQrCredentials();
      setUser(null);
      navigate('/login', { replace: true });
    };
    const offConn = aimClient.subscribeEvents('connection', (state) => {
      setConnection(state);
      setDiagnostics({ lastHeartbeatAt: aimClient.lastHeartbeatAt, lastError: aimClient.lastError });
      if (state === 'connected') void refreshUnread();
    });
    const offBeat = aimClient.subscribeEvents('heartbeat', (at) => { setDiagnostics({ lastHeartbeatAt: at }); });
    const offErr = aimClient.subscribeEvents('error', (message) => { setToast(message); setDiagnostics({ lastError: message }); });
    const offKick = aimClient.subscribeEvents('kick', (message) => { setToast(message); goLogin(message || '账号已在其他窗口或设备登录，请重新登录'); });
    const offSessionExpired = aimClient.subscribeEvents('sessionExpired', (message) => { setToast(message); goLogin(message); });
    const offTotalUnread = aimClient.subscribeEvents('totalUnread', setTotalUnread);
    const offSelfInfo = aimClient.subscribeEvents('selfInfo', (next) => { if (next) setUser(next); });
    const offMessage = aimClient.subscribeEvents('message', (message) => {
      void handleIncomingNotification(message);
    });
    // 多标签页同步：任一标签退出登录清空 aim.session 后，其余标签立即清理运行时状态并回到登录页
    const onStorage = (e: StorageEvent) => {
      if (e.key === 'aim.session' && !e.newValue) {
        aimClient.clearSession();
        setUser(null);
        navigate('/login', { replace: true });
      }
    };
    window.addEventListener('storage', onStorage);
    return () => {
      offConn(); offBeat(); offErr(); offKick(); offSessionExpired(); offTotalUnread(); offSelfInfo(); offMessage();
      window.removeEventListener('storage', onStorage);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navigate, setConnection, setDiagnostics, refreshUnread, setTotalUnread, setUser, user]);

  useEffect(() => {
    document.title = totalUnread > 0 ? `(${totalUnread}) ${APP_NAME}` : APP_NAME;
  }, [totalUnread]);

  useEffect(() => {
    if (mobile) setDrawer(false);
  }, [location.pathname, mobile]);

  useEffect(() => { if (ready && !user) navigate('/login', { replace: true }); }, [ready, user, navigate]);
  if (!ready) {
    return (
      <Box sx={{ minHeight: '100vh', display: 'grid', placeItems: 'center', bgcolor: 'background.default' }}>
        <CircularProgress size={28} />
      </Box>
    );
  }
  if (!user) return <Navigate to="/login" replace />;
  const connected = connection === 'connected';

  const handleIncomingNotification = async (message: { clientMsgID?: string; sendID: string; groupID?: string; recvID?: string; sendTime?: number; contentType: number; content: string; senderNickname?: string }) => {
    if (message.sendID === user.userID) return;
    // 同一消息重投/离线补偿只提醒一次；重连后补发的陈旧历史消息不再弹通知
    const dedupeKey = message.clientMsgID || `${message.sendID}-${message.sendTime}-${message.contentType}`;
    if (notifiedRef.current.has(dedupeKey)) return;
    if (message.sendTime && Date.now() - message.sendTime > 5 * 60 * 1000) return;
    notifiedRef.current.add(dedupeKey);
    if (notifiedRef.current.size > 300) {
      const oldest = notifiedRef.current.values().next().value;
      if (oldest) notifiedRef.current.delete(oldest);
    }
    const cid = message.groupID ? groupConversationID(message.groupID) : directConversationID(message.sendID, message.recvID || user.userID);
    const current = new URLSearchParams(window.location.search).get('c');
    const activeNow = current === cid && document.hasFocus() && !document.hidden;
    if (activeNow) return;
    const prefs = useUiStore.getState();
    const conversations = await aimClient.getConversations().catch(() => []);
    const conv = conversations.find((item) => item.conversationID === cid);
    if (conv?.recvMsgOpt === 2) return;
    if (prefs.soundEnabled) void soundPlayer.playMessage();
    if (prefs.notifyEnabled) {
      const body = prefs.notifyPreview
        ? (conversationPreview(message.contentType, decodeMessageText(message.content), user.userID) || '你收到一条新消息')
        : '你收到一条新消息';
      const title = prefs.notifyPreview
        ? (conv?.displayName || message.senderNickname || message.sendID)
        : APP_NAME;
      // 页面隐藏/失焦或其它会话收到消息时，通过浏览器系统通知提醒；点击通知聚焦窗口并跳转到该会话
      showSystemNotification({
        title,
        body,
        tag: cid,
        silent: prefs.soundEnabled,
        onClick: () => navigate(`/app/conversations?c=${encodeURIComponent(cid)}`),
      });
    }
  };

  const logout = async () => {
    clearAllDrafts();
    await aimClient.logout();
    clearQrCredentials();
    navigate('/login');
  };

  const content = (
    <>
      <Toolbar sx={{ px: 2 }}>
        <Box component="img" src={brandIcon} alt="AIM" sx={{ width: 28, height: 28, borderRadius: 1.5, mr: 1 }} />
        <Typography variant="h6" sx={{ fontWeight: 800, letterSpacing: -0.5, flexGrow: 1 }}>{APP_NAME}</Typography>
      </Toolbar>
      <Divider />
      <List dense sx={{ px: 1, py: 1.5 }}>
        {nav.map((item) => (
          <ListItemButton key={item.path} selected={location.pathname === item.path} onClick={() => navigate(item.path)} sx={{ borderRadius: 2, mb: 0.5 }}>
            <ListItemIcon sx={{ minWidth: 38 }}>
              {item.path === '/app/conversations' && totalUnread > 0 ? <Badge badgeContent={totalUnread} color="error" max={99}>{item.icon}</Badge> : item.icon}
            </ListItemIcon>
            <ListItemText primary={item.label} slotProps={{ primary: { sx: { fontWeight: location.pathname === item.path ? 650 : 500 } } }} />
          </ListItemButton>
        ))}
      </List>
      <Box sx={{ flexGrow: 1 }} />
      <Divider />
      <Box sx={{ p: 1.5, display: 'flex', alignItems: 'center', gap: 1 }}>
        <Badge color={connected ? 'success' : connection === 'reconnecting' ? 'warning' : 'error'} variant="dot" overlap="circular">
          <Avatar src={user.faceURL} sx={{ width: 34, height: 34 }}>{user.nickname?.slice(0, 1)}</Avatar>
        </Badge>
        <Box sx={{ minWidth: 0, flexGrow: 1 }}>
          <Typography variant="body2" style={{ fontWeight: 600 }} noWrap>{user.nickname}</Typography>
          <Typography variant="caption" color="text.secondary" noWrap>{connected ? '在线' : connection === 'reconnecting' ? '重连中' : '离线'}</Typography>
        </Box>
        <Tooltip title="退出登录"><IconButton size="small" aria-label="退出登录" onClick={() => void logout()}><Logout fontSize="small" /></IconButton></Tooltip>
      </Box>
    </>
  );

  return (
    <Box sx={{ display: 'flex', minHeight: '100vh', bgcolor: 'background.default' }}>
      {mobile ? (
        <AppBar position="fixed" color="inherit" elevation={0} sx={{ borderBottom: '1px solid', borderColor: 'divider' }}>
          <Toolbar>
            <IconButton edge="start" aria-label="打开导航菜单" onClick={() => setDrawer(true)}><MenuIcon /></IconButton>
            <Box component="img" src={brandIcon} alt="AIM" sx={{ width: 26, height: 26, borderRadius: 1.5, mr: 1 }} />
            <Typography style={{ fontWeight: 700 }} sx={{ flexGrow: 1 }}>{APP_NAME}{totalUnread > 0 ? `（${totalUnread}）` : ''}</Typography>
          </Toolbar>
        </AppBar>
      ) : null}
      <Drawer variant={mobile ? 'temporary' : 'permanent'} open={mobile ? drawer : true} onClose={() => setDrawer(false)} sx={{ width, flexShrink: 0, '& .MuiDrawer-paper': { width, boxSizing: 'border-box', borderRight: '1px solid', borderColor: 'divider' } }}>{content}</Drawer>
      <Box component="main" sx={{ flexGrow: 1, minWidth: 0, pt: mobile ? 7 : 0 }}><Outlet /></Box>
      <Snackbar open={Boolean(toast)} autoHideDuration={5000} onClose={() => setToast('')} anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}><Alert severity="warning" onClose={() => setToast('')}>{toast}</Alert></Snackbar>
    </Box>
  );
}
