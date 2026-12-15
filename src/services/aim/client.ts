import { AIMClient } from '../aim-client/AIMClient';
import { WasmAIMClient } from '../aim-wasm/WasmAIMClient';

/**
 * 前端只使用 aim-core-sdk 编译出的 wasm 内核（public/sdk/aim-sdk-core.wasm），
 * 不再保留自研 TS 客户端的回退开关：所有网络与本地存储都走 Go SDK。
 *
 * 保留 AIMClient 类型只是为了约束页面调用面（两个实现对外成员一致），
 * 运行时实例永远是 WasmAIMClient。
 */
export const AIM_TRANSPORT = 'wasm' as const;
export const AIM_TRANSPORT_LABEL = 'Go SDK wasm';

export const aimClient = new WasmAIMClient() as unknown as AIMClient;
