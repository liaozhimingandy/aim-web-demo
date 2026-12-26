/**
 * AIM ID Standard 1.0 —— 前端 ID 与消息排序规则。
 *
 * 1) 客户端消息主键（client_msg_id）必须与 SDK / Server 同格式：UUIDv7，
 *    32 位小写十六进制、无短横线。Web 端不再使用 `c<Date.now()><rand>` 这类自定义格式，
 *    否则同一个"待发送消息"在 Web 与移动端会得到两种 ID，服务端幂等键 (conversation_id,
 *    sender_id, client_msg_id) 就挡不住重复发送。
 *
 * 2) 消息顺序以服务端 conversation_seq 为准：
 *    - 已经拿到 seq 的消息：按 seq 升序（同一会话内严格单调）；
 *    - 还没拿到 seq 的本地待发送消息（历史实现会塞 seq=0）：一律排在有 seq 的消息之后，
 *      之间按 sendTime 排序。这样即使本机时钟比服务器快/慢，气泡也不会插到历史消息中间。
 *    - seq 在网络上是字符串（避免 JS 大整数精度问题），比较前必须显式解析。
 */

const HEX = '0123456789abcdef';

/** 生成 UUIDv7（32 位小写十六进制，无短横线），与 Server / SDK Core 完全一致。 */
export function newUUIDv7(): string {
  const ms = Date.now();
  const rand = new Uint8Array(10);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(rand);
  } else {
    for (let i = 0; i < rand.length; i += 1) rand[i] = Math.floor(Math.random() * 256);
  }
  // 48 位毫秒时间戳 + 版本 7 + 12 位随机 + 变体 10 + 62 位随机。
  const b = new Uint8Array(16);
  b[0] = (ms / 2 ** 40) & 0xff;
  b[1] = (ms / 2 ** 32) & 0xff;
  b[2] = (ms / 2 ** 24) & 0xff;
  b[3] = (ms / 2 ** 16) & 0xff;
  b[4] = (ms / 2 ** 8) & 0xff;
  b[5] = ms & 0xff;
  b[6] = 0x70 | (rand[0] & 0x0f);
  b[7] = rand[1];
  for (let i = 0; i < 8; i += 1) b[8 + i] = rand[i + 2];
  b[8] = (b[8] & 0x3f) | 0x80;
  let out = '';
  for (let i = 0; i < 16; i += 1) out += HEX[b[i] >> 4] + HEX[b[i] & 0x0f];
  return out;
}

/** 本地待发送消息的临时 ID：与 client_msg_id 同格式，仅加 local_ 前缀便于日志区分。 */
export function newLocalPendingMsgID(): string {
  return `local_${newUUIDv7()}`;
}

/** 解析 seq：服务端可能下发 number 或 string；0/空值代表"尚未分配序列"。 */
export function parseSeq(value?: number | string | null): number | null {
  const big = parseSeqBig(value);
  if (big === null) return null;
  return Number(big);
}

/**
 * 把 seq 归一化为"十进制字符串"（保持 int64 精度），0/空值/非数字返回 undefined。
 * 入参可能是 number（来自 JSON 解析）或 string（proto int64 标准编码），
 * 统一输出字符串，避免 Web 端在 Number() 转换时把 >2^53 的 seq 舍入。
 */
export function normalizeSeq(value?: number | string | null): string | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  const s = typeof value === 'number'
    ? (Number.isFinite(value) ? String(Math.trunc(value)) : '')
    : String(value).trim();
  if (!/^\d+$/.test(s)) return undefined;
  const trimmed = s.replace(/^0+(?=\d)/, '');
  return trimmed === '0' ? undefined : trimmed;
}

/** 解析 seq 为大整数：用于排序/去重，避免 Number() 的精度丢失。0/空值返回 null。 */
export function parseSeqBig(value?: number | string | null): bigint | null {
  const s = normalizeSeq(value);
  if (s === undefined) return null;
  try {
    return BigInt(s);
  } catch {
    return null;
  }
}

type Orderable = { seq?: number | string | null; sendTime?: number | string; clientMsgID?: string; serverMsgID?: string };

/**
 * 会话内消息排序：有 seq 的按 seq，未分配 seq 的待发送消息永远排在后面（再按时间）。
 * 不使用客户端时间戳作为主排序键。
 */
export function compareMessageOrder(a: Orderable, b: Orderable): number {
  const sa = parseSeqBig(a.seq);
  const sb = parseSeqBig(b.seq);
  if (sa !== null && sb !== null) {
    if (sa !== sb) return sa < sb ? -1 : 1;
  } else if (sa !== null) {
    return -1;
  } else if (sb !== null) {
    return 1;
  }
  const ta = Number(a.sendTime ?? 0);
  const tb = Number(b.sendTime ?? 0);
  if (ta !== tb) return ta - tb;
  return String(a.clientMsgID ?? a.serverMsgID ?? '').localeCompare(String(b.clientMsgID ?? b.serverMsgID ?? ''));
}