import { Box, Button, Divider, List, ListItem, ListItemText, Paper, Switch, Typography } from '@mui/material';
import { useNavigate } from 'react-router-dom';
import { aimClient } from '../../services/aim/client';
import { clearQrCredentials } from '../../services/auth/qrLogin';
import { useUiStore } from '../../stores/ui';
import { clearAllDrafts } from '../../utils/drafts';
import { APP_NAME, APP_VERSION } from '../../config';

export function SettingsPage() {
  const themeMode = useUiStore((s) => s.themeMode);
  const setThemeMode = useUiStore((s) => s.setThemeMode);
  const navigate = useNavigate();
  const dark = themeMode === 'dark';
  const logout = async () => {
    clearAllDrafts();
    await aimClient.logout();
    clearQrCredentials();
    navigate('/login');
  };
  return (
    <Box sx={{ maxWidth: 520, mx: 'auto', p: { xs: 2, md: 4 } }}>
      <Typography variant="h5" style={{ fontWeight: 700 }} sx={{ mb: 3 }}>设置</Typography>
      <Paper elevation={0} sx={{ border: '1px solid', borderColor: 'divider' }}>
        <List disablePadding>
          <ListItem>
            <ListItemText primary="深色模式" />
            <Switch checked={dark} onChange={(e) => setThemeMode(e.target.checked ? 'dark' : 'light')} slotProps={{ input: { 'aria-label': '深色模式' } }} />
          </ListItem>
          <Divider component="li" />
          <ListItem sx={{ py: 1.5 }}>
            <Button fullWidth color="error" variant="outlined" onClick={() => void logout()}>退出登录</Button>
          </ListItem>
        </List>
      </Paper>
      <Typography variant="caption" color="text.secondary" sx={{ display: 'block', textAlign: 'center', mt: 2 }}>
        {APP_NAME} Web {APP_VERSION}
      </Typography>
    </Box>
  );
}
