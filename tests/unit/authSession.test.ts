import { beforeEach, describe, expect, it } from 'vitest';
import {
  isSessionAuthFailure,
  isTokenExpired,
  loadStoredSession,
  removeStoredSession,
  saveStoredSession,
  SESSION_STORAGE_KEY,
  tokenExpiresAt,
} from '../../src/utils/authSession';
import type { AIMUser } from '../../src/types/aim';

function fakeJwt(payload: Record<string, unknown>): string {
  const enc = (obj: unknown) => btoa(JSON.stringify(obj)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `${enc({ alg: 'HS256', typ: 'JWT' })}.${enc(payload)}.sig`;
}

const user: AIMUser = { userID: 'u1', nickname: '测试用户', faceURL: '' };

describe('authSession 登录态持久化', () => {
  beforeEach(() => { localStorage.clear(); sessionStorage.clear(); });

  it('解析 JWT exp 并区分有效/过期 token', () => {
    const now = 1_800_000_000_000;
    const valid = fakeJwt({ exp: Math.floor(now / 1000) + 3600 });
    const expired = fakeJwt({ exp: Math.floor(now / 1000) - 1 });
    expect(tokenExpiresAt(valid)).toBeGreaterThan(now);
    expect(isTokenExpired(valid, now)).toBe(false);
    expect(isTokenExpired(expired, now)).toBe(true);
    expect(tokenExpiresAt('not-a-jwt')).toBeNull();
  });

  it('有效会话可跨刷新恢复；过期或损坏会话自动清理', () => {
    const valid = fakeJwt({ exp: Math.floor(Date.now() / 1000) + 3600 });
    saveStoredSession(valid, user);
    // WEB-03：新写入只落 sessionStorage，localStorage 不再保存明文 token
    expect(sessionStorage.getItem(SESSION_STORAGE_KEY)).not.toBeNull();
    expect(localStorage.getItem(SESSION_STORAGE_KEY)).toBeNull();
    const restored = loadStoredSession();
    expect(restored?.token).toBe(valid);
    expect(restored?.user.userID).toBe('u1');
    expect(restored?.expiresAt).toBeGreaterThan(Date.now());

    const expired = fakeJwt({ exp: Math.floor(Date.now() / 1000) - 10 });
    sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify({ token: expired, user }));
    expect(loadStoredSession()).toBeNull();
    expect(sessionStorage.getItem(SESSION_STORAGE_KEY)).toBeNull();

    sessionStorage.setItem(SESSION_STORAGE_KEY, '{broken');
    expect(loadStoredSession()).toBeNull();
    expect(sessionStorage.getItem(SESSION_STORAGE_KEY)).toBeNull();
  });

  it('旧版本存在 localStorage 的会话在首次读取时迁移到 sessionStorage 并清除明文', () => {
    const valid = fakeJwt({ exp: Math.floor(Date.now() / 1000) + 3600 });
    localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify({ token: valid, user }));
    expect(loadStoredSession()?.token).toBe(valid);
    expect(localStorage.getItem(SESSION_STORAGE_KEY)).toBeNull();
    expect(sessionStorage.getItem(SESSION_STORAGE_KEY)).not.toBeNull();
  });

  it('没有 exp 的 token 不做本地过期判断；退出只移除会话', () => {
    const noExp = fakeJwt({ UserID: 'u1', PlatformID: 5 });
    saveStoredSession(noExp, user);
    expect(loadStoredSession()?.token).toBe(noExp);
    removeStoredSession();
    expect(sessionStorage.getItem(SESSION_STORAGE_KEY)).toBeNull();
    expect(localStorage.getItem(SESSION_STORAGE_KEY)).toBeNull();
  });

  it('只有明确的鉴权失败才清理登录态，网络/超时错误保留会话', () => {
    expect(isSessionAuthFailure({ errCode: 1507, message: 'token invalid' })).toBe(true);
    expect(isSessionAuthFailure({ errCode: 1501, message: 'token invalid' })).toBe(true);
    expect(isSessionAuthFailure({ errCode: 1502, message: 'token expired' })).toBe(true);
    expect(isSessionAuthFailure({ code: 1506, message: 'kicked' })).toBe(true);
    expect(isSessionAuthFailure(new Error('登录态已失效，请重新登录'))).toBe(true);
    expect(isSessionAuthFailure({ errCode: 401, message: 'Unauthorized' })).toBe(true);
    expect(isSessionAuthFailure(new Error('无法连接服务器，请检查网络'))).toBe(false);
    expect(isSessionAuthFailure({ code: 10003, message: '登录超时' })).toBe(false);
    expect(isSessionAuthFailure(new Error('Network Error'))).toBe(false);
  });
});