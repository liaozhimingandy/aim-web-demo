/**
 * wasm 内核加载适配层。
 *
 * 真正的加载与封装已经放进 SDK 仓库（aim-core-sdk/wasm/js/aim-sdk.js），
 * 前端只用 script 引这个门面，不再自己拼 wasm_exec / wasm 实例化逻辑。
 * 页面侧文件仍放在 public/sdk 下，与 aim-sdk-core.wasm 一起由
 * scripts/build-sdk-wasm.ps1 生成。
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

function ensureFacade(): Promise<AIMWasmFacade> {
  const existing = facade();
  if (existing) return Promise.resolve(existing);
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = `${ASSET_BASE}/aim-sdk.js`;
    script.async = true;
    script.dataset.aimSdk = '1';
    script.onload = () => {
      const loaded = facade();
      if (loaded) resolve(loaded);
      else reject(new Error('aim-sdk.js 未注册 AIMWasm'));
    };
    script.onerror = () => reject(new Error('加载 aim-sdk.js 失败'));
    document.head.appendChild(script);
  });
}

export function getRuntimeFailure(): string {
  return facade()?.getRuntimeFailure() ?? '';
}

export async function loadWasmSdk(): Promise<void> {
  const sdk = await ensureFacade();
  await sdk.load({ assetBase: ASSET_BASE });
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
