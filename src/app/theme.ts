import { createTheme } from '@mui/material/styles';

/** 品牌主色：改主题色只需要改这一处 */
export const BRAND_COLOR = '#027AFF';

export const createAimTheme = (mode: 'light' | 'dark') => createTheme({
  palette: {
    mode,
    primary: {
      main: BRAND_COLOR,
      light: '#4C9CFF',
      dark: '#005FCC',
      contrastText: '#ffffff',
    },
    secondary: { main: mode === 'light' ? '#004F9E' : '#7FB6FF' },
    background: { default: mode === 'light' ? '#f4f7fc' : '#0b1220', paper: mode === 'light' ? '#ffffff' : '#141c2b' },
    divider: mode === 'light' ? 'rgba(2,122,255,0.12)' : 'rgba(255,255,255,0.10)',
  },
  shape: { borderRadius: 10 },
  typography: { fontFamily: ['"Inter"', '"Noto Sans SC"', '"PingFang SC"', 'system-ui', 'sans-serif'].join(',') },
  components: {
    MuiButton: { defaultProps: { disableElevation: true } },
    MuiPaper: { styleOverrides: { root: { backgroundImage: 'none' } } },
    MuiLink: { defaultProps: { color: 'primary' } },
  },
});