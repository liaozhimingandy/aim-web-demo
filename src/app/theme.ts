import { createTheme } from '@mui/material/styles';

export const createAimTheme = (mode: 'light' | 'dark') => createTheme({
  palette: {
    mode,
    primary: { main: mode === 'light' ? '#166534' : '#4ade80' },
    secondary: { main: '#0f766e' },
    background: { default: mode === 'light' ? '#f5f6f8' : '#101513', paper: mode === 'light' ? '#ffffff' : '#171d1a' },
    divider: mode === 'light' ? 'rgba(0,0,0,0.08)' : 'rgba(255,255,255,0.10)',
  },
  shape: { borderRadius: 10 },
  typography: { fontFamily: ['"Inter"', '"Noto Sans SC"', '"PingFang SC"', 'system-ui', 'sans-serif'].join(',') },
  components: {
    MuiButton: { defaultProps: { disableElevation: true } },
    MuiPaper: { styleOverrides: { root: { backgroundImage: 'none' } } },
  },
});
