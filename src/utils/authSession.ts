import type { AIMUser } from '../types/aim';

export const SESSION_STORAGE_KEY = 'aim.session';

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
  const raw = localStorage.getItem(SESSION_STORAGE_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<StoredSession>;
    if (!parsed.token || !parsed.user?.userID) {
      localStorage.removeItem(SESSION_STORAGE_KEY);
      return null;
    }
    if (isTokenExpired(parsed.token, now)) {
      localStorage.removeItem(SESSION_STORAGE_KEY);
      return null;
    }
    return {
      token: parsed.token,
      user: parsed.user,
      savedAt: parsed.savedAt,
      expiresAt: tokenExpiresAt(parsed.token),
    };
  } catch {
    localStorage.removeItem(SESSION_STORAGE_KEY);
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
  localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
  return session;
}

export function removeStoredSession(): void {
  localStorage.removeItem(SESSION_STORAGE_KEY);
}