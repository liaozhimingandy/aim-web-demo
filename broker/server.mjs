import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Node does not load .env automatically when the script is run directly.
// Keep the broker self-contained: read the project .env without adding a dependency.
const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
loadEnvFile(path.join(projectRoot, '.env'));

function loadEnvFile(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const match = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (!match) continue;
    let value = match[2].trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (!process.env[match[1]]) process.env[match[1]] = value;
  }
}

const PORT = Number(process.env.AIM_BROKER_PORT || 3001);
const API = (process.env.AIM_API_URL || 'http://127.0.0.1:10002').replace(/\/$/, '');
const SECRET = process.env.AIM_ADMIN_SECRET || '';
const ADMIN_USER = process.env.AIM_ADMIN_USER || 'imAdmin';
const PLATFORM_ID = 5;

const op = () => `broker-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

async function call(path, body, token) {
  const headers = { 'Content-Type': 'application/json', operationID: op() };
  if (token) headers.token = token;
  const res = await fetch(`${API}${path}`, { method: 'POST', headers, body: JSON.stringify(body) });
  const json = await res.json();
  if (json.errCode !== 0) throw new Error(`${json.errMsg || 'AIM error'} (${json.errCode})`);
  return json.data;
}

async function adminToken() {
  if (!SECRET) throw new Error('AIM_ADMIN_SECRET is not configured');
  return (await call('/auth/get_admin_token', { secret: SECRET, userID: ADMIN_USER })).token;
}

async function userToken(admin, userID) {
  return (await call('/auth/get_user_token', { platformID: PLATFORM_ID, userID }, admin)).token;
}

async function ensureUser(admin, user) {
  try {
    const info = await call('/user/get_users_info', { userIDs: [user.userID] }, admin);
    if (info.usersInfo?.length) return;
  } catch { /* register below */ }
  await call('/user/user_register', { users: [{ userID: user.userID, nickname: user.nickname, faceURL: user.faceURL || '' }] }, admin);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (chunk) => { body += chunk; if (body.length > 1_000_000) reject(new Error('body too large')); });
    req.on('end', () => { try { resolve(body ? JSON.parse(body) : {}); } catch (e) { reject(e); } });
    req.on('error', reject);
  });
}

function send(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}

const server = http.createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', req.headers.origin || '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
  try {
    if (req.method === 'GET' && req.url === '/api/health') {
      const admin = await adminToken();
      return send(res, 200, { errCode: 0, data: { ok: true, api: API, admin: Boolean(admin) } });
    }
    if (req.method === 'POST' && req.url === '/api/login') {
      const body = await readBody(req);
      const userID = String(body.userID || '').trim();
      if (!/^[a-zA-Z0-9_.-]{2,64}$/.test(userID)) return send(res, 200, { errCode: 1001, errMsg: '用户 ID 需为 2-64 位字母、数字、下划线或点' });
      const admin = await adminToken();
      let info;
      try { info = await call('/user/get_users_info', { userIDs: [userID] }, admin); } catch { info = null; }
      if (!info?.usersInfo?.length) return send(res, 200, { errCode: 1002, errMsg: '账号不存在，请先注册' });
      const token = await userToken(admin, userID);
      const u = info.usersInfo[0];
      return send(res, 200, { errCode: 0, data: { token, user: { userID: u.userID, nickname: u.nickname || u.userID, faceURL: u.faceURL || '' }, isNew: false } });
    }
    if (req.method === 'POST' && req.url === '/api/register') {
      const body = await readBody(req);
      const userID = String(body.userID || '').trim();
      const nickname = String(body.nickname || userID).trim();
      if (!/^[a-zA-Z0-9_.-]{2,64}$/.test(userID)) return send(res, 200, { errCode: 1001, errMsg: '用户 ID 需为 2-64 位字母、数字、下划线或点' });
      if (nickname.length > 64) return send(res, 200, { errCode: 1001, errMsg: '昵称最长 64 位' });
      const admin = await adminToken();
      await ensureUser(admin, { userID, nickname, faceURL: body.faceURL || '' });
      const token = await userToken(admin, userID);
      return send(res, 200, { errCode: 0, data: { token, user: { userID, nickname, faceURL: body.faceURL || '' } } });
    }
    return send(res, 404, { errCode: 404, errMsg: 'not found' });
  } catch (error) {
    return send(res, 200, { errCode: 1000, errMsg: error instanceof Error ? error.message : 'broker error' });
  }
});

server.listen(PORT, '0.0.0.0', () => console.log(`AIM token broker listening on ${PORT}, API ${API}`));
