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
  getRuntimeFailure(): string;
  onEvent(listener: (payload: GoSdkEvent) => void): () => void;
  isReady(): boolean;
}

const ASSET_BASE = `${(import.meta.env.BASE_URL || '/').replace(/\/+$/, '')}/sdk`;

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
      script.src = `${ASSET_BASE}/aim-sdk.js`;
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
  return facade()?.getRuntimeFailure() ?? '';
}

export function loadWasmSdk(): Promise<void> {
  if (loadPromise) return loadPromise;
  loadPromise = (async () => {
    const sdk = await ensureFacade();
    await sdk.load({ assetBase: ASSET_BASE, wasmFile: 'aim.wasm' });
  })().catch((error) => {
    loadPromise = null;
    throw error;
  });
  return loadPromise;
}

export function bindEventCallback(handler: (payloadJson: string) => void): void {
  const register = (globalThis as Record<string, unknown>).commonEventFunc as
    | ((callback: (json: string) => void) => boolean)
    | undefined;
  if (typeof register !== 'function') throw new Error('wasm SDK 尚未注册 commonEventFunc');
  register(handler);
}

/** Go 侧把返回值包成数组（如 [true]），统一交给门面拆包 */
export function unwrapGoResult<T>(value: unknown): T {
  const sdk = facade();
  if (sdk) return sdk.unwrap<T>(value);
  if (Array.isArray(value) && value.length === 1) return value[0] as T;
  return value as T;
}
