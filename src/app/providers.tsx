import { CssBaseline, ThemeProvider } from '@mui/material';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useMemo, type PropsWithChildren } from 'react';
import { createAimTheme } from './theme';
import { useUiStore } from '../stores/ui';

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } } });

export function AppProviders({ children }: PropsWithChildren) {
  const mode = useUiStore((s) => s.themeMode);
  const theme = useMemo(() => createAimTheme(mode), [mode]);
  return <QueryClientProvider client={queryClient}><ThemeProvider theme={theme}><CssBaseline />{children}</ThemeProvider></QueryClientProvider>;
}
