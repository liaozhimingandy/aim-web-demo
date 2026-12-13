import { Navigate, Route, Routes } from 'react-router-dom';
import { AppShell } from '../components/layout/AppShell';
import { LoginPage } from '../features/auth/LoginPage';
import { RegisterPage } from '../features/auth/RegisterPage';
import { ConversationsPage } from '../features/conversations/ConversationsPage';
import { ContactsPage } from '../features/contacts/ContactsPage';
import { GroupsPage } from '../features/groups/GroupsPage';
import { ProfilePage } from '../features/profile/ProfilePage';
import { SettingsPage } from '../features/profile/SettingsPage';
import { DevToolsPage } from '../features/devtools/DevToolsPage';
import { ENABLE_DEVTOOLS } from '../config';

export function AppRouter() {
  return (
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
  );
}
