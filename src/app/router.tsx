import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { Box, CircularProgress } from '@mui/material';
import { LoginPage } from '../features/auth/LoginPage';
import { RegisterPage } from '../features/auth/RegisterPage';
import { ENABLE_DEVTOOLS } from '../config';

// 登录页保持同步加载、首屏最小；进入应用后的页面与 RTC/聊天等重组件按路由异步加载
const AppShell = lazy(() => import('../components/layout/AppShell').then((m) => ({ default: m.AppShell })));
const ConversationsPage = lazy(() => import('../features/conversations/ConversationsPage').then((m) => ({ default: m.ConversationsPage })));
const ContactsPage = lazy(() => import('../features/contacts/ContactsPage').then((m) => ({ default: m.ContactsPage })));
const GroupsPage = lazy(() => import('../features/groups/GroupsPage').then((m) => ({ default: m.GroupsPage })));
const ProfilePage = lazy(() => import('../features/profile/ProfilePage').then((m) => ({ default: m.ProfilePage })));
const SettingsPage = lazy(() => import('../features/profile/SettingsPage').then((m) => ({ default: m.SettingsPage })));
const DevToolsPage = lazy(() => import('../features/devtools/DevToolsPage').then((m) => ({ default: m.DevToolsPage })));

function RouteFallback() {
  return (
    <Box sx={{ minHeight: '60vh', display: 'grid', placeItems: 'center' }}>
      <CircularProgress size={28} />
    </Box>
  );
}

export function AppRouter() {
  return (
    <Suspense fallback={<RouteFallback />}>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/app" element={<AppShell />}>
          <Route index element={<Navigate to="/app/conversations" replace />} />
          <Route path="conversations" element={<ConversationsPage />} />
          <Route path="contacts" element={<ContactsPage />} />
          <Route path="groups" element={<GroupsPage />} />
          <Route path="profile" element={<ProfilePage />} />
          <Route path="settings" element={<SettingsPage />} />
        </Route>
        <Route path="/dev-tools" element={ENABLE_DEVTOOLS ? <DevToolsPage /> : <Navigate to="/login" replace />} />
        <Route path="*" element={<Navigate to="/app/conversations" replace />} />
      </Routes>
    </Suspense>
  );
}