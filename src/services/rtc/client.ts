/**
 * AIM 通话业务客户端：只和 AIM Server 的 /rtc/* 打交道。
 * LiveKit 的 token 由服务端签发，前端不接触 LiveKit API Secret，也不能自选 room。
 */
import axios from 'axios';
import { loadEndpoints } from '../aim-client/endpoints';

interface StoredSession {
  token?: string;
  user?: { userID?: string };
}

export const CallType = { Audio: 1, Video: 2 } as const;
export type CallTypeValue = (typeof CallType)[keyof typeof CallType];

/** 与服务端 rtc_calls.state 一致，另加 SDK 内的本地态。 */
export const CallState = {
  Initiating: 1,
  Ringing: 2,
  Connected: 3,
  Ended: 4,
  Rejected: 5,
  Cancelled: 6,
  Failed: 7,
} as const;

export interface ServerCall {
  callID: string;
  roomName: string;
  callType: number;
  callerID: string;
  calleeID: string;
  callerDevice: string;
  calleeDevice: string;
  state: number;
  endReason: string;
  createTime: number;
  updateTime: number;
  answeredTime: number;
  endTime: number;
}

export interface JoinToken {
  callID: string;
  roomName: string;
  identity: string;
  url: string;
  token: string;
  expiresAt: number;
}

export class RtcError extends Error {
  code: number;

  constructor(message: string, code: number) {
    super(message);
    this.code = code;
  }
}

const DEVICE_KEY = 'aim.deviceID';

/** 设备标识必须稳定：同一设备重连要保持 identity 不变。 */
export function deviceID(): string {
  let id = localStorage.getItem(DEVICE_KEY);
  if (!id) {
    id = `web-${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem(DEVICE_KEY, id);
  }
  return id;
}

function currentToken(): string {
  const raw = localStorage.getItem('aim.session');
  if (!raw) throw new RtcError('未登录', 1001);
  const parsed = JSON.parse(raw) as StoredSession;
  if (!parsed?.token) throw new RtcError('未登录', 1001);
  return parsed.token;
}

async function post<T>(path: string, body: Record<string, unknown>): Promise<T> {
  const token = currentToken();
  const resp = await axios.post<{ errCode: number; errMsg: string; data: T }>(`${loadEndpoints().apiURL}${path}`, body, {
    headers: { token, operationID: `aim-rtc-${Date.now()}` },
    timeout: 15000,
  });
  const payload = resp.data;
  if (payload.errCode !== 0) throw new RtcError(payload.errMsg || `通话接口失败 (${payload.errCode})`, payload.errCode);
  return payload.data;
}

export const rtcApi = {
  startCall: (calleeID: string, callType: number) =>
    post<{ call: ServerCall }>('/rtc/start_call', { calleeID, callType, deviceID: deviceID() }),
  acceptCall: (callID: string) =>
    post<{ call: ServerCall; join: JoinToken }>('/rtc/accept_call', { callID, deviceID: deviceID() }),
  rejectCall: (callID: string, reason = 'rejected') =>
    post<{ call: ServerCall }>('/rtc/reject_call', { callID, reason }),
  cancelCall: (callID: string) => post<{ call: ServerCall }>('/rtc/cancel_call', { callID }),
  endCall: (callID: string, reason = 'hangup') => post<{ call: ServerCall }>('/rtc/end_call', { callID, reason }),
  getCallState: (callID: string) => post<{ call: ServerCall }>('/rtc/get_call_state', { callID }),
  incoming: () => post<{ calls: ServerCall[] }>('/rtc/get_incoming_calls', {}),
  getToken: (callID: string) => post<JoinToken>('/rtc/get_token', { callID, deviceID: deviceID() }),
};
