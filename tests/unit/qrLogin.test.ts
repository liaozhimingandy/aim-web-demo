import { beforeEach, describe, expect, it, vi } from 'vitest';

const post = vi.fn();
const create = vi.fn();

vi.mock('axios', () => ({
  default: {
    create: (config: unknown) => {
      create(config);
      return { post };
    },
  },
}));

vi.mock('../../src/services/aim-client/endpoints', () => ({
  loadEndpoints: () => ({ apiURL: '/api', gatewayURL: 'ws://127.0.0.1:10001', brokerURL: '/broker' }),
}));

const {
  createQrLogin, pollQrLogin, cancelQrLogin, webDeviceID, webDeviceName,
  saveQrCredentials, loadQrCredentials, clearQrCredentials,
} = await import('../../src/services/auth/qrLogin');

const okEnvelope = (data: unknown) => ({ data: { errCode: 0, errMsg: '', data } });

describe('Web 扫码登录服务', () => {
  beforeEach(() => {
    localStorage.clear();
    post.mockReset();
    create.mockReset();
  });

  it('创建二维码时提交 web 设备信息并携带 operationID', async () => {
    post.mockResolvedValueOnce(okEnvelope({
      qr_login_id: 'qr1', qr_code: 'aim://login?ticket=abc', expires_in: 120, poll_interval: 2000, poll_secret: 's1',
    }));

    const result = await createQrLogin();

    expect(result.qr_login_id).toBe('qr1');
    expect(result.qr_code).toContain('ticket=');
    expect(post).toHaveBeenCalledTimes(1);
    const [path, body] = post.mock.calls[0];
    expect(path).toBe('/auth/qr/create');
    expect(body.device_type).toBe('web');
    expect(body.platform).toBe('web');
    expect(String(body.device_id)).toMatch(/^web-[0-9a-f]+$/);
    expect(body.device_name).toBe(webDeviceName());
    // 服务端全局中间件要求每个请求都带 operationID，缺失会返回 1001
    const axiosConfig = create.mock.calls[0][0] as { headers?: Record<string, string>; baseURL?: string };
    expect(axiosConfig.baseURL).toBe('/api');
    expect(axiosConfig.headers?.operationID).toBeTruthy();
  });

  it('同一浏览器复用同一个 device_id，避免重复设备记录', async () => {
    post.mockResolvedValue(okEnvelope({
      qr_login_id: 'qr', qr_code: 'aim://login?ticket=t', expires_in: 120, poll_interval: 2000, poll_secret: 's',
    }));
    const first = webDeviceID();
    const second = webDeviceID();
    expect(first).toBe(second);
    await createQrLogin();
    await createQrLogin();
    expect(post.mock.calls[0][1].device_id).toBe(post.mock.calls[1][1].device_id);
  });

  it('服务端返回非 0 errCode 时抛出可读错误', async () => {
    post.mockResolvedValueOnce({ data: { errCode: 1200, errMsg: '二维码已过期' } });
    await expect(createQrLogin()).rejects.toThrow('二维码已过期');
  });

  it('轮询 COMPLETED 时返回一次性领取的 AIM 令牌', async () => {
    post.mockResolvedValueOnce(okEnvelope({
      status: 'COMPLETED',
      message: '',
      login: {
        user_id: 'u1', device_id: 'web-abc', access_token: 'aim-token', refresh_token: 'refresh',
        token_type: 'Bearer', expires_in: 3600, refresh_expires_in: 7200, platform: 'web', nickname: '测试甲', face_url: '',
      },
    }));

    const result = await pollQrLogin('qr1', 's1');

    expect(post).toHaveBeenCalledWith('/auth/qr/poll', { qr_login_id: 'qr1', poll_secret: 's1' });
    expect(result.status).toBe('COMPLETED');
    expect(result.login?.access_token).toBe('aim-token');
    expect(result.login?.user_id).toBe('u1');
  });

  it('取消失败不抛错（只清理服务端状态）', async () => {
    post.mockRejectedValueOnce(new Error('network'));
    await expect(cancelQrLogin('qr1', 's1')).resolves.toBeUndefined();
  });

  it('保存/读取/清理刷新凭证', () => {
    saveQrCredentials({
      user_id: 'u1', device_id: 'web-abc', access_token: 'a', refresh_token: 'r', token_type: 'Bearer',
      expires_in: 1, refresh_expires_in: 2, platform: 'web', nickname: '测试甲', face_url: '',
    });
    expect(loadQrCredentials()).toMatchObject({ user_id: 'u1', device_id: 'web-abc', refresh_token: 'r' });
    clearQrCredentials();
    expect(loadQrCredentials()).toBeNull();
  });
});
