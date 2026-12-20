import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';

function loadFacade() {
  const code = readFileSync(resolve(process.cwd(), 'public/sdk/aim-sdk.js'), 'utf8');
  const sandbox: Record<string, unknown> = {
    console: { log: () => undefined, error: () => undefined, warn: () => undefined },
    setTimeout,
    clearTimeout,
    performance,
    WebAssembly,
    TextEncoder,
    TextDecoder,
  };
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox);
  return sandbox.AIMWasm as {
    dispatch: (payload: unknown) => void;
    on: (type: string, handler: (payload: Record<string, unknown>) => void) => () => void;
    once: (type: string, handler: (payload: Record<string, unknown>) => void) => () => void;
    onPrefix: (prefix: string, handler: (payload: Record<string, unknown>) => void) => () => void;
    onAny: (handler: (payload: Record<string, unknown>) => void) => () => void;
    off: (type: string, handler?: (payload: unknown) => void) => void;
    waitFor: (type: string, options?: { timeoutMs?: number; predicate?: (payload: Record<string, unknown>) => boolean }) => Promise<Record<string, unknown>>;
    getEventStats: () => Record<string, number>;
    getRecentEvents: (limit?: number) => Array<Record<string, unknown>>;
    call: (name: string, ...args: unknown[]) => Promise<unknown>;
  };
}

describe('AIMWasm legacy 门面事件分发', () => {
  it('按 精确 → 前缀 → 通配 分发并隔离异常监听器', () => {
    const sdk = loadFacade();
    const order: string[] = [];
    sdk.on('im.message', () => order.push('exact'));
    sdk.on('im.message', () => { throw new Error('listener boom'); });
    sdk.onPrefix('im.', () => order.push('prefix'));
    sdk.onAny(() => order.push('any'));

    expect(() => sdk.dispatch(JSON.stringify({ event: 'im.message', data: { text: 'hi' } }))).not.toThrow();
    expect(order).toEqual(['exact', 'prefix', 'any']);
    expect(sdk.getEventStats().failed).toBe(1);
    expect(sdk.getEventStats().emitted).toBe(1);
    expect(sdk.getRecentEvents(1)[0].event).toBe('im.message');
  });

  it('支持 once/off 与 waitFor，并兼容对象形式 dispatch', async () => {
    const sdk = loadFacade();
    let onceCount = 0;
    let offCount = 0;
    const off = sdk.on('im.revoke', () => { offCount += 1; });
    sdk.once('im.revoke', () => { onceCount += 1; });
    const pending = sdk.waitFor('im.revoke', { timeoutMs: 500, predicate: (e) => (e.data as { clientMsgID?: string })?.clientMsgID === 'm2' });
    sdk.dispatch({ event: 'im.revoke', data: { clientMsgID: 'm1' } });
    sdk.dispatch({ event: 'im.revoke', data: { clientMsgID: 'm2' } });
    await expect(pending).resolves.toMatchObject({ event: 'im.revoke' });
    expect(onceCount).toBe(1);
    off();
    sdk.dispatch({ event: 'im.revoke', data: { clientMsgID: 'm3' } });
    expect(offCount).toBe(2);
  });

  it('session 撤回调用按 legacy 导出签名透传 conversationID/clientMsgID', async () => {
    const code = readFileSync(resolve(process.cwd(), 'public/sdk/aim-sdk.js'), 'utf8');
    const calls: unknown[][] = [];
    const sandbox: Record<string, unknown> = {
      console: { log: () => undefined, error: () => undefined, warn: () => undefined },
      setTimeout,
      clearTimeout,
      performance,
      WebAssembly,
      TextEncoder,
      TextDecoder,
      revokeMessage: (...args: unknown[]) => { calls.push(args); return Promise.resolve([]); },
    };
    vm.createContext(sandbox);
    vm.runInContext(code, sandbox);
    const sdk = sandbox.AIMWasm as { create: (config: Record<string, unknown>) => { call: (name: string, ...args: unknown[]) => Promise<unknown> } };
    const session = sdk.create({});
    await session.call('revokeMessage', 'conv-1', 'msg-2');
    expect(calls).toHaveLength(1);
    expect(calls[0][1]).toBe('conv-1');
    expect(calls[0][2]).toBe('msg-2');
  });
});