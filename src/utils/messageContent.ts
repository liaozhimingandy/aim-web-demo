import type { UploadResult } from '../types/aim';
import { decodeMessageText } from '../services/aim-client/protocol';

/**
 * 消息类型号与 AIM 服务端 constant 保持一致（third_party/aim-protocol/constant）。
 * content 的语义完全由 contentType 决定：
 * - 文本类：content 是 UTF-8 原文；
 * - 媒体/结构化消息：content 是 JSON 对象，字段见下方各 interface。
 */
export const ContentType = {
  TEXT: 101,
  PICTURE: 102,
  VOICE: 103,
  VIDEO: 104,
  FILE: 105,
  AT_TEXT: 106,
  MERGER: 107,
  CARD: 108,
  LOCATION: 109,
  CUSTOM: 110,
  // 以下为协议已保留、当前 UI 仅做兜底展示的类型。
  REVOKE: 111,
  TYPING: 113,
  QUOTE: 114,
  ADVANCED_TEXT: 117,
  MARKDOWN_TEXT: 118,
  COMMON: 200,
} as const;

export interface PictureContent {
  uuid?: string;
  url?: string;
  fileName?: string;
  fileSize?: number;
  fileType?: string;
  width?: number;
  height?: number;
  size?: number;
  type?: string;
  sourcePicture?: { url?: string; width?: number; height?: number; size?: number; type?: string };
}

export interface VoiceContent {
  uuid?: string;
  url?: string;
  sourceUrl?: string;
  fileName?: string;
  duration?: number;
  dataSize?: number;
}

export interface VideoContent {
  uuid?: string;
  videoUrl?: string;
  url?: string;
  fileName?: string;
  duration?: number;
  size?: number;
  snapshotUrl?: string;
}

export interface FileContent {
  uuid?: string;
  url?: string;
  sourceUrl?: string;
  fileUrl?: string;
  fileName?: string;
  fileSize?: number;
  fileType?: string;
}

export interface CardContent {
  userID?: string;
  nickname?: string;
  faceURL?: string;
}

export interface LocationContent {
  latitude?: number | string;
  longitude?: number | string;
  description?: string;
}

/** @ 消息（106）：content 是 JSON，正文在 text，被 @ 的人在 atUserList。 */
export interface AtTextContent {
  text: string;
  atUserList?: string[];
}

/** 表情消息走 110 Custom，用 customType 区分具体形态，避免占用协议保留号。 */
export interface StickerContent {
  customType: 'sticker';
  url: string;
  width?: number;
  height?: number;
  stickerID?: string;
  packageID?: string;
}

function parseJson<T>(content: string): T | undefined {
  try {
    const text = decodeMessageText(content);
    if (!text.trim().startsWith('{')) return undefined;
    return JSON.parse(text) as T;
  } catch {
    return undefined;
  }
}

export const parsePicture = (content: string) => parseJson<PictureContent>(content);
export const parseVoice = (content: string) => parseJson<VoiceContent>(content);
export const parseVideo = (content: string) => parseJson<VideoContent>(content);
export const parseFile = (content: string) => parseJson<FileContent>(content);
export const parseCard = (content: string) => parseJson<CardContent>(content);
export const parseLocation = (content: string) => parseJson<LocationContent>(content);
export function parseSticker(content: string): StickerContent | undefined {
  const value = parseJson<StickerContent>(content);
  return value?.customType === 'sticker' && typeof value.url === 'string' ? value : undefined;
}

/** 通用 JSON 对象解析，供 Custom(110) 等可扩展类型读取自定义字段。 */
export function parseJsonObject(content: string): Record<string, unknown> | undefined {
  return parseJson<Record<string, unknown>>(content);
}

/**
 * @ 消息解析：标准形态是 {"text":"@Local B 看这里","atUserList":["u_local_b"]}。
 * 早期客户端把 @ 消息当纯文本发过，这里对这种历史数据直接当正文展示。
 */
export function parseAtText(content: string): AtTextContent | undefined {
  const raw = decodeMessageText(content).trim();
  if (!raw) return undefined;
  if (!raw.startsWith('{')) return { text: raw };
  try {
    const value = JSON.parse(raw) as AtTextContent;
    if (typeof value?.text !== 'string') return undefined;
    return { text: value.text, atUserList: Array.isArray(value.atUserList) ? value.atUserList : [] };
  } catch {
    return undefined;
  }
}

/** 构造 @ 消息负载，atUserList 使用 "@所有人" 时传 ["AtAllTag"]。 */
export function buildAtTextContent(text: string, atUserList: string[] = []): string {
  return JSON.stringify({ text, atUserList } satisfies AtTextContent);
}

/**
 * 文本类消息解码：base64 -> UTF-8 原文，并兼容历史脏数据。
 * 早期有些发送端把整个消息体序列化后当正文发了，库里存成 {"content":"..."}。
 * 服务端只负责原样存字节，所以兜底只能放在客户端。
 */
export function decodeTextContent(content: string): string {
  if (!content) return '';
  // Go SDK / 新版发送端：content 已经是 {"content":"..."} 形态，无需 base64 解码
  const direct = normalizeTextPayload(content);
  if (direct !== content) return direct;
  const decoded = decodeMessageText(content);
  if (!decoded) return content;
  return normalizeTextPayload(decoded) || decoded;
}

/** 已经是明文文本时（例如会话列表的 msgInfo.content）只做脏数据解包，不再尝试 base64 解码。 */
export function normalizeTextPayload(text: string): string {
  const trimmed = text.trim();
  if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) return text;
  try {
    const parsed = JSON.parse(trimmed) as Record<string, unknown>;
    const keys = Object.keys(parsed);
    if (keys.length === 1 && keys[0] === 'content' && typeof parsed.content === 'string') return parsed.content;
  } catch {
    // 不是 JSON，按原文展示。
  }
  return text;
}

/** 图片消息：同时写 url 与 sourcePicture.url，兼容按标准结构解析的客户端。 */
export async function buildPictureContent(file: File, uploaded: UploadResult): Promise<string> {
  const { width, height } = await measureImage(file);
  const source = { url: uploaded.url, width, height, size: uploaded.size, type: uploaded.contentType || 'image/*' };
  return JSON.stringify({
    uuid: newUUID(),
    url: uploaded.url,
    fileName: uploaded.name,
    fileSize: uploaded.size,
    fileType: uploaded.contentType,
    width,
    height,
    size: uploaded.size,
    type: uploaded.contentType || 'image/*',
    sourcePicture: source,
  } satisfies PictureContent);
}

/** 普通文件消息：contentType 105，不再使用历史上的 150。 */
export function buildFileContent(uploaded: UploadResult): string {
  return JSON.stringify({
    uuid: newUUID(),
    url: uploaded.url,
    sourceUrl: uploaded.url,
    fileName: uploaded.name,
    fileSize: uploaded.size,
    fileType: uploaded.contentType,
  } satisfies FileContent);
}

/** 语音消息：沿用同一套上传流程，duration 由录音端提供（毫秒）。 */
export function buildVoiceContent(uploaded: UploadResult, duration: number): string {
  return JSON.stringify({
    uuid: newUUID(),
    url: uploaded.url,
    sourceUrl: uploaded.url,
    fileName: uploaded.name,
    dataSize: uploaded.size,
    duration,
  } satisfies VoiceContent);
}

export function buildLocationContent(latitude: number, longitude: number, description = ''): string {
  return JSON.stringify({ latitude, longitude, description } satisfies LocationContent);
}

export function buildCardContent(userID: string, nickname: string, faceURL = ''): string {
  return JSON.stringify({ userID, nickname, faceURL } satisfies CardContent);
}

/** 表情消息：contentType 110，content 内用 customType 标记，图片走同一套对象存储上传。 */
export function buildStickerContent(uploaded: UploadResult, size?: { width: number; height: number }, stickerID?: string): string {
  return JSON.stringify({
    customType: 'sticker',
    url: uploaded.url,
    width: size?.width,
    height: size?.height,
    stickerID,
  } satisfies StickerContent);
}

function newUUID(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return `u-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

async function measureImage(file: File): Promise<{ width: number; height: number }> {
  try {
    const bitmap = await createImageBitmap(file);
    const size = { width: bitmap.width, height: bitmap.height };
    bitmap.close?.();
    return size;
  } catch {
    return { width: 0, height: 0 };
  }
}