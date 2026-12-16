export interface SendFailureDetail {
  /** 错误标识，如 StrangerMsgRejected (1406) */
  label: string;
  /** 面向用户的中文原因说明 */
  reason: string;
}

/** 发送失败但必须保留在消息记录里的本地消息（含消息正文与真实发送时间）。 */
export interface FailedMessageRecord {
  clientMsgID: string;
  conversationID: string;
  sendID: string;
  recvID?: string;
  groupID?: string;
  senderNickname?: string;
  senderFaceURL?: string;
  sessionType: number;
  contentType: number;
  /** 与 MessageData.content 一致：base64(UTF-8 原文/JSON 负载) */
  content: string;
  sendTime: number;
  /** 服务端/内核返回的原始错误文案，如 StrangerMsgRejected (1406) */
  rawError: string;
}

const STORAGE_KEY = 'aim.sendFailures.v1';
const FAILED_MESSAGES_KEY = 'aim.failedMessages.v2';
const KNOWN: Record<number, { name: string; reason: string }> = {
  1406: { name: 'StrangerMsgRejected', reason: '对方已拒绝你的陌生人消息请求，消息未送达' },
  1405: { name: 'StrangerMsgRequestPending', reason: '陌生人消息请求等待对方处理，已达到可发送条数上限' },
  1302: { name: 'BlockedByPeer', reason: '你已被对方加入黑名单，消息未送达' },
  1303: { name: 'NotPeersFriend', reason: '对方仅接收好友消息，消息未送达' },
};

function readMap<T>(key: string): Record<string, T> {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' ? parsed as Record<string, T> : {};
  } catch {
    return {};
  }
}

function writeMap<T>(key: string, map: Record<string, T>, maxEntries = 300): void {
  try {
    const keys = Object.keys(map);
    // 只保留最近 300 条，避免无限增长
    for (const key of keys.slice(0, Math.max(0, keys.length - maxEntries))) delete map[key];
    localStorage.setItem(key, JSON.stringify(map));
  } catch { /* 本地存储不可用时忽略，仅影响刷新后的错误详情回显 */ }
}

export function saveSendFailure(clientMsgID: string, rawError: string): void {
  if (!clientMsgID) return;
  const map = readMap<string>(STORAGE_KEY);
  map[clientMsgID] = rawError || '发送失败';
  writeMap(STORAGE_KEY, map);
}

export function loadSendFailure(clientMsgID: string): string | undefined {
  if (!clientMsgID) return undefined;
  return readMap<string>(STORAGE_KEY)[clientMsgID];
}

export function listSendFailureIDs(): string[] {
  return Object.keys(readMap<string>(STORAGE_KEY));
}

export function clearSendFailure(clientMsgID: string): void {
  const map = readMap<string>(STORAGE_KEY);
  if (!(clientMsgID in map)) return;
  delete map[clientMsgID];
  writeMap(STORAGE_KEY, map);
}

/**
 * 保存发送失败的完整消息记录（不只是错误文案）。
 * Go SDK 在某些失败路径下不会把消息正确写进本地库（或 sendTime 为 0 被
 * 最新一页分页挤出），这里保证切换会话/刷新后仍能从本地记录还原出来。
 */
export function saveFailedMessage(record: FailedMessageRecord): void {
  if (!record.clientMsgID || !record.conversationID) return;
  const map = readMap<FailedMessageRecord>(FAILED_MESSAGES_KEY);
  map[record.clientMsgID] = record;
  const entries = Object.values(map).sort((a, b) => (a.sendTime || 0) - (b.sendTime || 0));
  const kept: Record<string, FailedMessageRecord> = {};
  for (const item of entries.slice(Math.max(0, entries.length - 300))) kept[item.clientMsgID] = item;
  writeMap(FAILED_MESSAGES_KEY, kept, 300);
}

export function listFailedMessages(conversationID: string, sendID?: string): FailedMessageRecord[] {
  const map = readMap<FailedMessageRecord>(FAILED_MESSAGES_KEY);
  return Object.values(map)
    .filter((item) => Boolean(item) && item.conversationID === conversationID && (!sendID || item.sendID === sendID))
    .sort((a, b) => (a.sendTime || 0) - (b.sendTime || 0));
}

export function clearFailedMessage(clientMsgID: string): void {
  const map = readMap<FailedMessageRecord>(FAILED_MESSAGES_KEY);
  if (!(clientMsgID in map)) return;
  delete map[clientMsgID];
  writeMap(FAILED_MESSAGES_KEY, map);
}

/** 把服务端/内核错误文案格式化为错误标识 + 中文原因 */
export function describeSendFailure(raw?: string): SendFailureDetail {
  const text = (raw || '').trim() || '发送失败';
  const codeMatch = text.match(/\((\d{3,6})\)/) || text.match(/\b(1\d{3}|5\d{2})\b/);
  const code = codeMatch ? Number(codeMatch[1]) : undefined;
  const known = code !== undefined ? KNOWN[code] : undefined;
  if (known) return { label: `${known.name} (${code})`, reason: known.reason };
  // 有些返回只带错误名没带错误码，按错误名补齐
  for (const [num, item] of Object.entries(KNOWN)) {
    if (text.includes(item.name)) return { label: text.includes(`(${num})`) ? text : `${item.name} (${num})`, reason: item.reason };
  }
  return { label: text, reason: '' };
}