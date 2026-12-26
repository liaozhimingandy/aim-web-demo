/**
 * wasm 内核加载适配层。
 *
 * 真正的加载与封装已经放进 SDK 仓库（aim-core-sdk/wasm/js/aim-sdk.js），
 * 前端只用 script 引这个门面，不再自己拼 wasm_exec / wasm 实例化逻辑。
 * 页面侧文件放在 public/sdk 下：aim-sdk.js、aim.wasm、wasm_exec.js、aim-db-bridge.js。
 * 更新时直接下载 SDK 仓库的 aim-sdk-wasm 构件，把解压后版本目录里的这四个文件复制到 public/sdk 即可。
 */

export interface GoSdkError {
  errCode: number;
  errMsg: string;
  operationID?: string;
}

export interface GoSdkEvent {
  event: string;
  errCode: number;
  errMsg: string;
  data?: unknown;
  operationID?: string;
}

interface AIMWasmFacade {
  load(options?: Record<string, unknown>): Promise<void>;
  unwrap<T>(value: unknown): T;
  bindHandler(): void;
  getRuntimeFailure?(): string;
  on?(typeOrListener: string | ((payload: GoSdkEvent) => void), listener?: (payload: GoSdkEvent) => void): () => void;
  onEvent?(typeOrListener: string | ((payload: GoSdkEvent) => void), listener?: (payload: GoSdkEvent) => void): () => void;
  once?(type: string, listener: (payload: GoSdkEvent) => void): () => void;
  onPrefix?(prefix: string, listener: (payload: GoSdkEvent) => void): () => void;
  onAny?(listener: (payload: GoSdkEvent) => void): () => void;
  off?(type?: string, listener?: (payload: GoSdkEvent) => void): void;
  waitFor?(type: string, options?: { timeoutMs?: number; predicate?: (payload: GoSdkEvent) => boolean; signal?: AbortSignal }): Promise<GoSdkEvent>;
  getEventStats?(): Record<string, number>;
  getRecentEvents?(limit?: number): GoSdkEvent[];
  isReady(): boolean;
}

declare const __AIM_SDK_VERSION__: string;
declare const __AIM_SDK_BUILD__: string;

const ASSET_BASE = `${(import.meta.env.BASE_URL || '/').replace(/\/+$/, '')}/sdk`;
// public/sdk/aim-sdk.js 不带内容哈希，会被浏览器/CDN 按静态文件长期缓存。构建时把文件哈希拼到查询串上，
// 保证 SDK 门面升级后旧缓存自动失效（避免运行到旧版 without onAny 的 AIMWasm）。
const SDK_ASSET_VERSION = typeof __AIM_SDK_VERSION__ === 'string' && __AIM_SDK_VERSION__ ? __AIM_SDK_VERSION__ : '2';
// aim.wasm 每次 SDK 发版都会变，用 build-info.json 的版本号做查询串，避免浏览器沿用旧二进制
// （旧二进制不认识新增的 auth.* 方法，会直接返回 unknown method）。
const SDK_WASM_VERSION = typeof __AIM_SDK_BUILD__ === 'string' && __AIM_SDK_BUILD__ ? __AIM_SDK_BUILD__ : SDK_ASSET_VERSION;

function facade(): AIMWasmFacade | undefined {
  return (globalThis as unknown as { AIMWasm?: AIMWasmFacade }).AIMWasm;
}

// aim-sdk.js 每次执行都会生成一份独立的 AIMWasm 实例与 wasm 运行时，重复插入
// <script> 会让多个 Go 内核同时抢同一份全局函数和 IndexedDB。这里做单例：
// 同一时刻只允许一次脚本加载、一次 wasm 启动，失败后才允许重试。
let facadePromise: Promise<AIMWasmFacade> | null = null;
let loadPromise: Promise<void> | null = null;

function ensureFacade(): Promise<AIMWasmFacade> {
  const existing = facade();
  if (existing) return Promise.resolve(existing);
  if (facadePromise) return facadePromise;
  facadePromise = new Promise<AIMWasmFacade>((resolve, reject) => {
    let settled = false;
    let timer = 0;
    let timeout = 0;
    let script: HTMLScriptElement | null = null;
    const cleanup = () => {
      if (timer) window.clearInterval(timer);
      if (timeout) window.clearTimeout(timeout);
      script?.removeEventListener('load', onLoad);
      script?.removeEventListener('error', onError);
    };
    const finish = (loaded: AIMWasmFacade) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(loaded);
    };
    const fail = (error: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      // 失败的脚本标签清掉，下次重试时重新插入一份，避免监听一个已经结束的旧脚本
      if (script && !facade()) script.remove();
      reject(error);
    };
    const check = () => {
      const loaded = facade();
      if (loaded) finish(loaded);
      return Boolean(loaded);
    };
    function onLoad() {
      if (!check()) fail(new Error('aim-sdk.js 未注册 AIMWasm'));
    }
    function onError() {
      fail(new Error('加载 aim-sdk.js 失败'));
    }
    script = document.querySelector<HTMLScriptElement>('script[data-aim-sdk="1"]');
    if (!script) {
      script = document.createElement('script');
      script.src = `${ASSET_BASE}/aim-sdk.js?v=${encodeURIComponent(SDK_ASSET_VERSION)}`;
      script.async = true;
      script.dataset.aimSdk = '1';
      document.head.appendChild(script);
    }
    script.addEventListener('load', onLoad, { once: true });
    script.addEventListener('error', onError, { once: true });
    // 脚本可能已经加载完成（错过 load 事件）或全局属性稍后才挂上，轮询兜底
    if (!check()) {
      timer = window.setInterval(() => {
        if (check() && timer) { window.clearInterval(timer); timer = 0; }
      }, 100);
      timeout = window.setTimeout(() => fail(new Error('加载 aim-sdk.js 超时（30s）')), 30000);
    }
  }).catch((error) => {
    facadePromise = null;
    throw error;
  });
  return facadePromise;
}

export function getRuntimeFailure(): string {
  return facade()?.getRuntimeFailure?.() ?? '';
}

export function loadWasmSdk(): Promise<void> {
  if (loadPromise) return loadPromise;
  loadPromise = (async () => {
    const sdk = await ensureFacade();
    await sdk.load({ assetBase: ASSET_BASE, wasmFile: `aim.wasm?v=${encodeURIComponent(SDK_WASM_VERSION)}` });
  })().catch((error) => {
    loadPromise = null;
    throw error;
  });
  return loadPromise;
}

export function bindEventCallback(handler: (payloadJson: string) => void): () => void {
  const sdk = facade();
  if (!sdk) throw new Error('aim-sdk.js 尚未加载');
  // bindHandler 只向 Go 注册一次全局回调；之后所有订阅都走 SDK 的统一事件分发器，
  // 支持精确事件、前缀事件、通配订阅、once/waitFor 与监听器异常隔离。
  sdk.bindHandler();
  const listener = (payload: GoSdkEvent) => {
    try {
      handler(JSON.stringify(payload));
    } catch {
      // 宿主事件处理异常不能中断 SDK 继续分发其它事件。
    }
  };
  // 兼容新旧门面：新版提供 onAny；旧版 aim-sdk.js（或 CDN 缓存的旧文件）只有 onEvent(fn)。
  if (typeof sdk.onAny === 'function') return sdk.onAny(listener);
  if (typeof sdk.onEvent === 'function') return sdk.onEvent(listener);
  if (typeof sdk.on === 'function') return sdk.on('*', listener);
  throw new Error('aim-sdk.js 事件接口不可用（缺少 onAny/onEvent），请强制刷新页面加载新版 SDK');
}

export function getWasmEventDiagnostics(): { stats: Record<string, number>; recent: GoSdkEvent[] } {
  const sdk = facade();
  if (!sdk) return { stats: {}, recent: [] };
  try {
    return { stats: sdk.getEventStats?.() ?? {}, recent: sdk.getRecentEvents?.(80) ?? [] };
  } catch {
    return { stats: {}, recent: [] };
  }
}

/** Go 侧把返回值包成数组（如 [true]），统一交给门面拆包 */
export function unwrapGoResult<T>(value: unknown): T {
  const sdk = facade();
  if (sdk) return sdk.unwrap<T>(value);
  if (Array.isArray(value) && value.length === 1) return value[0] as T;
  return value as T;
}
