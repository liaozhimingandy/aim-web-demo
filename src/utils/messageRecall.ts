/** 消息撤回窗口：与 aim-sdk-core 的 RevokeMessage 校验保持一致（2 分钟）。 */
export const RECALL_WINDOW_MS = 2 * 60 * 1000;

export interface RecallableMessageLike {
  sendID: string;
  clientMsgID: string;
  contentType: number;
  sendTime: number;
  status?: string;
}

/**
 * 当前用户是否可以在界面上发起撤回。
 * 最终服务端/内核仍会二次校验；这里提前隐藏/禁用入口，避免点了才报错。
 */
export function canRecallMessage(message: RecallableMessageLike, currentUserID: string, now = Date.now()): boolean {
  if (!currentUserID || message.sendID !== currentUserID) return false;
  if (!message.clientMsgID) return false;
  if (message.contentType === 111) return false; // ContentType.REVOKE
  if (message.status === 'sending' || message.status === 'failed') return false;
  return recallRemainingMs(message, now) > 0;
}

export function recallRemainingMs(message: Pick<RecallableMessageLike, 'sendTime'>, now = Date.now()): number {
  if (!message.sendTime || !Number.isFinite(message.sendTime)) return 0;
  return Math.max(0, message.sendTime + RECALL_WINDOW_MS - now);
}

/** 将剩余毫秒格式化为 m:ss，已过期返回空字符串。 */
export function formatRecallRemaining(remainingMs: number): string {
  if (!Number.isFinite(remainingMs) || remainingMs <= 0) return '';
  const totalSeconds = Math.max(1, Math.ceil(remainingMs / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}