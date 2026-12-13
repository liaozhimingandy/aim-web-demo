import { useEffect } from 'react';
import { BrowserRouter } from 'react-router-dom';
import { AppProviders } from './app/providers';
import { AppRouter } from './app/router';
import { aimClient } from './services/aim-client/AIMClient';
import { useAuthStore } from './stores/auth';
import { useRuntimeStore } from './stores/runtime';

function Bootstrap() {
  const setUser = useAuthStore((s) => s.setUser);
  const setConnection = useRuntimeStore((s) => s.setConnection);
  const setReady = useAuthStore((s) => s.setReady);
  useEffect(() => {
    aimClient.initialize().then(async () => {
      const user = aimClient.getCurrentUser();
      if (!user) { setReady(true); return; }
      setUser(user);
      try { await aimClient.connect(); } catch { setConnection('disconnected'); }
      setReady(true);
    });
    const off = aimClient.subscribeEvents('connection', setConnection);
    return off;
  }, [setConnection, setReady, setUser]);
  return <AppRouter />;
}

export default function App() {
  return (
    <AppProviders>
      <BrowserRouter basename={import.meta.env.BASE_URL}>
        <Bootstrap />
      </BrowserRouter>
    </AppProviders>
  );
}
