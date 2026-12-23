import axios from 'axios';
import { loadEndpoints } from '../services/aim-client/endpoints';
import { loadStoredSession } from './authSession';

/**
 * 表情素材解析（`/sticker/asset_url`）。
 *
 * Android/iOS 发送的表情消息只带稳定 assetID，不带 url；Web 端要显示就必须用
 * 当前登录 Token 换一个短时效签名地址。这里只做「换地址 + 下载」，不做业务缓存逻辑
 * （缓存见 utils/stickerCache）。
 */

interface AssetURLResponse {
  errCode?: number;
  errMsg?: string;
  data?: { url?: string; expiresIn?: number; status?: string };
}

const inflight = new Map<string, Promise<string | null>>();

function client() {
  return axios.create({ baseURL: loadEndpoints().apiURL, timeout: 15000 });
}

export function resolveStickerURL(assetID: string, thumbnail = false): Promise<string | null> {
  if (!assetID) return Promise.resolve(null);
  const key = `${assetID}#${thumbnail ? 't' : 'f'}`;
  const existing = inflight.get(key);
  if (existing) return existing;
  const task = (async () => {
    const token = loadStoredSession()?.token || '';
    if (!token) return null;
    try {
      const resp = await client().post<AssetURLResponse>(
        '/sticker/asset_url',
        { assetID, thumbnail },
        { headers: { token, Authorization: `Bearer ${token}` } },
      );
      const data = resp.data?.data;
      if (data?.status === 'unavailable') return null;
      return data?.url || null;
    } catch {
      return null;
    } finally {
      // 只做短时间去重，签名地址有有效期，不能长期命中
      setTimeout(() => inflight.delete(key), 30_000);
    }
  })();
  inflight.set(key, task);
  return task;
}

export async function fetchStickerBlob(url: string): Promise<Blob | null> {
  if (!url) return null;
  try {
    const resp = await fetch(url);
    if (!resp.ok) return null;
    const blob = await resp.blob();
    return blob.size > 0 ? blob : null;
  } catch {
    return null;
  }
}