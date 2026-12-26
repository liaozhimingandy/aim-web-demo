import type { AIMUser } from '../types/aim';

export const SESSION_STORAGE_KEY = 'aim.session';

/**
 * 登录态存放位置（安全整改 WEB-03）：会话 token 不再长期落在 localStorage，
 * 改用 sessionStorage —— 作用域限定在当前标签页，关闭标签页/浏览器即失效，
 * 且不再被其它标签页与浏览器重启后的脚本读取，缩小 XSS 拿到持久 token 的窗口。
 * 代价：新开标签页需要重新登录（刷新当前标签页不受影响）。
 */
function sessionStore(): Storage {
  return typeof sessionStorage !== 'undefined' ? sessionStorage : localStorage;
}

/** 旧版本把 token 写在 localStorage，首次读取时迁移到 sessionStorage 并删除明文残留。 */
function migrateLegacySession(): void {
  if (typeof localStorage === 'undefined') return;
  const legacy = localStorage.getItem(SESSION_STORAGE_KEY);
  if (!legacy) return;
  if (!sessionStore().getItem(SESSION_STORAGE_KEY)) sessionStore().setItem(SESSION_STORAGE_KEY, legacy);
  localStorage.removeItem(SESSION_STORAGE_KEY);
}

/** 仅当服务端明确判定登录态失效时返回 true；网络/超时等临时错误必须保留本地会话。 */
export function isSessionAuthFailure(error: unknown): boolean {
  const e = error as { errCode?: number; code?: number; message?: string } | null | undefined;
  const code = e?.errCode ?? e?.code;
  if (code === 1501 || code === 1502 || code === 1503 || code === 1504 || code === 1506 || code === 1507 || code === 401 || code === 403) return true;
  const message = String(e?.message ?? '');
  return /登录态已失效|账号已在其他窗口|账号已在其它设备|token\s*(已)?(失效|无效|过期)|未授权|登录已过期/i.test(message);
}

/** 从 JWT 的 exp 读取过期时间（毫秒）；无 exp 或无法解析时返回 null，不做本地过期判断。 */
export function tokenExpiresAt(token: string): number | null {
  const part = token.split('.')[1];
  if (!part) return null;
  try {
    const base64 = part.replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const bytes = Uint8Array.from(atob(padded), (char) => char.charCodeAt(0));
    const claims = JSON.parse(new TextDecoder().decode(bytes)) as { exp?: number; ExpiresAt?: number };
    const exp = Number(claims.exp ?? claims.ExpiresAt ?? 0);
    if (!Number.isFinite(exp) || exp <= 0) return null;
    return exp > 1e12 ? exp : exp * 1000;
  } catch {
    return null;
  }
}

export function isTokenExpired(token: string, now = Date.now()): boolean {
  const expiresAt = tokenExpiresAt(token);
  return expiresAt !== null && expiresAt <= now;
}

export interface StoredSession {
  token: string;
  user: AIMUser;
  savedAt?: number;
  expiresAt?: number | null;
}

/** 读取本地登录态；token 已过期时清理并返回 null。损坏数据同样清理。 */
export function loadStoredSession(now = Date.now()): StoredSession | null {
  migrateLegacySession();
  const raw = sessionStore().getItem(SESSION_STORAGE_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<StoredSession>;
    if (!parsed.token || !parsed.user?.userID) {
      sessionStore().removeItem(SESSION_STORAGE_KEY);
      return null;
    }
    if (isTokenExpired(parsed.token, now)) {
      sessionStore().removeItem(SESSION_STORAGE_KEY);
      return null;
    }
    return {
      token: parsed.token,
      user: parsed.user,
      savedAt: parsed.savedAt,
      expiresAt: tokenExpiresAt(parsed.token),
    };
  } catch {
    sessionStore().removeItem(SESSION_STORAGE_KEY);
    return null;
  }
}

export function saveStoredSession(token: string, user: AIMUser): StoredSession {
  const session: StoredSession = {
    token,
    user,
    savedAt: Date.now(),
    expiresAt: tokenExpiresAt(token),
  };
  sessionStore().setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
  return session;
}

export function removeStoredSession(): void {
  sessionStore().removeItem(SESSION_STORAGE_KEY);
  if (typeof localStorage !== 'undefined') localStorage.removeItem(SESSION_STORAGE_KEY);
}
const LOGOUT_CHANNEL = 'aim.session.logout';

/**
 * 主动退出登录时通知同源其它标签页（sessionStorage 不会触发 storage 事件，改用 BroadcastChannel）。
 * 只在用户显式退出时调用；被动失效（token 过期）不会跨标签页扩散，避免误踢其它标签页的独立会话。
 */
export function broadcastLogout(): void {
  try {
    if (typeof BroadcastChannel === 'undefined') return;
    const channel = new BroadcastChannel(LOGOUT_CHANNEL);
    channel.postMessage('logout');
    channel.close();
  } catch {
    /* 忽略：不支持或页面正在卸载 */
  }
}

/** 订阅其它标签页的退出登录事件，返回取消订阅函数。 */
export function onLogoutBroadcast(callback: () => void): () => void {
  if (typeof BroadcastChannel === 'undefined') return () => {};
  const channel = new BroadcastChannel(LOGOUT_CHANNEL);
  const handler = (event: MessageEvent) => { if (event.data === 'logout') callback(); };
  channel.addEventListener('message', handler);
  return () => {
    channel.removeEventListener('message', handler);
    channel.close();
  };
}
