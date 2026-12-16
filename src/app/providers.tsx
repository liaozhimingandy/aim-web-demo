import { CssBaseline, ThemeProvider } from '@mui/material';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useMemo, type PropsWithChildren } from 'react';
import { createAimTheme } from './theme';
import { useResolvedThemeMode } from './useResolvedThemeMode';

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } } });

export function AppProviders({ children }: PropsWithChildren) {
  const mode = useResolvedThemeMode();
  const theme = useMemo(() => createAimTheme(mode), [mode]);
  return <QueryClientProvider client={queryClient}><ThemeProvider theme={theme}><CssBaseline />{children}</ThemeProvider></QueryClientProvider>;
}
