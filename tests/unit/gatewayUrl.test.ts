import { describe, expect, it } from 'vitest';
import { buildGatewayURL, gatewaySubprotocols, WS_SUBPROTOCOL, WS_TOKEN_SUBPROTOCOL_PREFIX } from '../../src/services/aim-client/gateway-url';

const base = { userID: 'u_1', platformID: 5, operationID: 'op-1' };

describe('buildGatewayURL', () => {
  it('不传 token 时 URL 里不出现 token（WEB-02）', () => {
    const url = buildGatewayURL('https://ws.example.com', base);
    expect(url.startsWith('wss://ws.example.com?')).toBe(true);
    expect(url).toContain('sendID=u_1');
    expect(url).toContain('platformID=5');
    expect(url).toContain('sdkType=js');
    expect(url).toContain('isBackground=false');
    expect(url).not.toContain('token');
  });

  it('显式传 token 时保留旧的 query 传递方式（降级路径）', () => {
    const url = buildGatewayURL('http://ws.example.com/', { ...base, token: 'a.b.c' });
    expect(url.startsWith('ws://ws.example.com?')).toBe(true);
    expect(url).toContain('token=a.b.c');
  });

  it('http 转 ws、https 转 wss，并去掉末尾斜杠', () => {
    expect(buildGatewayURL('https://h/ws/', base).startsWith('wss://h/ws?')).toBe(true);
    expect(buildGatewayURL('http://h/ws', base).startsWith('ws://h/ws?')).toBe(true);
  });
});

describe('gatewaySubprotocols', () => {
  it('第一个子协议是服务端会回显的 aim.v1，第二个承载 token', () => {
    expect(gatewaySubprotocols('a.b.c')).toEqual([WS_SUBPROTOCOL, `${WS_TOKEN_SUBPROTOCOL_PREFIX}a.b.c`]);
  });

  it('没有 token 时只协商协议本身', () => {
    expect(gatewaySubprotocols('')).toEqual([WS_SUBPROTOCOL]);
  });
});