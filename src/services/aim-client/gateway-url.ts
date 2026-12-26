/**
 * Gateway 连接参数拼装（WEB-02）。
 *
 * 浏览器拿不到自定义请求头，所以 token 只能二选一：
 *   1) 放进 URL query —— 会被网关/代理访问日志、Referer、浏览器历史留存；
 *   2) 放进 WebSocket 子协议（"aim.token.<jwt>"）—— 只存在于升级请求头里，
 *      服务端从 Sec-WebSocket-Protocol 取值，URL 保持干净。
 * 这里统一 2) 的拼装，同时保留 1) 的拼装能力给"老网关降级"用。
 */

/** 与服务端 internal/msggateway/constant.go 保持一致。 */
export const WS_SUBPROTOCOL = 'aim.v1';
export const WS_TOKEN_SUBPROTOCOL_PREFIX = 'aim.token.';

export interface GatewayURLParams {
  userID: string;
  /** 传 token 表示走旧握手（token 进 query）；不传表示 token 走子协议。 */
  token?: string;
  platformID: number;
  operationID: string;
  isBackground?: boolean;
  sdkType?: string;
}

/** 把 http(s) Base URL 转成 ws(s)，并拼出 Gateway 首次握手需要的 query。 */
export function buildGatewayURL(gatewayURL: string, params: GatewayURLParams): string {
  const gateway = gatewayURL.replace(/^http/, 'ws').replace(/\/$/, '');
  const query = [
    `sendID=${encodeURIComponent(params.userID)}`,
    ...(params.token ? [`token=${encodeURIComponent(params.token)}`] : []),
    `platformID=${params.platformID}`,
    `operationID=${encodeURIComponent(params.operationID)}`,
    `isBackground=${params.isBackground ? 'true' : 'false'}`,
    `sdkType=${params.sdkType ?? 'js'}`,
  ].join('&');
  return `${gateway}?${query}`;
}

/**
 * 子协议列表：第一个是真正协商的协议（服务端会回显），第二个承载 token。
 * 没有 token 时只协商协议本身，避免发一个空的 "aim.token."。
 */
export function gatewaySubprotocols(token: string): string[] {
  const protocols = [WS_SUBPROTOCOL];
  if (token) protocols.push(`${WS_TOKEN_SUBPROTOCOL_PREFIX}${token}`);
  return protocols;
}