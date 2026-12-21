import axios, { type AxiosInstance } from 'axios';
import { APP_VERSION } from '../../config';
import { loadEndpoints } from '../aim-client/endpoints';

/**
 * Web/Desktop 扫码登录：只调用 AIM Server 的 /auth/qr/* 匿名接口。
 *
 * 安全边界（与服务端一致）：
 * - 浏览器永远不接触 Logto，也不接触账号密码；
 * - 二维码本身不构成授权，必须已登录的移动端扫码 + 用户明确确认；
 * - 目标设备的 AIM Access/Refresh Token 只能被本页面用 poll_secret 领取一次。
 */

const WEB_DEVICE_ID_KEY = 'aim.web.deviceId';
/**
 * 扫码登录领到的设备凭证。Access Token 由 SDK 自己落在 aim.session 里，
 * 这里额外保存 Refresh Token 与 device_id，供后续会话续期/设备管理使用（服务端按 device_id 维度撤销）。
 */
const QR_AUTH_KEY = 'aim.auth.qr';

export interface QrCreateResult {
  qr_login_id: string;
  qr_code: string;
  expires_in: number;
  poll_interval: number;
  poll_secret: string;
}

export interface QrLoginToken {
  user_id: string;
  device_id: string;
  access_token: string;
  refresh_token: string;
  token_type: string;
  expires_in: number;
  refresh_expires_in: number;
  platform: string;
  nickname: string;
  face_url: string;
}

export interface QrPollResult {
  status: string;
  message?: string;
  login?: QrLoginToken;
}

interface ApiEnvelope<T> {
  errCode?: number;
  errMsg?: string;
  data?: T;
}

function http(): AxiosInstance {
  // AIM Server 的全局中间件要求每个请求都带 operationID，缺失会直接返回 1001 ArgsError。
  return axios.create({
    baseURL: loadEndpoints().apiURL,
    timeout: 15000,
    headers: { operationID: `aim-web-qr-${Date.now()}-${Math.random().toString(36).slice(2, 8)}` },
  });
}

function apiError(error: unknown, fallback: string): Error {
  const e = error as {
    errCode?: number;
    errMsg?: string;
    message?: string;
    response?: { data?: { errCode?: number; errMsg?: string } };
  } | null;
  const message = e?.response?.data?.errMsg || e?.errMsg || e?.message || fallback;
  return new Error(message);
}

function unwrap<T>(payload: ApiEnvelope<T>, fallback: string): T {
  if (!payload || payload.errCode !== 0 || !payload.data) {
    throw new Error(payload?.errMsg || fallback);
  }
  return payload.data;
}

function randomHex(bytes: number): string {
  const buf = new Uint8Array(bytes);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) crypto.getRandomValues(buf);
  else for (let i = 0; i < bytes; i += 1) buf[i] = Math.floor(Math.random() * 256);
  return Array.from(buf, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** 浏览器的稳定设备标识：同一浏览器重复登录复用同一个 device 记录，不会刷出一堆重复设备。 */
export function webDeviceID(): string {
  try {
    const saved = localStorage.getItem(WEB_DEVICE_ID_KEY);
    if (saved && /^[A-Za-z0-9._-]{8,128}$/.test(saved)) return saved;
    const created = `web-${randomHex(8)}`;
    localStorage.setItem(WEB_DEVICE_ID_KEY, created);
    return created;
  } catch {
    return `web-${randomHex(8)}`;
  }
}

function osName(): string {
  const ua = navigator.userAgent;
  if (/Windows NT 10/i.test(ua)) return 'Windows 10/11';
  if (/Windows/i.test(ua)) return 'Windows';
  if (/Android/i.test(ua)) return 'Android';
  if (/iPhone|iPad|iPod/i.test(ua)) return 'iOS';
  if (/Mac OS X/i.test(ua)) return 'macOS';
  if (/Linux/i.test(ua)) return 'Linux';
  return 'Unknown';
}

function browserName(): string {
  const ua = navigator.userAgent;
  if (/Edg\//i.test(ua)) return 'Edge';
  if (/OPR\//i.test(ua)) return 'Opera';
  if (/Firefox\//i.test(ua)) return 'Firefox';
  if (/Chrome\//i.test(ua)) return 'Chrome';
  if (/Safari\//i.test(ua)) return 'Safari';
  return '浏览器';
}

/** 展示给手机端的「目标设备」名称，用户凭它判断是不是自己正在登录的这台电脑。 */
export function webDeviceName(): string {
  return `${browserName()} · ${osName()}`;
}

export async function createQrLogin(): Promise<QrCreateResult> {
  try {
    const { data } = await http().post<ApiEnvelope<QrCreateResult>>('/auth/qr/create', {
      device_id: webDeviceID(),
      device_type: 'web',
      device_name: webDeviceName(),
      platform: 'web',
      os_version: osName(),
      app_version: APP_VERSION,
    });
    return unwrap(data, '创建扫码登录失败');
  } catch (error) {
    throw apiError(error, '创建扫码登录失败，请检查服务器地址或网络');
  }
}

export async function pollQrLogin(qrLoginID: string, pollSecret: string): Promise<QrPollResult> {
  try {
    const { data } = await http().post<ApiEnvelope<QrPollResult>>('/auth/qr/poll', {
      qr_login_id: qrLoginID,
      poll_secret: pollSecret,
    });
    return unwrap(data, '查询扫码状态失败');
  } catch (error) {
    throw apiError(error, '查询扫码状态失败');
  }
}

export async function cancelQrLogin(qrLoginID: string, pollSecret: string): Promise<void> {
  try {
    await http().post('/auth/qr/cancel', { qr_login_id: qrLoginID, poll_secret: pollSecret });
  } catch {
    // 取消只是清理服务端状态，失败不影响前端刷新二维码
  }
}

export interface StoredQrAuth {
  user_id: string;
  device_id: string;
  refresh_token: string;
  saved_at: number;
}

export function saveQrCredentials(login: QrLoginToken): void {
  try {
    const payload: StoredQrAuth = {
      user_id: login.user_id,
      device_id: login.device_id,
      refresh_token: login.refresh_token,
      saved_at: Date.now(),
    };
    localStorage.setItem(QR_AUTH_KEY, JSON.stringify(payload));
  } catch {
    // localStorage 不可用（隐私模式）时不影响本次登录
  }
}

export function loadQrCredentials(): StoredQrAuth | null {
  try {
    const raw = localStorage.getItem(QR_AUTH_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredQrAuth>;
    if (!parsed.refresh_token || !parsed.user_id) return null;
    return {
      user_id: parsed.user_id,
      device_id: parsed.device_id || '',
      refresh_token: parsed.refresh_token,
      saved_at: parsed.saved_at || 0,
    };
  } catch {
    return null;
  }
}

export function clearQrCredentials(): void {
  try {
    localStorage.removeItem(QR_AUTH_KEY);
  } catch {
    // ignore
  }
}

