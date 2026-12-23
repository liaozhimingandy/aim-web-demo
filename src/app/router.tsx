import { Component, lazy, Suspense, type ErrorInfo, type ReactNode } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { Box, Button, CircularProgress, Stack, Typography } from '@mui/material';
import { LoginPage } from '../features/auth/LoginPage';
import { RegisterPage } from '../features/auth/RegisterPage';
import { ENABLE_DEVTOOLS } from '../config';

// 登录页保持同步加载、首屏最小；进入应用后的页面与 RTC/聊天等重组件按路由异步加载
const AppShell = lazy(() => import('../components/layout/AppShell').then((m) => ({ default: m.AppShell })));
const ConversationsPage = lazy(() => import('../features/conversations/ConversationsPage').then((m) => ({ default: m.ConversationsPage })));
const ContactsPage = lazy(() => import('../features/contacts/ContactsPage').then((m) => ({ default: m.ContactsPage })));
const ProfilePage = lazy(() => import('../features/profile/ProfilePage').then((m) => ({ default: m.ProfilePage })));
const SettingsPage = lazy(() => import('../features/profile/SettingsPage').then((m) => ({ default: m.SettingsPage })));
const DevToolsPage = lazy(() => import('../features/devtools/DevToolsPage').then((m) => ({ default: m.DevToolsPage })));

class RouteErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[aim-web] route render failed', error, info);
  }

  render() {
    if (this.state.error) {
      return (
        <Box sx={{ minHeight: '100vh', display: 'grid', placeItems: 'center', p: 3, bgcolor: 'background.default' }}>
          <Stack spacing={1.5} sx={{ maxWidth: 420, alignItems: 'center', textAlign: 'center' }}>
            <Typography variant="h6" sx={{ fontWeight: 700 }}>页面加载出现异常</Typography>
            <Typography variant="body2" color="text.secondary">
              {this.state.error.message || '请刷新页面重试'}
            </Typography>
            <Button variant="contained" onClick={() => window.location.reload()}>刷新页面</Button>
          </Stack>
        </Box>
      );
    }
    return this.props.children;
  }
}

function RouteFallback() {
  return (
    <Box sx={{ minHeight: '60vh', display: 'grid', placeItems: 'center' }}>
      <CircularProgress size={28} />
    </Box>
  );
}

export function AppRouter() {
  return (
    <RouteErrorBoundary>
      <Suspense fallback={<RouteFallback />}>
        <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/app" element={<AppShell />}>
          <Route index element={<Navigate to="/app/conversations" replace />} />
          <Route path="conversations" element={<ConversationsPage />} />
          <Route path="contacts" element={<ContactsPage />} />
          {/* 好友与群组已合并为通讯录，旧链接自动跳转 */}
          <Route path="groups" element={<Navigate to="/app/contacts" replace />} />
          <Route path="profile" element={<ProfilePage />} />
          <Route path="settings" element={<SettingsPage />} />
        </Route>
        <Route path="/dev-tools" element={ENABLE_DEVTOOLS ? <DevToolsPage /> : <Navigate to="/app/conversations" replace />} />
        <Route path="*" element={<Navigate to="/app/conversations" replace />} />
        </Routes>
      </Suspense>
    </RouteErrorBoundary>
  );
}