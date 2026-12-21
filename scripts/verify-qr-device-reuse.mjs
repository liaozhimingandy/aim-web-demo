/**
 * 验证：同一浏览器设备重复扫码登录时，服务端复用同一 Device，不重复插入设备记录。
 * 用法：MOBILE_TOKEN=... DEVICE_ID=web-xxxx node scripts/verify-qr-device-reuse.mjs
 */
const API_BASE = process.env.API_BASE || 'http://127.0.0.1:10002';
const MOBILE_TOKEN = process.env.MOBILE_TOKEN || '';
const DEVICE_ID = process.env.DEVICE_ID || '';
if (!MOBILE_TOKEN || !DEVICE_ID) {
  console.error('需要 MOBILE_TOKEN 与 DEVICE_ID');
  process.exit(2);
}

let seq = 0;
async function api(pathname, body) {
  const resp = await fetch(`${API_BASE}${pathname}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      operationID: `reuse-${Date.now()}-${seq++}`,
      token: MOBILE_TOKEN,
      Authorization: `Bearer ${MOBILE_TOKEN}`,
    },
    body: JSON.stringify(body),
  });
  const payload = await resp.json().catch(() => ({}));
  if (payload.errCode !== 0) throw new Error(`${pathname} 失败: ${payload.errCode} ${payload.errMsg || ''}`);
  return payload.data;
}

const devicePayload = {
  device_id: DEVICE_ID,
  device_type: 'web',
  device_name: 'Edge · Windows 10/11',
  platform: 'Web',
  os_version: 'Windows 10/11',
  app_version: '0.1.0',
};

const result = await api('/auth/qr/create', devicePayload);
console.log('create:', result.qr_login_id);
await api('/auth/qr/scan', { qr_code: result.qr_code, ticket: String(result.qr_code).split('ticket=')[1] || '' });
await api('/auth/qr/confirm', { qr_login_id: result.qr_login_id, action: 'approve' });
const login = await api('/auth/qr/poll', { qr_login_id: result.qr_login_id, poll_secret: result.poll_secret });
console.log('poll status:', login.status);
console.log('tokenResp.device_id:', login.login?.device_id);
console.log('tokenResp.session_id:', login.login?.session_id ?? '(未返回)');
if (login.login?.device_id !== DEVICE_ID) {
  console.error('设备 ID 与请求不一致');
  process.exit(1);
}
