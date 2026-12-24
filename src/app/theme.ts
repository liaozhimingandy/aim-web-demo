import { createTheme } from '@mui/material/styles';

/** 品牌主色：改主题色只需要改这一处（与 Android AimColor.BrandPrimary 一致） */
export const BRAND_COLOR = '#027AFF';

/**
 * AIM 全局视觉体系（与 Android `core/design/theme/AimColor.kt` 一一对应）。
 *
 * 设计基线：**浅灰页面背景 + 白色内容区域 + 品牌蓝强调色**。
 * 这里的每个色值都与 Android 语义色同名同值，改动请两端一起改，
 * 避免同一主题下 Web / 移动端观感漂移。
 */
export const AIM_LIGHT = {
  pageBackground: '#E9EBEE',
  contentSurface: '#FFFFFF',
  secondarySurface: '#F5F6F7',
  inputSurface: '#F3F4F6',
  brandPrimary: '#027AFF',
  textPrimary: '#202124',
  textSecondary: '#858585',
  divider: '#E5E7EB',
  disabled: '#BFC3C9',
} as const;

export const AIM_DARK = {
  pageBackground: '#0F1114',
  contentSurface: '#17191D',
  secondarySurface: '#1E2126',
  inputSurface: '#23262C',
  brandPrimary: '#3D9BFF',
  textPrimary: '#E6E8EB',
  textSecondary: '#9AA0A6',
  divider: '#2A2E34',
  disabled: '#5F6368',
} as const;

export const createAimTheme = (mode: 'light' | 'dark') => {
  const tokens = mode === 'light' ? AIM_LIGHT : AIM_DARK;
  return createTheme({
    palette: {
      mode,
      primary: {
        main: tokens.brandPrimary,
        light: mode === 'light' ? '#4C9CFF' : '#6FB4FF',
        dark: mode === 'light' ? '#005FCC' : '#2A7FE0',
        contrastText: '#ffffff',
      },
      secondary: { main: mode === 'light' ? '#004F9E' : '#7FB6FF' },
      background: { default: tokens.pageBackground, paper: tokens.contentSurface },
      divider: tokens.divider,
      text: { primary: tokens.textPrimary, secondary: tokens.textSecondary, disabled: tokens.disabled },
      action: { disabled: tokens.disabled },
    },
    shape: { borderRadius: 10 },
    typography: { fontFamily: ['"Inter"', '"Noto Sans SC"', '"PingFang SC"', 'system-ui', 'sans-serif'].join(',') },
    components: {
      MuiButton: { defaultProps: { disableElevation: true } },
      MuiPaper: { styleOverrides: { root: { backgroundImage: 'none' } } },
      MuiLink: { defaultProps: { color: 'primary' } },
      // 底栏：白/深灰底 + 顶部 0.7px 细线（对应 Android 底栏 0.7dp 顶线、去阴影）
      MuiBottomNavigation: {
        styleOverrides: {
          root: {
            backgroundColor: tokens.contentSurface,
            borderTop: `0.7px solid ${tokens.divider}`,
            boxShadow: 'none',
          },
        },
      },
      MuiBottomNavigationAction: {
        styleOverrides: {
          root: { minWidth: 0, color: tokens.textSecondary },
          label: { fontSize: 12, '&.Mui-selected': { fontSize: 12 } },
        },
      },
    },
  });
};