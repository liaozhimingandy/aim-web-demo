import { useEffect, useState } from 'react';
import { Box, CircularProgress, Stack, Typography } from '@mui/material';
import { BrowserRouter, useNavigate } from 'react-router-dom';
import { AppProviders } from './app/providers';
import { AppRouter } from './app/router';
import { aimClient } from './services/aim/client';
import { useAuthStore } from './stores/auth';
import { useRuntimeStore } from './stores/runtime';
import { isSessionAuthFailure } from './utils/authSession';

function BootSplash() {
  return (
    <Box sx={{ minHeight: '100vh', display: 'grid', placeItems: 'center', bgcolor: 'background.default' }}>
      <Stack spacing={1.5} sx={{ alignItems: 'center' }}>
        <CircularProgress size={30} />
        <Typography variant="body2" color="text.secondary">正在加载基础组件与 SDK 内核…</Typography>
      </Stack>
    </Box>
  );
}

function Bootstrap() {
  const navigate = useNavigate();
  const setUser = useAuthStore((s) => s.setUser);
  const setConnection = useRuntimeStore((s) => s.setConnection);
  const setReady = useAuthStore((s) => s.setReady);
  const [booted, setBooted] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const off = aimClient.subscribeEvents('connection', setConnection);
    // 先恢复本地会话并立即渲染应用，连接过程放到后台；token 有效期内刷新页面不会退回登录页。
    aimClient.initialize().then(async () => {
      if (cancelled) return;
      const user = aimClient.getCurrentUser();
      setUser(user);
      setReady(true);
      setBooted(true);
      if (!user) return;
      if (/^\/(login|register)(\/|$)/.test(window.location.pathname)) {
        navigate('/app/conversations', { replace: true });
      }
      let attempt = 0;
      while (!cancelled && aimClient.getCurrentUser()) {
        try {
          await aimClient.connect();
          return;
        } catch (error) {
          if (cancelled || !aimClient.getCurrentUser()) return;
          if (isSessionAuthFailure(error)) {
            const message = error instanceof Error ? error.message : '登录已过期，请重新登录';
            sessionStorage.setItem('aim.loginNotice', message);
            aimClient.clearSession();
            setUser(null);
            navigate('/login', { replace: true });
            return;
          }
          // 网络抖动/网关不可达/登录超时：保留本地登录态，指数退避自动重连，不把用户踢回登录页。
          attempt += 1;
          const waitMs = Math.min(15000, 2000 + attempt * 2000);
          await new Promise<void>((resolve) => window.setTimeout(resolve, waitMs));
        }
      }
    }).catch((error) => {
      // 初始化预加载失败不阻塞进入登录页；若本地有有效会话，保留它并允许手动重试/自动重连
      if (cancelled) return;
      setUser(aimClient.getCurrentUser());
      sessionStorage.setItem('aim.loginNotice', error instanceof Error ? error.message : '初始化失败，请重试');
      setReady(true);
      setBooted(true);
    });
    return () => { cancelled = true; off(); };
  }, [navigate, setConnection, setReady, setUser]);

  if (!booted) return <BootSplash />;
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