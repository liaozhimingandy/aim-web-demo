import { API_URL, BROKER_URL, GATEWAY_URL } from '../../config';

export interface AIMEndpoints {
  apiURL: string;
  gatewayURL: string;
  brokerURL: string;
}

export const ENDPOINT_STORAGE_KEY = 'aim.endpoints.v1';

export const DEFAULT_ENDPOINTS: AIMEndpoints = {
  apiURL: API_URL,
  gatewayURL: GATEWAY_URL,
  brokerURL: BROKER_URL,
};

export const LOCAL_ENDPOINTS: AIMEndpoints = {
  gatewayURL: 'ws://localhost:10001',
  apiURL: 'http://localhost:10002',
  brokerURL: 'http://localhost:3001',
};

const trimSlash = (value: string) => value.trim().replace(/\/+$/, '');

function normalizeApi(value: string, label: string): string {
  let url = value.trim();
  if (!url) throw new Error(`${label}不能为空`);
  if (url.startsWith('/')) return trimSlash(url) || '/';
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(url)) url = `http://${url}`;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') throw new Error('protocol');
    return trimSlash(parsed.toString());
  } catch {
    throw new Error(`${label}需要是 HTTP(S) 地址，例如 http://localhost:10002`);
  }
}

function normalizeGateway(value: string): string {
  let url = value.trim();
  if (!url) throw new Error('Gateway WebSocket 地址不能为空');
  if (url.startsWith('/')) {
    const scheme = location.protocol === 'https:' ? 'wss:' : 'ws:';
    url = `${scheme}//${location.host}${url}`;
  } else {
    if (/^http:\/\//i.test(url)) url = `ws://${url.slice(7)}`;
    if (/^https:\/\//i.test(url)) url = `wss://${url.slice(8)}`;
    if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(url)) {
      const scheme = location.protocol === 'https:' ? 'wss:' : 'ws:';
      url = `${scheme}//${url}`;
    }
  }
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'ws:' && parsed.protocol !== 'wss:') throw new Error('protocol');
    return trimSlash(parsed.toString());
  } catch {
    throw new Error('Gateway 需要是 WebSocket 地址，例如 ws://localhost:10001');
  }
}

export function normalizeEndpoints(input: Partial<AIMEndpoints>): AIMEndpoints {
  return {
    apiURL: normalizeApi(input.apiURL ?? DEFAULT_ENDPOINTS.apiURL, 'API 地址'),
    gatewayURL: normalizeGateway(input.gatewayURL ?? DEFAULT_ENDPOINTS.gatewayURL),
    brokerURL: normalizeApi(input.brokerURL ?? DEFAULT_ENDPOINTS.brokerURL, 'Token Broker 地址'),
  };
}

export function loadEndpoints(): AIMEndpoints {
  try {
    const raw = localStorage.getItem(ENDPOINT_STORAGE_KEY);
    if (!raw) return DEFAULT_ENDPOINTS;
    const parsed = JSON.parse(raw) as Partial<AIMEndpoints>;
    return normalizeEndpoints(parsed);
  } catch {
    return DEFAULT_ENDPOINTS;
  }
}

export function saveEndpoints(endpoints: AIMEndpoints): void {
  localStorage.setItem(ENDPOINT_STORAGE_KEY, JSON.stringify(endpoints));
}

export function resetEndpoints(): AIMEndpoints {
  localStorage.removeItem(ENDPOINT_STORAGE_KEY);
  return DEFAULT_ENDPOINTS;
}
