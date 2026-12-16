import { useEffect, useState } from 'react';
import { Box, CircularProgress, Stack, Typography } from '@mui/material';
import { BrowserRouter } from 'react-router-dom';
import { AppProviders } from './app/providers';
import { AppRouter } from './app/router';
import { aimClient } from './services/aim/client';
import { useAuthStore } from './stores/auth';
import { useRuntimeStore } from './stores/runtime';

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
  const setUser = useAuthStore((s) => s.setUser);
  const setConnection = useRuntimeStore((s) => s.setConnection);
  const setReady = useAuthStore((s) => s.setReady);
  const [booted, setBooted] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const off = aimClient.subscribeEvents('connection', setConnection);
    // initialize 会先等 wasm 运行时加载完成（有缓存时很快），确保进入登录页时 SDK 基础组件已就绪
    aimClient.initialize().then(async () => {
      if (cancelled) return;
      const user = aimClient.getCurrentUser();
      if (!user) {
        setReady(true);
        setBooted(true);
        return;
      }
      setUser(user);
      try {
        await aimClient.connect();
      } catch (error) {
        // 恢复会话失败（token 被顶掉/注销、网关不可达、登录超时等）时不再停留在 app 页面里
        // 发一串无意义的查询（只会看到“wasm SDK 未就绪/Resource initialization incomplete”），
        // 统一清掉本地会话并带原因回登录页；Broker 登录会重新签发有效 token。
        const err = error as { errCode?: number; code?: number; message?: string };
        const code = err.errCode ?? err.code;
        const message = code === 1506
          ? '账号已在其他窗口或浏览器重新登录，请重新登录'
          : error instanceof Error ? error.message : '恢复会话失败，请重新登录';
        sessionStorage.setItem('aim.loginNotice', message);
        aimClient.clearSession();
        setUser(null);
      }
      if (cancelled) return;
      setReady(true);
      setBooted(true);
    }).catch((error) => {
      // 初始化预加载失败不阻塞进入登录页；点击登录时会重试并展示真实错误
      if (cancelled) return;
      sessionStorage.setItem('aim.loginNotice', error instanceof Error ? error.message : '初始化失败，请重试');
      setReady(true);
      setBooted(true);
    });
    return () => { cancelled = true; off(); };
  }, [setConnection, setReady, setUser]);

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