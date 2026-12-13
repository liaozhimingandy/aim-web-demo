import { useState } from 'react';
import {
  Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, Snackbar, Stack, TextField, Typography,
} from '@mui/material';
import { SettingsOutlined } from '@mui/icons-material';
import { aimClient } from '../../services/aim-client/AIMClient';
import { DEFAULT_ENDPOINTS, LOCAL_ENDPOINTS, normalizeEndpoints, saveEndpoints, type AIMEndpoints } from '../../services/aim-client/endpoints';

export function ConnectionSettings() {
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');
  const [values, setValues] = useState<AIMEndpoints>(DEFAULT_ENDPOINTS);

  const openDialog = () => {
    setValues({ apiURL: aimClient.apiURL, gatewayURL: aimClient.gatewayURL, brokerURL: aimClient.brokerURL });
    setError('');
    setOpen(true);
  };

  const update = (key: keyof AIMEndpoints, value: string) => setValues((prev) => ({ ...prev, [key]: value }));

  const apply = () => {
    try {
      const normalized = normalizeEndpoints(values);
      saveEndpoints(normalized);
      aimClient.setEndpoints(normalized);
      setValues(normalized);
      setOpen(false);
      setSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : '连接地址无效');
    }
  };

  return (
    <>
      <Button variant="text" size="small" startIcon={<SettingsOutlined />} onClick={openDialog} sx={{ alignSelf: 'center' }}>
        连接设置
      </Button>
      <Snackbar open={saved} autoHideDuration={3000} onClose={() => setSaved(false)} message="连接地址已保存并应用" />
      <Dialog open={open} onClose={() => setOpen(false)} fullWidth maxWidth="sm">
        <DialogTitle>连接设置</DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
            地址只保存在当前浏览器，修改后立即生效。
          </Typography>
          {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
          <Stack direction="row" spacing={1} sx={{ mb: 2, flexWrap: 'wrap' }}>
            <Button size="small" variant="outlined" onClick={() => setValues(LOCAL_ENDPOINTS)}>填入本机地址</Button>
            <Button size="small" onClick={() => setValues(DEFAULT_ENDPOINTS)}>恢复默认</Button>
          </Stack>
          <Stack spacing={2}>
            <TextField
              label="Gateway WebSocket"
              value={values.gatewayURL}
              onChange={(e) => update('gatewayURL', e.target.value)}
              placeholder="ws://localhost:10001"
              helperText="WebSocket 地址；HTTPS 页面需使用 wss://"
              fullWidth
              size="small"
            />
            <TextField
              label="HTTP API"
              value={values.apiURL}
              onChange={(e) => update('apiURL', e.target.value)}
              placeholder="http://localhost:10002"
              helperText="消息、好友、群组等 REST 接口"
              fullWidth
              size="small"
            />
            <TextField
              label="Token Broker"
              value={values.brokerURL}
              onChange={(e) => update('brokerURL', e.target.value)}
              placeholder="http://localhost:3001"
              helperText="登录/注册签发 token 地址，默认同源 /broker"
              fullWidth
              size="small"
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setOpen(false)}>取消</Button>
          <Button variant="contained" onClick={apply}>保存并应用</Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
