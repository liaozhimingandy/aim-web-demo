import axios, { type AxiosInstance } from 'axios';
import { PLATFORM_ID } from '../../config';
import { loadEndpoints, type AIMEndpoints } from '../aim-client/endpoints';
import { AIMError } from '../aim-client/AIMClient';
import { bytesToBase64, decodeMessageText, encodeMessageText } from '../aim-client/protocol';
import { conversationPeer, directConversationID } from '../../utils/conversation';
import { loadStoredSession, removeStoredSession, saveStoredSession } from '../../utils/authSession';
import { NOTICE_LABELS } from '../../utils/messageContent';
import { compareMessageOrder, newUUIDv7, parseSeq } from '../../utils/message-order';
import {
  clearFailedMessage, clearSendFailure, listFailedMessages, listSendFailureIDs, loadSendFailure,
  saveFailedMessage, saveSendFailure,
} from '../../utils/sendFailure';
import { bindEventCallback, getWasmEventDiagnostics, loadWasmSdk, unwrapGoResult, type GoSdkEvent } from './sdk';
import type {
  AIMClientOptions, AIMEventMap, AIMUser, BlackUser, ConnectionState, Conversation, Friend, FriendRequest,
  GroupInfo, GroupMember, HistoryPage, MessageData, SearchMessageHit, MessageSearchParams, StrangerMsgRequest, UploadResult,
  UserNameState,
  UserNameSetResult,
  UserNameCheckResult,
} from '../../types/aim';

interface ApiResponse<T> { errCode: number; errMsg: string; errDlt?: string; data: T }

type Listener<K extends keyof AIMEventMap> = (payload: AIMEventMap[K]) => void;

/** sdk_struct.MsgStruct 的 JSON 形态（字段名与 Go 标签严格一致） */
interface SdkMsg {
  clientMsgID: string; serverMsgID?: string; sendID: string; recvID?: string; groupID?: string;
  sessionType: number; contentType: number; content?: string; seq?: number; sendTime?: number;
  createTime?: number; senderNickname?: string; senderFaceUrl?: string; status?: number;
  textElem?: Record<string, unknown>;
  pictureElem?: Record<string, unknown>;
  soundElem?: Record<string, unknown>;
  videoElem?: Record<string, unknown>;
  fileElem?: Record<string, unknown>;
  callRecordElem?: Record<string, unknown>;
  customElem?: Record<string, unknown>;
  quoteElem?: Record<string, unknown>;
  atTextElem?: Record<string, unknown>;
  mergeElem?: Record<string, unknown>;
  isRead?: boolean;
  attachedInfo?: string;
  hasReadTime?: number;
}

/** sdk_struct.LocalConversation 的 JSON 形态 */
interface SdkConversation {
  conversationID: string; conversationType?: number; userID?: string; groupID?: string;
  showName?: string; faceURL?: string; recvMsgOpt?: number; unreadCount?: number;
  latestMsg?: string; latestMsgSendTime?: number; isPinned?: boolean; draftText?: string;
}

const genOperationID = () => `aim-wasm-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
// Go wasm 侧 reject 的是普通对象 {errCode,errMsg}，包装成 AIMError 后错误码在 code 字段
const errorCodeOf = (error: unknown): number | undefined => {
  const e = error as { errCode?: number; code?: number } | null | undefined;
  return e?.errCode ?? e?.code;
};
// AIM ID Standard 1.0：客户端消息主键统一 UUIDv7（与服务端、SDK Core 同格式）。
const genClientMsgID = () => newUUIDv7();

const delay = (ms: number) => new Promise<void>((resolve) => { window.setTimeout(resolve, ms); });

/**
 * 会话最新消息覆盖表：conversationID → 最近一条消息的预览。
 *
 * SDK 的本地会话表在「自己发送消息」后不会刷新 latestMsg/latestMsgSendTime
 * （接收方会刷新），直接读 getAllConversationList 会一直显示上一条旧消息；
 * 因此发送 / 收到 / 本地历史上查到更新的一条时都在这里记一笔，组装会话列表时
 * 取「会话行、本地历史、覆盖表」三者中时间最新的一条。
 */
interface LatestPreview {
  contentType: number;
  content: string;
  sendTime: number;
  clientMsgID?: string;
  serverMsgID?: string;
  sendID?: string;
  recvID?: string;
  groupID?: string;
  senderName?: string;
  sessionType?: number;
  failed?: boolean;
}

/**
 * Go SDK 的 SendMessage 不读 content 字段，而是按 contentType 从对应 *Elem 重新序列化 content。
 * 只传 content 会导致落库 content="null"（接收方看到空消息），因此必须补齐 elem。
 */
function buildSendElem(contentType: number, payload: string): Partial<SdkMsg> {
  const obj = parseJson<Record<string, unknown>>(payload) ?? {};
  const num = (v: unknown) => Number(v ?? 0) || 0;
  const str = (v: unknown) => (typeof v === 'string' ? v : '');
  switch (contentType) {
    case 101:
      return { textElem: { content: payload } };
    case 102: {
      const base = {
        uuid: str(obj.uuid), type: str(obj.type) || str(obj.fileType), size: num(obj.size || obj.fileSize),
        width: num(obj.width), height: num(obj.height), url: str(obj.url) || str(obj.sourceUrl),
      };
      return { pictureElem: { sourcePicture: base, bigPicture: base, snapshotPicture: base } };
    }
    case 103:
      return {
        soundElem: {
          uuid: str(obj.uuid), soundPath: str(obj.url) || str(obj.sourceUrl), sourceUrl: str(obj.url) || str(obj.sourceUrl),
          dataSize: num(obj.fileSize || obj.size), duration: num(obj.duration), soundType: str(obj.fileType) || str(obj.soundType),
        },
      };
    case 104:
      return {
        videoElem: {
          videoPath: str(obj.url) || str(obj.sourceUrl), videoUUID: str(obj.uuid), videoUrl: str(obj.url) || str(obj.sourceUrl),
          videoType: str(obj.fileType), videoSize: num(obj.fileSize || obj.size), duration: num(obj.duration),
          snapshotUrl: str(obj.snapshotUrl), snapshotWidth: num(obj.snapshotWidth), snapshotHeight: num(obj.snapshotHeight),
          snapshotType: str(obj.snapshotType),
        },
      };
    case 105:
      return {
        fileElem: {
          filePath: str(obj.url) || str(obj.sourceUrl), uuid: str(obj.uuid), sourceUrl: str(obj.url) || str(obj.sourceUrl),
          fileName: str(obj.fileName), fileSize: num(obj.fileSize || obj.size), fileType: str(obj.fileType),
        },
      };
    case 110:
      return { customElem: { data: payload, description: str(obj.description) || 'sticker', extension: str(obj.extension) || 'sticker' } };
    case 106:
      return { atTextElem: { text: str(obj.text) || payload, atUserList: Array.isArray(obj.atUserList) ? obj.atUserList : [] } };
    case 107:
      return { mergeElem: obj };
    default:
      return {};
  }
}

const SESSION_SINGLE = 1;
const SESSION_GROUP = 3;
const GROUP_TYPE_NORMAL = 2;

const pick = <T,>(obj: Record<string, unknown> | undefined, ...keys: string[]): T | undefined => {
  if (!obj) return undefined;
  for (const key of keys) {
    if (obj[key] !== undefined && obj[key] !== null) return obj[key] as T;
  }
  return undefined;
};

/**
 * 用 Go SDK 的 wasm 产物做真实客户端：
 * - 连接、登录、会话、历史消息、消息收发全部走 SDK（SDK 自己连 Gateway，自带 IndexedDB 存储）；
 * - 好友/群组/资料/上传这类服务端管理接口仍用 HTTP，和 SDK 内部调的是同一套 API。
 */
export class WasmAIMClient {
  private options: AIMClientOptions;
  private readonly http: AxiosInstance;
  private listeners = new Map<keyof AIMEventMap, Set<(payload: never) => void>>();
  private anyListeners = new Set<(event: keyof AIMEventMap, payload: unknown) => void>();
  private eventCounts = new Map<string, number>();
  private recentSdkEvents: Array<{ event: string; errCode: number; errMsg: string; at: number; data?: unknown }> = [];
  private listenerErrors = 0;
  private token = '';
  private currentUser: AIMUser | null = null;
  private state: ConnectionState = 'idle';
  private sdkReady = false;
  private initPromise: Promise<void> | null = null;
  private connectPromise: Promise<void> | null = null;
  private historyCursor = new Map<string, string>();
  private latestOverrides = new Map<string, LatestPreview>();
  private conversationOverrides = new Map<string, { isPinned?: boolean; recvMsgOpt?: number; draftText?: string; unreadCount?: number }>();
  private connectedAt = 0;
  private connectionWaiters: Array<{ resolve: () => void; reject: (error: Error) => void }> = [];
  lastHeartbeatAt = 0;
  lastError = '';
  reconnectCount = 0;

  constructor(options?: Partial<AIMClientOptions>) {
    const stored = loadEndpoints();
    this.options = {
      apiURL: options?.apiURL ?? stored.apiURL,
      gatewayURL: options?.gatewayURL ?? stored.gatewayURL,
      brokerURL: options?.brokerURL ?? stored.brokerURL,
      platformID: options?.platformID ?? PLATFORM_ID,
      operationID: options?.operationID,
    };
    this.http = axios.create({ baseURL: this.options.apiURL, timeout: 20000 });
  }

  setEndpoints(endpoints: AIMEndpoints): void {
    this.options.apiURL = endpoints.apiURL;
    this.options.gatewayURL = endpoints.gatewayURL;
    this.options.brokerURL = endpoints.brokerURL;
    this.http.defaults.baseURL = endpoints.apiURL;
    if (this.sdkReady) {
      // SDK 的 apiAddr/wsAddr 只在 initSDK 时读取，改端点后必须重登才生效
      this.logout().catch(() => undefined);
    }
  }

  async initialize(): Promise<void> {
    // 无论是否有本地会话，进入登录页面前都先把 wasm 基础运行时（36MB 脚本/wasm/DB 桥）
    // 加载完，避免用户点登录时还停在「SDK 未就绪」；initSDK 留到登录时再调用，
    // 这样在登录页修改连接地址后仍能按新地址初始化内核。
    try {
      await loadWasmSdk();
    } catch (error) {
      // 预加载失败不回退阻塞登录页，点击登录时会重试并把真实错误显示出来
      this.lastError = describeError(error);
    }
    // 使用本地持久化会话恢复登录态：只有 JWT 明确过期或数据损坏时才清理；
    // 网络抖动/内核加载失败不能清空 aim.session，后续 connect 会自动重试。
    const session = loadStoredSession();
    if (session) {
      this.token = session.token;
      this.currentUser = session.user;
    }
  }

  async connect(): Promise<void> {
    if (!this.token || !this.currentUser) throw new AIMError('请先登录', 1001);
    if (this.state === 'connected') return;
    // StrictMode 下 Bootstrap 的 effect 会跑两次，这里做单飞，避免两个 login 同时打到网关
    if (!this.connectPromise) {
      this.connectPromise = (async () => {
        // 恢复缓存会话前先用 HTTP 接口快速校验 token：失效/损坏的 token 在 Gateway 侧会触发 SDK 反复重连，
        // 以往只能等 20s 连接超时才回登录页；预检可在数百毫秒内得到明确错误并清理本地会话。
        await this.preflightSession();
        await this.sdkLogin();
      })().finally(() => { this.connectPromise = null; });
    }
    return this.connectPromise;
  }

  private async preflightSession(): Promise<void> {
    let resp: { data: ApiResponse<{ usersInfo?: Array<Record<string, unknown>> }> };
    try {
      resp = await this.http.post<ApiResponse<{ usersInfo?: Array<Record<string, unknown>> }>>(
        '/user/get_users_info',
        { userIDs: [this.currentUser!.userID] },
        { headers: { operationID: genOperationID(), token: this.token }, timeout: 8000 },
      );
    } catch (error) {
      const status = (error as { response?: { status?: number } })?.response?.status;
      const message = status === 401 || status === 403
        ? '登录态已失效，请重新登录'
        : '无法连接服务器，请检查网络或服务地址';
      this.lastError = message;
      this.setState('error');
      this.emit('error', message);
      throw new AIMError(message, status === 401 || status === 403 ? 1507 : -1);
    }
    const payload = resp.data;
    if (payload.errCode !== 0) {
      const raw = payload.errMsg || '登录态校验失败';
      const tokenRelated = /token|登录态|未登录|未授权/i.test(raw) || (payload.errCode >= 1501 && payload.errCode <= 1507);
      const message = tokenRelated ? `登录态已失效或 Token 无效（${raw}），请重新登录` : raw;
      this.lastError = message;
      this.setState('error');
      this.emit('error', message);
      throw new AIMError(message, tokenRelated ? 1507 : payload.errCode);
    }
    const users = payload.data?.usersInfo ?? [];
    if (!users.some((u) => String(u.userID ?? '') === this.currentUser!.userID)) {
      const message = '登录态已失效：用户不存在或 Token 与用户不匹配，请重新登录';
      this.lastError = message;
      this.setState('error');
      this.emit('error', message);
      throw new AIMError(message, 1507);
    }
  }

  async login(userID: string, nickname?: string): Promise<AIMUser> {
    const resp = await axios.post<ApiResponse<{ token: string; user: AIMUser; isNew: boolean }>>(
      `${this.options.brokerURL}/api/login`, { userID, nickname }, { timeout: 20000 },
    );
    if (resp.data.errCode !== 0 || !resp.data.data?.token) throw new AIMError(resp.data.errMsg || '登录失败', resp.data.errCode);
    this.token = resp.data.data.token;
    this.currentUser = resp.data.data.user;
    this.latestOverrides.clear();
    saveStoredSession(this.token, this.currentUser);
    await this.sdkLogin();
    return this.currentUser;
  }

  async register(userID: string, nickname: string, faceURL = ''): Promise<AIMUser> {
    const resp = await axios.post<ApiResponse<{ token: string; user: AIMUser }>>(
      `${this.options.brokerURL}/api/register`, { userID, nickname, faceURL }, { timeout: 20000 },
    );
    if (resp.data.errCode !== 0 || !resp.data.data?.token) throw new AIMError(resp.data.errMsg || '注册失败', resp.data.errCode);
    this.token = resp.data.data.token;
    this.currentUser = resp.data.data.user;
    this.latestOverrides.clear();
    saveStoredSession(this.token, this.currentUser);
    await this.sdkLogin();
    return this.currentUser;
  }

  async loginWithToken(rawToken: string, userIDHint = ''): Promise<AIMUser> {
    const token = rawToken.trim().replace(/^Bearer\s+/i, '');
    if (!token) throw new AIMError('请填写用户 Token', 1001);

    const claims = decodeJwtPayload(token);
    const claimUserID = typeof claims?.UserID === 'string'
      ? claims.UserID
      : typeof claims?.userID === 'string' ? claims.userID : '';
    const userID = userIDHint.trim() || claimUserID;
    if (!userID) throw new AIMError('无法从 Token 解析用户 ID，请手动填写用户 ID', 1001);

    const claimPlatformID = Number(claims?.PlatformID ?? claims?.platformID ?? 0);
    if (claimPlatformID === 10) {
      throw new AIMError('这是管理员 Token，不能直接登录；请调用 /auth/get_user_token 签发用户 Token', 1001);
    }

    const previousToken = this.token;
    const previousUser = this.currentUser;
    this.token = token;
    this.currentUser = { userID, nickname: userID, faceURL: '' };
    try {
      const users = await this.getUsersInfo([userID]);
      if (!users.length) throw new AIMError(`用户 ${userID} 不存在，请先注册`, 1002);
      this.currentUser = users[0];
    } catch (error) {
      this.token = previousToken;
      this.currentUser = previousUser;
      throw new AIMError(error instanceof Error ? error.message : 'Token 校验失败', 1001);
    }

    this.latestOverrides.clear();
    this.historyCursor.clear();
    saveStoredSession(this.token, this.currentUser);
    await this.sdkLogin();
    return this.currentUser;
  }

  /** 只清本地会话，不调用服务端 logout（服务端 token 已失效时用） */
  clearSession(): void {
    this.token = '';
    this.currentUser = null;
    this.historyCursor.clear();
    this.latestOverrides.clear();
    this.connectedAt = 0;
    removeStoredSession();
    this.setState('disconnected');
  }

  async logout(): Promise<void> {
    if (this.sdkReady) {
      try { await this.goCall('logout', genOperationID()); } catch { /* 退出失败不影响本地清态 */ }
    }
    this.token = '';
    this.currentUser = null;
    this.historyCursor.clear();
    this.latestOverrides.clear();
    this.connectedAt = 0;
    removeStoredSession();
    this.setState('disconnected');
  }

  async disconnect(): Promise<void> {
    if (this.sdkReady) {
      try { await this.goCall('logout', genOperationID()); } catch { /* ignore */ }
    }
    this.setState('disconnected');
  }

  async destroy(): Promise<void> {
    await this.logout();
    this.listeners.clear();
  }

  getConnectionState(): ConnectionState { return this.state; }
  getCurrentUser(): AIMUser | null { return this.currentUser; }
  get tokenValue(): string { return this.token; }
  get gatewayURL(): string { return this.options.gatewayURL; }
  get apiURL(): string { return this.options.apiURL; }
  get brokerURL(): string { return this.options.brokerURL; }

  subscribeEvents<K extends keyof AIMEventMap>(event: K, listener: Listener<K>): () => void {
    if (!this.listeners.has(event)) this.listeners.set(event, new Set());
    this.listeners.get(event)!.add(listener as (payload: never) => void);
    return () => this.listeners.get(event)?.delete(listener as (payload: never) => void);
  }

  unsubscribeEvents<K extends keyof AIMEventMap>(event: K, listener: Listener<K>): void {
    this.listeners.get(event)?.delete(listener as (payload: never) => void);
  }

  /** 订阅所有业务事件（通配），主要用于 DevTools 事件监控与全局埋点。 */
  subscribeAllEvents(listener: (event: keyof AIMEventMap, payload: unknown) => void): () => void {
    this.anyListeners.add(listener);
    return () => this.anyListeners.delete(listener);
  }

  /** 事件分发诊断：SDK 内核事件统计 + Web 业务事件计数与最近内核事件。 */
  getEventDiagnostics(): {
    sdk: { stats: Record<string, number>; recent: GoSdkEvent[] };
    counts: Record<string, number>;
    recent: Array<{ event: string; errCode: number; errMsg: string; at: number; data?: unknown }>;
    listenerErrors: number;
    wildcardListeners: number;
  } {
    return {
      sdk: getWasmEventDiagnostics(),
      counts: Object.fromEntries(this.eventCounts),
      recent: this.recentSdkEvents.slice(-80),
      listenerErrors: this.listenerErrors,
      wildcardListeners: this.anyListeners.size,
    };
  }

  async getConversations(): Promise<Conversation[]> {
    if (!this.currentUser) return [];
    let list: SdkConversation[] = [];
    // 刚收到 OnConnectSuccess 的头几百毫秒，wasm 内核还在加载本地会话库，getAllConversationList
    // 会先返回空数组；不重试的话首屏“暂无会话”会一直挂到 30 秒后的定时刷新。
    const attempts = this.connectedAt && Date.now() - this.connectedAt < 4000 ? 4 : 1;
    for (let i = 0; i < attempts; i += 1) {
      const raw = await this.goCall<string>('getAllConversationList', genOperationID());
      list = parseJson<SdkConversation[]>(raw) ?? [];
      if (list.length > 0 || i === attempts - 1) break;
      await delay(250);
    }
    const conversations = list.map((item) => this.mapConversation(item));
    // 本地保留的发送失败记录也参与会话预览，即使 SDK 会话行/历史未带上它
    for (const c of conversations) {
      const failed = listFailedMessages(c.conversationID, this.currentUser!.userID);
      for (const f of failed) {
        this.rememberLatest(c.conversationID, {
          contentType: f.contentType,
          content: decodeMessageText(f.content) || f.content,
          sendTime: f.sendTime,
          clientMsgID: f.clientMsgID,
          sendID: f.sendID,
          recvID: f.recvID,
          groupID: f.groupID,
          senderName: f.senderNickname,
          sessionType: f.sessionType,
          failed: true,
        });
      }
    }
    const userIDs = new Set<string>();
    const groupIDs = new Set<string>();
    for (const c of conversations) {
      if (c.conversationID.startsWith('si_')) {
        const other = conversationPeer(c.conversationID, this.currentUser!.userID);
        if (other) userIDs.add(other);
      } else if (c.conversationID.startsWith('sg_')) groupIDs.add(c.conversationID.slice(3));
    }
    if (userIDs.size || groupIDs.size) {
      try {
        const [users, groups, friends] = await Promise.all([
          userIDs.size ? this.getUsersInfo([...userIDs]) : Promise.resolve<AIMUser[]>([]),
          groupIDs.size ? this.getGroupsInfo([...groupIDs]) : Promise.resolve<GroupInfo[]>([]),
          userIDs.size ? this.getFriends().catch(() => [] as Friend[]) : Promise.resolve<Friend[]>([]),
        ]);
        const userMap = new Map(users.map((u) => [u.userID, u]));
        const groupMap = new Map(groups.map((g) => [g.groupID, g]));
        const remarkMap = new Map(friends.filter((f) => f.remark).map((f) => [f.friendUserID, f.remark]));
        for (const c of conversations) {
          if (c.conversationID.startsWith('si_')) {
            const other = conversationPeer(c.conversationID, this.currentUser!.userID);
            const u = userMap.get(other);
            if (u) { c.displayName = remarkMap.get(other) || u.nickname || c.displayName; c.faceURL = u.faceURL || c.faceURL; }
          } else if (c.conversationID.startsWith('sg_')) {
            const g = groupMap.get(c.conversationID.slice(3));
            if (g) { c.displayName = g.groupName || c.displayName; c.faceURL = g.faceURL || c.faceURL; }
          }
        }
      } catch { /* 昵称/头像补全失败不影响会话列表 */ }
    }
    // 会话行的 latestMsg 有两个已知问题：发送方本地不更新；有时只有类型没有正文。
    // 统一从本地历史取每个会话真正的最新一条消息，与覆盖表、会话行取时间最新的作为预览。
    await this.fillLatestPreviewFromHistory(conversations);
    return conversations.sort((a, b) => (b.msgInfo?.latestMsgRecvTime ?? 0) - (a.msgInfo?.latestMsgRecvTime ?? 0));
  }

  /** 已知能直接渲染成文案的消息类型；其余（通知类/未知类型）视为需要回查。 */
  private static readonly PREVIEWABLE_TYPES = new Set([
    101, 102, 103, 104, 105, 106, 107, 108, 109, 110, 111, 113, 114, 115, 118, 123, 124,
    // 群通知/好友通知/撤回通知本身就能生成预览文案，不应每次都回查历史消息
    ...Object.keys(NOTICE_LABELS).map(Number),
  ]);

  private static previewUsable(info?: Conversation['msgInfo']): boolean {
    if (!info || !info.contentType) return false;
    const type = Number(info.contentType);
    if (!WasmAIMClient.PREVIEWABLE_TYPES.has(type)) return false;
    if (NOTICE_LABELS[type]) return true;
    if (type === 101) return Boolean(String(info.content ?? '').trim());
    return Boolean(String(info.content ?? '').trim());
  }

  private conversationIDOf(msg: { groupID?: string; sendID?: string; recvID?: string }): string {
    if (msg.groupID) return `sg_${msg.groupID}`;
    const me = this.currentUser?.userID ?? '';
    const sendID = msg.sendID ?? '';
    const recvID = msg.recvID || me;
    if (!sendID || !recvID) return '';
    return directConversationID(sendID, recvID);
  }

  private latestPreviewOfSdkMsg(msg: SdkMsg, fallbackTime = 0): LatestPreview | null {
    const contentType = Number(msg.contentType ?? 0);
    if (!contentType) return null;
    const content = msg.content || elemContent(msg);
    const sendTime = Number(msg.sendTime || msg.createTime || fallbackTime || 0);
    if (!sendTime) return null;
    if (!content.trim() && contentType === 101) return null;
    return {
      contentType,
      content,
      sendTime,
      clientMsgID: msg.clientMsgID || undefined,
      serverMsgID: msg.serverMsgID || undefined,
      sendID: msg.sendID || undefined,
      recvID: msg.recvID || undefined,
      groupID: msg.groupID || undefined,
      senderName: msg.senderNickname || undefined,
      sessionType: Number(msg.sessionType ?? 1),
      failed: Number(msg.status) === 3 || undefined,
    };
  }

  /** 记录一条已知的最新消息；时间更旧的不会覆盖已记录的更新消息。 */
  private rememberLatest(conversationID: string, preview: LatestPreview): LatestPreview {
    if (!conversationID) return preview;
    const existing = this.latestOverrides.get(conversationID);
    if (existing && existing.sendTime > preview.sendTime) return existing;
    this.latestOverrides.set(conversationID, preview);
    return preview;
  }

  /** 把最新一条消息合并进会话的 msgInfo（仅当它比会话行里的更新或会话行缺正文时）。 */
  private applyLatestPreview(conversation: Conversation, preview: LatestPreview): void {
    const currentTime = conversation.msgInfo?.latestMsgRecvTime ?? 0;
    const currentUsable = WasmAIMClient.previewUsable(conversation.msgInfo);
    if (currentUsable && preview.sendTime < currentTime) return;
    if (!currentUsable && preview.sendTime === 0) return;
    conversation.msgInfo = {
      ...(conversation.msgInfo ?? {}),
      serverMsgID: preview.serverMsgID ?? conversation.msgInfo?.serverMsgID,
      clientMsgID: preview.clientMsgID ?? conversation.msgInfo?.clientMsgID,
      sessionType: preview.sessionType ?? conversation.msgInfo?.sessionType,
      sendID: preview.sendID ?? conversation.msgInfo?.sendID,
      recvID: preview.recvID ?? conversation.msgInfo?.recvID,
      groupID: preview.groupID ?? conversation.msgInfo?.groupID,
      senderName: preview.senderName || conversation.msgInfo?.senderName,
      contentType: preview.contentType,
      content: preview.content,
      latestMsgRecvTime: preview.sendTime,
      failed: preview.failed || undefined,
    };
  }

  private async fillLatestPreviewFromHistory(conversations: Conversation[]): Promise<Conversation[]> {
    if (!conversations.length) return conversations;
    // 历史查询走 wasm 单线程运行时，按 4 路分批并发，避免几十个会话同时打满内核。
    const batch = 4;
    for (let i = 0; i < conversations.length; i += batch) {
      await Promise.all(conversations.slice(i, i + batch).map(async (c) => {
        const existing = this.latestOverrides.get(c.conversationID);
        try {
          const raw = await this.goCall<string>('getAdvancedHistoryMessageList', genOperationID(), JSON.stringify({
            conversationID: c.conversationID, startClientMsgID: '', count: 1, viewType: 1,
          }));
          const list = parseJson<{ messageList?: SdkMsg[] }>(raw)?.messageList ?? [];
          const latest = list[list.length - 1];
          if (latest) {
            const preview = this.latestPreviewOfSdkMsg(latest);
            if (preview) {
              const winner = this.rememberLatest(c.conversationID, preview);
              this.applyLatestPreview(c, winner);
              return;
            }
          }
        } catch { /* 回查失败时继续用会话行 / 覆盖表兜底 */ }
        if (existing) this.applyLatestPreview(c, existing);
      }));
    }
    return conversations;
  }

  /**
   * 历史消息分页。返回按时间升序（最旧 → 最新）排列。
   * startClientMsgID 为空表示取最新一页；不为空表示取该条消息之前（更早）的一页。
   * Go SDK 返回的 messageList 本身就是升序，游标必须是第一条（最旧），
   * 之前误取最后一条会导致「加载更多」反复拿到同一页最新消息。
   */
  async getHistoryPage(conversationID: string, startClientMsgID = '', count = 30): Promise<HistoryPage> {
    if (!this.currentUser) return { messages: [], isEnd: true, nextCursor: '' };
    const raw = await this.goCall<string>('getAdvancedHistoryMessageList', genOperationID(), JSON.stringify({
      conversationID, startClientMsgID, count, viewType: 1,
    }));
    const parsed = parseJson<{ messageList?: SdkMsg[]; isEnd?: boolean }>(raw);
    const rawList = parsed?.messageList ?? [];
    const sdkMessages = rawList.map((item) => this.mapMessage(item, 'received'));
    sdkMessages.sort(compareMessages);
    // 下一页游标必须取 SDK 返回的最旧一条本地库消息；不要把仅存在于前端失败记录里的消息当游标
    const nextCursor = sdkMessages[0]?.clientMsgID ?? '';
    const isEnd = Boolean(parsed?.isEnd) || rawList.length < count || !nextCursor;
    if (startClientMsgID) return { messages: sdkMessages, isEnd, nextCursor };

    // 第一页合并本地保存的发送失败消息 + 旧版本里 sendTime=0 被长会话分页挤掉的失败消息，
    // 保证切换会话/刷新后拒收消息仍在消息记录里。
    const byId = new Map<string, MessageData>();
    for (const m of sdkMessages) byId.set(m.clientMsgID, m);
    for (const fm of this.localFailedMessages(conversationID)) {
      const existing = byId.get(fm.clientMsgID);
      byId.set(fm.clientMsgID, existing
        ? { ...existing, ...fm, content: existing.content || fm.content, sendTime: existing.sendTime || fm.sendTime }
        : fm);
    }
    const missingLegacy = listSendFailureIDs().filter((id) => !byId.has(id));
    if (missingLegacy.length) {
      const recovered = await this.recoverLegacyFailedMessages(conversationID, missingLegacy);
      for (const fm of recovered) byId.set(fm.clientMsgID, fm);
    }
    const messages = [...byId.values()].sort(compareMessages);
    return { messages, isEnd, nextCursor };
  }

  private localFailedMessages(conversationID: string): MessageData[] {
    const me = this.currentUser?.userID ?? '';
    return listFailedMessages(conversationID, me).map((record) => ({
      clientMsgID: record.clientMsgID,
      sendID: record.sendID,
      recvID: record.recvID,
      groupID: record.groupID,
      senderNickname: record.senderNickname,
      senderFaceURL: record.senderFaceURL,
      sessionType: record.sessionType,
      contentType: record.contentType,
      content: record.content,
      sendTime: record.sendTime,
      status: 'failed',
      error: record.rawError,
      localOnly: true,
    }));
  }

  /** 兼容旧版本：失败消息写入本地库时 sendTime=0，超过一页的会话会被排到最旧而加载不到。 */
  private async recoverLegacyFailedMessages(conversationID: string, clientMsgIDs: string[]): Promise<MessageData[]> {
    try {
      const raw = await this.goCall<string>('getAdvancedHistoryMessageList', genOperationID(), JSON.stringify({
        conversationID, startClientMsgID: '', count: 500, viewType: 1,
      }));
      const list = parseJson<{ messageList?: SdkMsg[] }>(raw)?.messageList ?? [];
      const wanted = new Set(clientMsgIDs);
      const me = this.currentUser?.userID ?? '';
      const recovered: MessageData[] = [];
      for (const item of list) {
        if (!wanted.has(item.clientMsgID) || String(item.sendID ?? '') !== me) continue;
        const mapped = this.mapMessage(item, 'received');
        const rawError = loadSendFailure(mapped.clientMsgID) ?? '发送失败';
        const failed: MessageData = { ...mapped, status: 'failed', error: rawError };
        recovered.push(failed);
        saveFailedMessage({
          clientMsgID: failed.clientMsgID,
          conversationID,
          sendID: failed.sendID,
          recvID: failed.recvID,
          groupID: failed.groupID,
          senderNickname: failed.senderNickname,
          senderFaceURL: failed.senderFaceURL,
          sessionType: failed.sessionType,
          contentType: failed.contentType,
          content: failed.content,
          sendTime: failed.sendTime,
          rawError,
        });
      }
      return recovered;
    } catch {
      return [];
    }
  }

  async getHistoryMessages(conversationID: string, pageNumber = 1, showNumber = 30): Promise<MessageData[]> {
    if (!this.currentUser) return [];
    const startClientMsgID = pageNumber <= 1 ? '' : (this.historyCursor.get(conversationID) ?? '');
    const page = await this.getHistoryPage(conversationID, startClientMsgID, showNumber);
    if (page.messages.length) this.historyCursor.set(conversationID, page.nextCursor);
    return page.messages;
  }

  async getUsersInfo(userIDs: string[]): Promise<AIMUser[]> {
    if (!userIDs.length) return [];
    const data = await this.request<{ usersInfo?: Array<Record<string, unknown>> }>('/user/get_users_info', { userIDs });
    return (data.usersInfo ?? []).map((u) => ({
      userID: String(u.userID ?? ''), nickname: String(u.nickname ?? ''), faceURL: String(u.faceURL ?? ''),
      createTime: Number(u.createTime ?? 0), userName: String(u.userName ?? ''),
    }));
  }

  /**
   * 读取自己的公开用户名；set=false 表示未设置（空状态，不是错误）。
   * 服务端约定：user_id 一律取自 Token，客户端不传他人身份。
   */
  async getUserName(): Promise<UserNameState> {
    const data = await this.requestGet<{ userName?: string; set?: boolean; userID?: string }>('/user/user_name');
    const userName = String(data?.userName ?? '');
    return { userID: data?.userID, userName, set: Boolean(data?.set) || userName.length > 0 };
  }

  /** 设置或修改自己的用户名；传空串表示清除（释放用户名）。唯一性由服务端与数据库约束保证。 */
  async setUserName(userName: string): Promise<UserNameSetResult> {
    const data = await this.request<UserNameSetResult>('/user/set_user_name', { user_name: userName });
    return { userName: String(data?.userName ?? ''), normalized: data?.normalized };
  }

  /** 用户名可用性检查（交互辅助）；最终以 setUserName 的唯一约束为准。 */
  async checkUserName(userName: string): Promise<UserNameCheckResult> {
    const data = await this.requestGet<{ available?: boolean; reason?: string; normalized?: string }>(
      '/user/check_user_name', { user_name: userName },
    );
    return {
      available: Boolean(data?.available),
      reason: String(data?.reason ?? ''),
      normalized: data?.normalized,
    };
  }

  /** 按用户名精确搜索用户；未命中返回 null（服务端不做模糊扫描）。 */
  async searchByUserName(userName: string): Promise<AIMUser | null> {
    const data = await this.requestGet<{ found?: boolean; user?: Record<string, unknown> }>(
      '/user/search_by_user_name', { user_name: userName },
    );
    if (!data?.found || !data.user) return null;
    const u = data.user;
    return {
      userID: String(u.userID ?? ''),
      nickname: String(u.nickname ?? ''),
      faceURL: String(u.faceURL ?? ''),
      createTime: 0,
      userName: String(u.userName ?? ''),
    };
  }

  async getGroupsInfo(groupIDs: string[]): Promise<GroupInfo[]> {
    if (!groupIDs.length) return [];
    const data = await this.request<{ groupInfos?: GroupInfo[] }>('/group/get_groups_info', { groupIDs });
    return data.groupInfos ?? [];
  }

  /** 自己的陌生人消息策略：0 仅好友 / 1 允许陌生人消息请求 / 2 所有人 */
  async getStrangerMsgPolicy(): Promise<number> {
    const raw = await this.goCall<number | string>('GetStrangerMsgPolicy', genOperationID());
    const value = Number(raw);
    return Number.isFinite(value) ? value : 1;
  }

  async setStrangerMsgPolicy(policy: number): Promise<void> {
    await this.goCall('SetStrangerMsgPolicy', genOperationID(), policy);
  }

  /** statuses：1 待处理（默认） */
  async getStrangerMsgRequests(statuses: number[] = [1]): Promise<StrangerMsgRequest[]> {
    const raw = await this.goCall<string>('GetStrangerMsgRequests', genOperationID(), JSON.stringify({ statuses }));
    // SDK 直接返回 StrangerMsgRequestInfo 数组；兼容被包成 {requests:[...]} 的形态
    const parsed = parseJson<StrangerMsgRequest[] | { requests?: StrangerMsgRequest[] }>(raw);
    const list = Array.isArray(parsed) ? parsed : (parsed?.requests ?? []);
    return list.map((item) => ({
      fromUserID: String(item.fromUserID ?? ''),
      toUserID: item.toUserID ? String(item.toUserID) : undefined,
      status: Number(item.status ?? item.handleResult ?? 1),
      handleResult: item.handleResult,
      createTime: Number(item.createTime ?? 0),
    })).filter((item) => item.fromUserID);
  }

  /** handleResult：1 接受 / 2 拒绝 / 3 屏蔽 */
  async respondStrangerMsgRequest(fromUserID: string, handleResult: number): Promise<void> {
    await this.goCall('RespondStrangerMsgRequest', genOperationID(), JSON.stringify({ fromUserID, handleResult }));
  }

  async updateProfile(patch: { nickname?: string; faceURL?: string }): Promise<void> {
    if (!this.currentUser) throw new AIMError('未登录');
    const userInfo = {
      userID: this.currentUser.userID,
      nickname: patch.nickname ?? this.currentUser.nickname,
      faceURL: patch.faceURL ?? this.currentUser.faceURL,
    };
    await this.request('/user/update_user_info', { userInfo });
    this.currentUser = { ...this.currentUser, ...patch };
    localStorage.setItem('aim.session', JSON.stringify({ token: this.token, user: this.currentUser }));
  }

  async getFriends(): Promise<Friend[]> {
    if (!this.currentUser) return [];
    const data = await this.request<{ friendsInfo?: Array<Friend & { friendUser?: { userID: string; nickname: string; faceURL: string } }> }>(
      '/friend/get_friend_list', { userID: this.currentUser.userID, pagination: { pageNumber: 1, showNumber: 100 } },
    );
    return (data.friendsInfo ?? []).map((f) => ({
      ...f,
      friendUserID: f.friendUserID || f.friendUser?.userID || '',
      friendNickname: f.friendNickname || f.friendUser?.nickname || '',
      friendFaceURL: f.friendFaceURL || f.friendUser?.faceURL || '',
    }));
  }

  async getFriendRequests(): Promise<FriendRequest[]> {
    if (!this.currentUser) return [];
    const data = await this.request<Record<string, unknown>>('/friend/get_friend_apply_list', {
      userID: this.currentUser.userID, pagination: { pageNumber: 1, showNumber: 100 },
    });
    return pick<FriendRequest[]>(data, 'friendRequests', 'FriendRequests') ?? [];
  }

  async addFriend(toUserID: string, reqMsg = '你好，我想加你为好友'): Promise<void> {
    if (!this.currentUser) throw new AIMError('未登录');
    await this.request('/friend/add_friend', { fromUserID: this.currentUser.userID, toUserID, reqMsg });
  }

  async acceptFriendRequest(fromUserID: string, handleResult = 1): Promise<void> {
    if (!this.currentUser) throw new AIMError('未登录');
    await this.request('/friend/add_friend_response', { fromUserID, toUserID: this.currentUser.userID, handleResult });
  }

  async deleteFriend(friendUserID: string): Promise<void> {
    if (!this.currentUser) throw new AIMError('未登录');
    await this.request('/friend/delete_friend', { ownerUserID: this.currentUser.userID, friendUserID });
  }

  async getBlackList(): Promise<BlackUser[]> {
    const raw = await this.goCall<string>('getBlackList', genOperationID());
    const list = typeof raw === 'string' ? parseJson<Array<Record<string, unknown>>>(raw) : raw;
    return (Array.isArray(list) ? list : []).map((item) => ({
      userID: String(item.userID ?? item.blockUserID ?? ''),
      nickname: String(item.nickname ?? ''),
      faceURL: String(item.faceURL ?? ''),
      createTime: Number(item.createTime) || undefined,
      ex: typeof item.ex === 'string' ? item.ex : undefined,
    })).filter((item) => item.userID);
  }

  async addBlack(userID: string, ex = ''): Promise<void> {
    if (!userID.trim()) throw new AIMError('用户 ID 不能为空');
    await this.goCall('addBlack', genOperationID(), userID.trim(), ex);
  }

  async removeBlack(userID: string): Promise<void> {
    if (!userID.trim()) throw new AIMError('用户 ID 不能为空');
    await this.goCall('removeBlack', genOperationID(), userID.trim());
  }

  async createGroup(groupName: string, memberUserIDs: string[]): Promise<GroupInfo> {
    if (!this.currentUser) throw new AIMError('未登录');
    const data = await this.request<{ groupInfo?: GroupInfo }>('/group/create_group', {
      ownerUserID: this.currentUser.userID, memberUserIDs,
      groupInfo: { groupName, groupType: GROUP_TYPE_NORMAL },
    });
    return data.groupInfo ?? { groupID: '', groupName, faceURL: '', ownerUserID: this.currentUser.userID, memberCount: memberUserIDs.length + 1 };
  }

  async getJoinedGroups(): Promise<GroupInfo[]> {
    if (!this.currentUser) return [];
    const data = await this.request<{ groups?: GroupInfo[] }>('/group/get_joined_group_list', {
      fromUserID: this.currentUser.userID, pagination: { pageNumber: 1, showNumber: 100 },
    });
    return data.groups ?? [];
  }

  async getGroupMembers(groupID: string): Promise<GroupMember[]> {
    const data = await this.request<{ members?: GroupMember[] }>('/group/get_group_member_list', {
      groupID, pagination: { pageNumber: 1, showNumber: 200 },
    });
    return data.members ?? [];
  }

  async addGroupMembers(groupID: string, userIDs: string[]): Promise<void> {
    if (!this.currentUser) throw new AIMError('未登录');
    await this.request('/group/invite_user_to_group', { groupID, invitedUserIDs: userIDs, ownerUserID: this.currentUser.userID });
  }

  async quitGroup(groupID: string): Promise<void> {
    if (!this.currentUser) throw new AIMError('未登录');
    await this.request('/group/quit_group', { groupID, userID: this.currentUser.userID });
  }

  async setGroupName(groupID: string, groupName: string): Promise<void> {
    await this.request('/group/set_group_info', { groupInfoForSet: { groupID, groupName } });
  }

  // ---------- 会话管理（Go SDK 本地库 + 服务端同步） ----------
  async setConversation(conversationID: string, patch: { isPinned?: boolean; recvMsgOpt?: number }): Promise<void> {
    const req: Record<string, unknown> = {};
    // 服务端 a2r JSON 绑定对 wrapperspb 使用标量值，直接传 bool / int。
    if (patch.isPinned !== undefined) req.isPinned = patch.isPinned;
    if (patch.recvMsgOpt !== undefined) req.recvMsgOpt = patch.recvMsgOpt;
    await this.goCall('setConversation', genOperationID(), conversationID, JSON.stringify(req));
    const prev = this.conversationOverrides.get(conversationID) ?? {};
    this.conversationOverrides.set(conversationID, { ...prev, ...patch });
  }

  async setConversationDraft(conversationID: string, draftText: string): Promise<void> {
    await this.goCall('setConversationDraft', genOperationID(), conversationID, draftText);
    const prev = this.conversationOverrides.get(conversationID) ?? {};
    this.conversationOverrides.set(conversationID, { ...prev, draftText });
  }

  private clearUnreadOverride(conversationID: string): void {
    const prev = this.conversationOverrides.get(conversationID);
    if (!prev || prev.unreadCount === undefined) return;
    const next = { ...prev };
    delete next.unreadCount;
    if (Object.keys(next).length) this.conversationOverrides.set(conversationID, next);
    else this.conversationOverrides.delete(conversationID);
  }

  async hideConversation(conversationID: string): Promise<void> {
    await this.goCall('hideConversation', genOperationID(), conversationID);
    this.latestOverrides.delete(conversationID);
    this.conversationOverrides.delete(conversationID);
  }

  async clearConversationMessages(conversationID: string): Promise<void> {
    await this.goCall('clearConversationAndDeleteAllMsg', genOperationID(), conversationID);
    this.latestOverrides.delete(conversationID);
    this.historyCursor.delete(conversationID);
  }

  async markConversationRead(conversationID: string): Promise<void> {
    try {
      await this.goCall('markConversationMessageAsRead', genOperationID(), conversationID);
    } catch (e) {
      console.warn('[aim] markConversationRead failed', conversationID, e);
      throw e;
    }
    const prev = this.conversationOverrides.get(conversationID) ?? {};
    this.conversationOverrides.set(conversationID, { ...prev, unreadCount: 0 });
    // 通知会话列表与未读总数立即刷新，否则已读后角标要等 30 秒轮询才消失
    this.emit('conversation', { conversationID, unreadCount: 0, isPinned: false, recvMsgOpt: 0, displayName: '', faceURL: '' });
  }

  async getTotalUnread(): Promise<number> {
    try {
      const raw = await this.goCall<number | string>('getTotalUnreadMsgCount', genOperationID());
      return Number(raw) || 0;
    } catch {
      return 0;
    }
  }

  async deleteMessageLocal(conversationID: string, clientMsgID: string): Promise<void> {
    await this.goCall('deleteMessageFromLocalStorage', genOperationID(), conversationID, clientMsgID);
  }

  async revokeMessage(conversationID: string, clientMsgID: string): Promise<void> {
    await this.goCall('revokeMessage', genOperationID(), conversationID, clientMsgID);
  }

  async deleteMessage(conversationID: string, clientMsgID: string): Promise<void> {
    await this.goCall('deleteMessage', genOperationID(), conversationID, clientMsgID);
  }

  async searchMessages(params: MessageSearchParams): Promise<SearchMessageHit[]> {
    const payload = {
      ...params,
      keywordList: params.keywordList.filter(Boolean),
      pageIndex: params.pageIndex ?? 1,
      count: params.count ?? 50,
    };
    if (!payload.keywordList.length && !payload.messageTypeList?.length) return [];
    const raw = await this.goCall<string>('searchLocalMessages', genOperationID(), JSON.stringify(payload));
    const parsed = parseJson<{ searchResultItems?: Array<{ conversationID?: string; showName?: string; messageList?: SdkMsg[] }> }>(raw);
    const hits: SearchMessageHit[] = [];
    for (const group of parsed?.searchResultItems ?? []) {
      for (const item of group.messageList ?? []) {
        hits.push({
          conversationID: group.conversationID || item.groupID ? (group.conversationID || `sg_${item.groupID}`) : '',
          showName: group.showName,
          message: this.mapMessage(item, 'received'),
        });
      }
    }
    return hits.sort((a, b) => b.message.sendTime - a.message.sendTime);
  }

  // ---------- 好友备注 ----------
  async updateFriendRemark(friendUserID: string, remark: string): Promise<void> {
    if (!this.currentUser) throw new AIMError('未登录');
    await this.request('/friend/set_friend_remark', {
      ownerUserID: this.currentUser.userID,
      friendUserID,
      remark: remark.trim(),
    });
  }

  /** 服务端好友个性化：备注、置顶、Ex（对应 SDK UpdateFriends / Server update_friends） */
  async updateFriendProfile(friendUserID: string, patch: { remark?: string; isPinned?: boolean; ex?: string }): Promise<void> {
    if (!this.currentUser) throw new AIMError('未登录');
    const req: Record<string, unknown> = {
      ownerUserID: this.currentUser.userID,
      friendUserIDs: [friendUserID],
    };
    if (patch.remark !== undefined) req.remark = patch.remark.trim();
    if (patch.isPinned !== undefined) req.isPinned = patch.isPinned;
    if (patch.ex !== undefined) req.ex = patch.ex;
    await this.request('/friend/update_friends', req);
  }

  // ---------- 群组管理 ----------
  async updateGroup(groupID: string, patch: { groupName?: string; faceURL?: string; introduction?: string; notification?: string }): Promise<void> {
    const groupInfoForSet: Record<string, unknown> = { groupID };
    if (patch.groupName !== undefined) groupInfoForSet.groupName = patch.groupName;
    if (patch.faceURL !== undefined) groupInfoForSet.faceURL = patch.faceURL;
    if (patch.introduction !== undefined) groupInfoForSet.introduction = patch.introduction;
    if (patch.notification !== undefined) groupInfoForSet.notification = patch.notification;
    await this.request('/group/set_group_info', { groupInfoForSet });
  }

  async kickGroupMember(groupID: string, userID: string, reason = ''): Promise<void> {
    await this.request('/group/kick_group', { groupID, kickedUserIDs: [userID], reason });
  }

  async dismissGroup(groupID: string): Promise<void> {
    await this.request('/group/dismiss_group', { groupID, deleteMember: true });
  }

  async setGroupMemberRole(groupID: string, userID: string, roleLevel: number): Promise<void> {
    await this.request('/group/set_group_member_info', { members: [{ groupID, userID, roleLevel }] });
  }

  /** 群主转让：优先走 SDK transferGroupOwner（Go 内核 + Server /group/transfer_group） */
  async transferGroupOwner(groupID: string, newOwnerUserID: string): Promise<void> {
    if (!this.currentUser) throw new AIMError('未登录');
    if (!groupID || !newOwnerUserID) throw new AIMError('群聊或新群主不能为空');
    await this.goCall('transferGroupOwner', genOperationID(), groupID, newOwnerUserID);
  }

  async inviteGroupMembers(groupID: string, userIDs: string[], reason = ''): Promise<void> {
    await this.request('/group/invite_user_to_group', { groupID, reason, invitedUserIDs: userIDs });
  }

  // ---------- 输入状态（走 SDK ChangeInputStates / GetInputStates） ----------
  async changeInputState(conversationID: string, focus: boolean): Promise<void> {
    if (!this.currentUser) return;
    await this.goCall('changeInputStates', genOperationID(), conversationID, Boolean(focus));
  }

  async getInputStates(conversationID: string, userID: string): Promise<number[]> {
    if (!this.currentUser || !conversationID || !userID) return [];
    const raw = await this.goCall<number[] | string>('getInputStates', genOperationID(), conversationID, userID);
    const parsed = typeof raw === 'string' ? parseJson<number[]>(raw) : raw;
    return Array.isArray(parsed) ? parsed.map((n) => Number(n)).filter((n) => Number.isFinite(n)) : [];
  }

  // ---------- 消息转发（走 SDK CreateForwardMessage / CreateMergerMessage） ----------
  private async sendPreparedForward(created: SdkMsg, target: { recvID?: string; groupID?: string }): Promise<MessageData> {
    if (!this.currentUser) throw new AIMError('未登录');
    if (this.state !== 'connected') throw new AIMError('消息服务未连接');
    const isGroup = Boolean(target.groupID);
    const clientMsgID = created.clientMsgID || genClientMsgID();
    const sendTime = Date.now();
    const sdkMsg: SdkMsg = {
      ...created,
      clientMsgID,
      sendID: this.currentUser.userID,
      recvID: target.recvID ?? '',
      groupID: target.groupID ?? '',
      sessionType: isGroup ? SESSION_GROUP : SESSION_SINGLE,
      sendTime,
      createTime: sendTime,
      senderNickname: this.currentUser.nickname,
      senderFaceUrl: this.currentUser.faceURL,
    };
    const sendApi = [102, 103, 104, 105].includes(Number(sdkMsg.contentType)) ? 'sendMessageNotOss' : 'sendMessage';
    const raw = await this.goCall<string>(sendApi, genOperationID(), JSON.stringify(sdkMsg), target.recvID ?? '', target.groupID ?? '', '{}', false);
    const resp = parseJson<SdkMsg>(raw) ?? ({} as SdkMsg);
    const finalSendTime = Number(resp.sendTime) || sendTime;
    // 只吸收服务端回执字段，保留 createForwardMessage/createMergerMessage 生成的内容与 elem，
    // 避免发送回调里的空值/重编码 content 覆盖转发正文。
    const finalMsg: SdkMsg = {
      ...sdkMsg,
      serverMsgID: resp.serverMsgID || sdkMsg.serverMsgID,
      seq: Number(resp.seq) || sdkMsg.seq,
      sendTime: finalSendTime,
      createTime: finalSendTime,
    };
    const mapped = this.mapMessage(finalMsg, 'sent');
    this.rememberLatest(this.conversationIDOf(mapped), {
      contentType: mapped.contentType,
      content: decodeMessageText(mapped.content) || mapped.content,
      sendTime: finalSendTime,
      clientMsgID: mapped.clientMsgID,
      serverMsgID: mapped.serverMsgID,
      sendID: mapped.sendID,
      recvID: target.recvID,
      groupID: target.groupID,
      senderName: mapped.senderNickname,
      sessionType: mapped.sessionType,
    });
    return { ...mapped, isRead: false, hasReadTime: undefined };
  }

  async forwardMessage(message: MessageData, target: { recvID?: string; groupID?: string }): Promise<MessageData> {
    if (!this.currentUser) throw new AIMError('未登录');
    if (!target.recvID && !target.groupID) throw new AIMError('转发目标不能为空');
    const source = this.toSdkMsg(message);
    // SDK 要求只转发发送成功的消息（constant.MsgStatusSendSuccess = 2；1 是发送中）
    source.status = 2;
    const createdRaw = await this.goCall<string | SdkMsg>('createForwardMessage', genOperationID(), JSON.stringify(source));
    const created = typeof createdRaw === 'string' ? parseJson<SdkMsg>(createdRaw) : createdRaw;
    if (!created || !Number(created.contentType)) throw new AIMError('创建转发消息失败');
    return this.sendPreparedForward(created, target);
  }

  async forwardMessages(messages: MessageData[], target: { recvID?: string; groupID?: string }, merged = true): Promise<MessageData[]> {
    if (!this.currentUser) throw new AIMError('未登录');
    if (!messages.length) return [];
    if (messages.length === 1 || !merged) {
      const result: MessageData[] = [];
      for (const m of messages) result.push(await this.forwardMessage(m, target));
      return result;
    }
    const sdkList = messages.map((m) => {
      const sdk = this.toSdkMsg(m);
      sdk.status = 2;
      return sdk;
    });
    const summaries = messages.map((m) => {
      const text = decodeMessageText(m.content) || '';
      if (m.contentType === 102) return '[图片]';
      if (m.contentType === 103) return '[语音]';
      if (m.contentType === 104) return '[视频]';
      if (m.contentType === 105) return '[文件]';
      return (text || '[消息]').slice(0, 80);
    });
    const title = `${this.currentUser.nickname || this.currentUser.userID}的聊天记录`;
    const createdRaw = await this.goCall<string | SdkMsg>('createMergerMessage', genOperationID(), JSON.stringify(sdkList), title, JSON.stringify(summaries));
    const created = typeof createdRaw === 'string' ? parseJson<SdkMsg>(createdRaw) : createdRaw;
    if (!created || !created.mergeElem) throw new AIMError('创建合并转发消息失败');
    return [await this.sendPreparedForward(created, target)];
  }

  // ---------- 引用回复（走 SDK createQuoteMessage，不伪造协议字段） ----------
  async sendQuoteMessage(input: { recvID?: string; groupID?: string; text: string; quoted: MessageData; clientMsgID?: string }): Promise<MessageData> {
    if (!this.currentUser) throw new AIMError('未登录');
    const isGroup = Boolean(input.groupID);
    const quotedSdk = this.toSdkMsg(input.quoted);
    const createdRaw = await this.goCall<string | SdkMsg>('createQuoteMessage', genOperationID(), input.text, JSON.stringify(quotedSdk));
    const created = typeof createdRaw === 'string' ? parseJson<SdkMsg>(createdRaw) : createdRaw;
    if (!created || !created.quoteElem) throw new AIMError('创建引用消息失败');
    const clientMsgID = input.clientMsgID ?? created.clientMsgID ?? genClientMsgID();
    const sendTime = Date.now();
    const sdkMsg: SdkMsg = {
      ...created,
      clientMsgID,
      sendID: this.currentUser.userID,
      recvID: input.recvID ?? '',
      groupID: input.groupID ?? '',
      sessionType: isGroup ? SESSION_GROUP : SESSION_SINGLE,
      sendTime,
      createTime: sendTime,
      senderNickname: this.currentUser.nickname,
      senderFaceUrl: this.currentUser.faceURL,
      contentType: 114,
      quoteElem: created.quoteElem,
    };
    const raw = await this.goCall<string>('sendMessage', genOperationID(), JSON.stringify(sdkMsg), input.recvID ?? '', input.groupID ?? '', '{}', false);
    const resp = parseJson<SdkMsg>(raw) ?? sdkMsg;
    const quoteJson = JSON.stringify(created.quoteElem);
    const result: MessageData = {
      clientMsgID,
      serverMsgID: resp.serverMsgID,
      sendID: sdkMsg.sendID,
      recvID: input.recvID,
      groupID: input.groupID,
      senderNickname: this.currentUser.nickname,
      senderFaceURL: this.currentUser.faceURL,
      sessionType: sdkMsg.sessionType,
      contentType: 114,
      content: bytesToBase64(encodeMessageText(quoteJson)),
      seq: Number(resp.seq) || undefined,
      sendTime: Number(resp.sendTime) || sendTime,
      status: 'sent',
    };
    this.rememberLatest(this.conversationIDOf(result), {
      contentType: 114, content: quoteJson, sendTime: result.sendTime, clientMsgID,
      serverMsgID: result.serverMsgID, sendID: result.sendID, recvID: input.recvID, groupID: input.groupID,
      senderName: this.currentUser.nickname, sessionType: result.sessionType,
    });
    return result;
  }

  private toSdkMsg(message: MessageData): SdkMsg {
    const content = decodeMessageText(message.content) || message.content;
    return {
      clientMsgID: message.clientMsgID,
      serverMsgID: message.serverMsgID,
      sendID: message.sendID,
      recvID: message.recvID ?? '',
      groupID: message.groupID ?? '',
      sessionType: message.sessionType,
      contentType: message.contentType,
      content,
      // AIM ID Standard 1.0：seq 在协议里可能是字符串，回传给 SDK 前统一解析为整数。
      seq: parseSeq(message.seq) ?? 0,
      sendTime: message.sendTime,
      createTime: message.sendTime,
      senderNickname: message.senderNickname,
      senderFaceUrl: message.senderFaceURL,
      status: message.status === 'failed' ? 3 : 1,
      ...buildSendElem(message.contentType, content),
    };
  }

  async sendMessage(input: {
    recvID?: string; groupID?: string; text?: string; contentType?: number; content?: string;
    clientMsgID?: string; timeoutMs?: number;
  }): Promise<MessageData> {
    if (!this.currentUser) throw new AIMError('未登录');
    const isGroup = Boolean(input.groupID);
    const clientMsgID = input.clientMsgID ?? genClientMsgID();
    const contentType = input.contentType ?? 101;
    const payload = input.content !== undefined ? input.content : (input.text ?? '');
    const sendTime = Date.now();
    const message: MessageData = {
      clientMsgID, sendID: this.currentUser.userID, recvID: input.recvID, groupID: input.groupID,
      senderNickname: this.currentUser.nickname, senderFaceURL: this.currentUser.faceURL,
      sessionType: isGroup ? SESSION_GROUP : SESSION_SINGLE, contentType,
      content: bytesToBase64(encodeMessageText(payload)), sendTime, status: 'sending',
    };

    // sdk_struct.MsgStruct：SendMessage 按 contentType 从对应 *Elem 重建 content，故必须带上 elem
    const sdkMsg: SdkMsg = {
      clientMsgID, sendID: message.sendID, recvID: input.recvID ?? '', groupID: input.groupID ?? '',
      sessionType: message.sessionType, contentType, content: payload, sendTime, createTime: sendTime,
      senderNickname: message.senderNickname, senderFaceUrl: message.senderFaceURL,
      ...buildSendElem(contentType, payload),
    };
    const timeoutMs = input.timeoutMs ?? 12000;
    // 图片/语音/视频/文件已在 uploadFile 中直传对象存储并拿到 URL，必须走 SendMessageNotOss
    // 直接发送；SendMessage 会让 Go SDK 再通过 wasmOpen 读取本地文件二次上传（wasm 侧未提供该桥，报 10005）。
    const sendApi = [102, 103, 104, 105].includes(contentType) ? 'sendMessageNotOss' : 'sendMessage';
    let raw: string;
    try {
      if (this.state !== 'connected') throw new AIMError('消息服务未连接');
      raw = await Promise.race([
        this.goCall<string>(sendApi, genOperationID(), JSON.stringify(sdkMsg), input.recvID ?? '', input.groupID ?? '', '{}', false),
        new Promise<string>((_resolve, reject) => window.setTimeout(() => reject(new AIMError('消息发送超时')), timeoutMs)),
      ]);
    } catch (e) {
      // 被陌生人策略 / 黑名单 / 仅好友等拒收时，服务端不会入库，但发送方的消息记录
      // 仍要实事求是地保留这条消息及拒收原因（如 StrangerMsgRejected (1406)）。
      const errMsg = e instanceof Error ? e.message : '发送失败';
      const conversationID = this.conversationIDOf({ groupID: input.groupID, sendID: message.sendID, recvID: input.recvID });
      saveSendFailure(clientMsgID, errMsg);
      // 完整失败消息写入本地存储：即使 SDK 本地库没落这条消息，切换会话/刷新也能还原
      saveFailedMessage({
        clientMsgID,
        conversationID,
        sendID: message.sendID,
        recvID: message.recvID,
        groupID: message.groupID,
        senderNickname: message.senderNickname,
        senderFaceURL: message.senderFaceURL,
        sessionType: message.sessionType,
        contentType,
        content: message.content,
        sendTime,
        rawError: errMsg,
      });
      this.rememberLatest(conversationID, {
        contentType,
        content: payload,
        sendTime,
        clientMsgID,
        sendID: message.sendID,
        recvID: input.recvID,
        groupID: input.groupID,
        senderName: message.senderNickname,
        sessionType: message.sessionType,
        failed: true,
      });
      throw e;
    }
    clearSendFailure(clientMsgID);
    clearFailedMessage(clientMsgID);
    const resp = parseJson<SdkMsg>(raw) ?? ({} as SdkMsg);
    const finalSendTime = Number(resp.sendTime) || sendTime;
    const serverMsgID = resp.serverMsgID || undefined;
    // SDK 发送成功后不会刷新发送方本地会话行的 latestMsg，这里主动记下最新一条，
    // 会话列表刷新时用它覆盖掉旧预览。
    this.rememberLatest(this.conversationIDOf({ groupID: input.groupID, sendID: message.sendID, recvID: input.recvID }), {
      contentType,
      content: payload,
      sendTime: finalSendTime,
      clientMsgID,
      serverMsgID,
      sendID: message.sendID,
      recvID: input.recvID,
      groupID: input.groupID,
      senderName: message.senderNickname,
      sessionType: message.sessionType,
    });
    return {
      ...message,
      serverMsgID,
      seq: resp.seq ? Number(resp.seq) : undefined,
      sendTime: finalSendTime,
      status: 'sent',
    };
  }

  async syncOfflineMessages(conversationIDs: string[]): Promise<MessageData[]> {
    const result: MessageData[] = [];
    for (const id of conversationIDs) result.push(...await this.getHistoryMessages(id, 1, 30));
    return result;
  }

  async uploadFile(file: File, onProgress?: (percent: number) => void): Promise<UploadResult> {
    if (!this.currentUser) throw new AIMError('未登录');
    const name = `${this.currentUser.userID}/${Date.now()}_${file.name.replace(/[^\w.\-]+/g, '_')}`;
    const init = await this.request<{ id: string; url: string; file: string; formData: Record<string, string> }>(
      '/object/initiate_form_data',
      { name, size: file.size, contentType: file.type || 'application/octet-stream', absolute: true },
    );
    const form = new FormData();
    Object.entries(init.formData).forEach(([k, v]) => form.append(k, v));
    form.append(init.file || 'file', file, file.name);
    // 对象存储地址通常是 http://127.0.0.1:10005/aim（与前端不同源），RustFS 未配置 CORS 时
// 浏览器直传会被拦截并报 Network Error。优先走同源 /rustfs 代理（Vite dev/preview 或部署反向代理），
// 代理不可用时再退回直传地址（例如已给 RustFS 配好 CORS 的部署）。
    const candidates = uploadURLCandidates(init.url);
    let uploaded = false;
    let lastError: unknown;
    for (let i = 0; i < candidates.length; i += 1) {
      const uploadURL = candidates[i];
      const usingProxy = i === 0 && candidates.length > 1;
      try {
        const uploadResp = await axios.post(uploadURL, form, {
          timeout: 60000, onUploadProgress: (e) => { if (e.total) onProgress?.(Math.round((e.loaded / e.total) * 100)); },
        });
        const contentType = String(uploadResp.headers?.['content-type'] ?? '').toLowerCase();
        // 静态站点把未知路径回退成 index.html 时 status 也是 200，不能误判为上传成功
        if (uploadResp.status >= 300 || contentType.includes('text/html')) {
          throw new AIMError(`HTTP ${uploadResp.status}${contentType.includes('text/html') ? '（代理未配置）' : ''}`);
        }
        uploaded = true;
        break;
      } catch (error) {
        lastError = error;
        // 代理已经连上对象存储并返回业务错误（如 403/400）时直接暴露真实原因，不再尝试会被 CORS 拦的直传
        const status = (error as { response?: { status?: number } })?.response?.status;
        if (usingProxy && status && ![404, 405, 502, 503].includes(status)) break;
      }
    }
    if (!uploaded) throw new AIMError(`文件上传失败：${describeUploadError(lastError)}`);
    const completed = await this.request<{ url: string }>('/object/complete_form_data', { id: init.id });
    const result: UploadResult = { url: completed.url, name: file.name, size: file.size, contentType: file.type };
    // sha256 是可选校验值：非 HTTPS/localhost 页面没有 crypto.subtle，不能因此让上传整体失败
    result.sha256 = await sha256(file).catch(() => undefined);
    return result;
  }

  async downloadFile(url: string, onProgress?: (percent: number) => void): Promise<Blob> {
    const resp = await axios.get(url, {
      responseType: 'blob',
      timeout: 60000,
      onDownloadProgress: (event) => {
        if (event.total && event.total > 0) onProgress?.(Math.min(99, Math.round((event.loaded / event.total) * 100)));
      },
    });
    return resp.data as Blob;
  }

  // ---------- SDK 运行时 ----------

  private async ensureSdk(): Promise<void> {
    if (this.sdkReady) return;
    if (!this.initPromise) {
      this.initPromise = (async () => {
        await loadWasmSdk();
        bindEventCallback((payloadJson) => this.onSdkEvent(payloadJson));
        const config = {
          systemType: 'web',
          platformID: this.options.platformID ?? PLATFORM_ID,
          apiAddr: this.absoluteApiURL(),
          wsAddr: this.absoluteGatewayURL(),
          dataDir: 'AIM_WEB_SDK',
          logLevel: 5,
          isLogStandardOutput: true,
          logFilePath: '',
          isExternalExtensions: false,
        };
        const ok = unwrapGoResult<boolean>(this.rawCall('initSDK', genOperationID(), JSON.stringify(config)));
        if (!ok) throw new AIMError('initSDK 返回 false，检查 apiAddr/wsAddr 配置');
        this.sdkReady = true;
      })().catch((error) => {
        this.initPromise = null;
        throw error instanceof AIMError ? error : new AIMError(describeError(error));
      });
    }
    return this.initPromise;
  }

  private async sdkLogin(): Promise<void> {
    await this.ensureSdk();
    const wait = this.waitForConnection(20000);
    // 连接等待可能先超时，先挂个兜底 handler，避免未处理的 rejection
    wait.catch(() => undefined);
    this.setState('connecting');
    try {
      // 本地库若残留上一个登录用户，SDK 会认为“已登录”并返回 10102，
      // 此时先 logout 清态再重新 login（切换账号或刷新页面都会遇到）。
      try {
        await this.loginWithTimeout();
      } catch (error) {
        const code = errorCodeOf(error);
        if (code !== 10102) throw error;
        // logout 在未连上 Gateway 时也可能卡住，必须加超时，否则重登路径会一直转圈
        await this.callWithTimeout('logout', [genOperationID()], 8000, '退出登录超时').catch(() => undefined);
        await this.sdkRestartOnRepeat();
        await this.loginWithTimeout();
      }
      await wait;
    } catch (error) {
      this.connectionWaiters.length = 0;
      const code = errorCodeOf(error);
      // 1506/1507：token 被服务端顶掉/注销（例如同一账号在别的窗口或浏览器重新登录），
      // 本地会话已无用，必须回登录页重新签发 token
      if (code === 1506 || code === 1507) {
        this.lastError = code === 1506
          ? '账号已在其他窗口或浏览器重新登录，请重新登录'
          : 'Token 已失效（服务端已注销或已过期），请重新用 Broker 登录获取新 token';
      } else if (code === 10003) {
        // 超时的这一次尝试会在内核里留下悬空连接，同账号再登会被服务端互踢，只能换新内核
        this.lastError = `${describeError(error)}；请刷新页面后重试`;
      } else {
        this.lastError = describeError(error);
      }
      this.setState('error');
      this.emit('error', this.lastError);
      throw error instanceof AIMError ? error : new AIMError(this.lastError, code ?? -1);
    }
  }

  /**
   * Go 侧 login 在 Gateway 不可达 / token 无效时会一直重连不返回，
   * 这里强制加超时，保证登录页的转圈一定能结束并给出可读错误。
   */
  private loginWithTimeout(timeoutMs = 25000): Promise<unknown> {
    return this.callWithTimeout('login', [genOperationID(), this.currentUser!.userID, this.token], timeoutMs, `登录超时：${timeoutMs / 1000}s 内未完成，请检查 Gateway 地址与 Token`);
  }

  /** 任意 Go 调用加硬超时，避免 Go 侧不回调导致前端永久等待 */
  private callWithTimeout(method: string, args: unknown[], timeoutMs: number, message: string): Promise<unknown> {
    return Promise.race([
      this.goCall(method, ...args),
      new Promise((_resolve, reject) => {
        window.setTimeout(() => reject(new AIMError(message, 10003)), timeoutMs);
      }),
    ]);
  }

  /** logout 后给 SDK 一点时间清登录态，再做下一次 login，避免 10102 立即复现 */
  private async sdkRestartOnRepeat(): Promise<void> {
    await new Promise((resolve) => window.setTimeout(resolve, 1500));
  }

  private waitForConnection(timeoutMs: number): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const waiter = { resolve, reject };
      this.connectionWaiters.push(waiter);
      window.setTimeout(() => {
        const index = this.connectionWaiters.indexOf(waiter);
        if (index >= 0) {
          this.connectionWaiters.splice(index, 1);
          reject(new AIMError(`Gateway 连接超时，当前状态 ${this.state}`));
        }
      }, timeoutMs);
    });
  }

  private resolveConnectionWaiters(): void {
    const waiters = this.connectionWaiters.splice(0, this.connectionWaiters.length);
    waiters.forEach((w) => w.resolve());
  }

  private onSdkEvent(payloadJson: string): void {
    let event: GoSdkEvent;
    try { event = JSON.parse(payloadJson) as GoSdkEvent; } catch { return; }
    // 内核事件先落入诊断环形缓冲与计数，再做业务分发；DevTools 可实时看到事件流。
    const eventName = String(event.event || 'unknown');
    this.eventCounts.set(eventName, (this.eventCounts.get(eventName) || 0) + 1);
    this.recentSdkEvents.push({ event: eventName, errCode: Number(event.errCode) || 0, errMsg: String(event.errMsg || ''), at: Date.now(), data: event.data });
    if (this.recentSdkEvents.length > 120) this.recentSdkEvents.splice(0, this.recentSdkEvents.length - 120);
    // 任何内核事件都说明链路还活着，用它刷新「最近心跳」，避免诊断页永远显示“等待中”
    this.lastHeartbeatAt = Date.now();
    this.emit('heartbeat', this.lastHeartbeatAt);
    switch (event.event) {
      case 'OnConnecting':
        this.setState('connecting');
        break;
      case 'OnConnectSuccess':
        this.lastHeartbeatAt = Date.now();
        this.connectedAt = Date.now();
        this.lastError = '';
        this.setState('connected');
        this.resolveConnectionWaiters();
        break;
      case 'OnConnectFailed':
        this.lastError = event.errMsg || '连接失败';
        this.setState('error');
        this.emit('error', this.lastError);
        break;
      case 'OnKickedOffline':
        this.emit('kick', event.errMsg || '账号在其它设备登录');
        break;
      case 'OnUserTokenExpired':
        this.lastError = 'Token 已过期，请重新登录';
        this.setState('error');
        this.emit('sessionExpired', '登录已过期，请重新登录');
        break;
      case 'OnUserTokenInvalid': {
        const reason = typeof event.data === 'string' ? event.data : 'Token 无效';
        this.lastError = reason;
        this.setState('error');
        this.emit('sessionExpired', reason || 'Token 无效，请重新登录');
        break;
      }
      case 'OnTotalUnreadMessageCountChanged': {
        const total = Number(event.data);
        if (Number.isFinite(total)) this.emit('totalUnread', Math.max(0, total));
        break;
      }
      case 'OnRecvNewMessage':
      case 'OnRecvOfflineNewMessage':
      case 'OnRecvOnlineOnlyMessage': {
        const message = typeof event.data === 'string' ? parseJson<SdkMsg>(event.data) : undefined;
        if (message) {
          const mapped = this.mapMessage(message, 'received');
          this.rememberReceived(message);
          this.emit('message', mapped);
        }
        break;
      }
      case 'OnRecvNewMessages':
      case 'OnRecvOfflineNewMessages': {
        const list = typeof event.data === 'string' ? parseJson<SdkMsg[]>(event.data) : undefined;
        (list ?? []).forEach((item) => {
          const mapped = this.mapMessage(item, 'received');
          this.rememberReceived(item);
          // 之前打开过会话会缓存 unreadCount=0 的本地覆盖值；收到对方新消息后必须失效，
          // 否则会被旧的 0 永久盖住，会话列表角标不再出现。
          if (mapped.sendID !== this.currentUser?.userID) {
            const conversationID = this.conversationIDOf(mapped);
            if (conversationID) this.clearUnreadOverride(conversationID);
          }
          this.emit('message', mapped);
        });
        break;
      }
      case 'OnNewRecvMessageRevoked':
      case 'OnRecvMessageRevoked': {
        const raw = typeof event.data === 'string' ? event.data : JSON.stringify(event.data ?? '');
        let parsed: unknown = null;
        try {
          parsed = parseJson<unknown>(raw);
          if (typeof parsed === 'string') parsed = parseJson<unknown>(parsed);
        } catch { parsed = null; }
        if (parsed && typeof parsed === 'object') {
          const rev = parsed as { clientMsgID?: string; serverMsgID?: string; msgID?: string };
          if (rev.clientMsgID || rev.serverMsgID || rev.msgID) {
            this.emit('messageRevoked', { clientMsgID: rev.clientMsgID || '', serverMsgID: rev.serverMsgID || rev.msgID || '' });
          }
        } else {
          const id = raw.replace(/^"|"$/g, '').trim();
          if (id) this.emit('messageRevoked', { clientMsgID: id, serverMsgID: id });
        }
        break;
      }
      case 'OnRecvC2CReadReceipt':
      case 'OnRecvGroupReadReceipt': {
        const isGroupReceipt = event.event === 'OnRecvGroupReadReceipt';
        const rawReceipt = typeof event.data === 'string' ? event.data : '';
        const parsed = parseJson<unknown>(rawReceipt);
        const receiptList = Array.isArray(parsed)
          ? parsed
          : (parsed && typeof parsed === 'object' ? [parsed] : []);
        const list = receiptList as Array<Record<string, unknown>>;
        list.forEach((item) => {
          const ids = Array.isArray(item.msgIDList) ? item.msgIDList.map((v) => String(v)).filter(Boolean) : [];
          this.emit('readReceipt', {
            userID: String(item.userID || ''),
            msgIDList: ids,
            readTime: Number(item.readTime) || Date.now(),
            sessionType: Number(item.sessionType) || (isGroupReceipt ? 2 : 1),
          });
        });
        break;
      }
      case 'OnRecvMessageModified': {
        const raw = parseEventData(event.data) as SdkMsg | undefined;
        if (raw && raw.clientMsgID) {
          const mapped = this.mapMessage(raw, 'received');
          const cid = this.conversationIDOf(raw);
          const preview = this.latestPreviewOfSdkMsg(raw);
          if (cid && preview) this.rememberLatest(cid, preview);
          this.emit('messageModified', mapped);
        }
        break;
      }
      case 'OnMsgDeleted': {
        const raw = parseEventData(event.data);
        let clientMsgID = '';
        if (typeof raw === 'string') clientMsgID = raw.replace(/^"|"$/g, '');
        else if (raw && typeof raw === 'object') {
          const obj = raw as Record<string, unknown>;
          clientMsgID = String(obj.clientMsgID || obj.clientMsgId || '');
        }
        if (clientMsgID) this.emit('messageDeleted', clientMsgID);
        break;
      }
      case 'OnFriendApplicationAdded':
      case 'OnFriendApplicationDeleted':
      case 'OnFriendApplicationAccepted':
      case 'OnFriendApplicationRejected':
      case 'OnFriendAdded':
      case 'OnFriendDeleted':
      case 'OnFriendInfoChanged':
      case 'OnBlackAdded':
      case 'OnBlackDeleted': {
        const map: Record<string, 'requestAdded' | 'requestDeleted' | 'requestAccepted' | 'requestRejected' | 'friendAdded' | 'friendDeleted' | 'friendInfoChanged' | 'blackAdded' | 'blackDeleted'> = {
          OnFriendApplicationAdded: 'requestAdded',
          OnFriendApplicationDeleted: 'requestDeleted',
          OnFriendApplicationAccepted: 'requestAccepted',
          OnFriendApplicationRejected: 'requestRejected',
          OnFriendAdded: 'friendAdded',
          OnFriendDeleted: 'friendDeleted',
          OnFriendInfoChanged: 'friendInfoChanged',
          OnBlackAdded: 'blackAdded',
          OnBlackDeleted: 'blackDeleted',
        };
        this.emit('friend', { type: map[event.event], data: parseEventData(event.data) });
        break;
      }
      case 'OnJoinedGroupAdded':
      case 'OnJoinedGroupDeleted':
      case 'OnGroupInfoChanged':
      case 'OnGroupDismissed':
      case 'OnGroupMemberAdded':
      case 'OnGroupMemberDeleted':
      case 'OnGroupMemberInfoChanged': {
        const map: Record<string, 'joined' | 'left' | 'infoChanged' | 'memberAdded' | 'memberRemoved' | 'memberInfoChanged' | 'dismissed'> = {
          OnJoinedGroupAdded: 'joined',
          OnJoinedGroupDeleted: 'left',
          OnGroupInfoChanged: 'infoChanged',
          OnGroupDismissed: 'dismissed',
          OnGroupMemberAdded: 'memberAdded',
          OnGroupMemberDeleted: 'memberRemoved',
          OnGroupMemberInfoChanged: 'memberInfoChanged',
        };
        const data = parseEventData(event.data);
        this.emit('group', { type: map[event.event], groupID: extractGroupID(data), data });
        break;
      }
      case 'OnSelfInfoUpdated': {
        const parsed = parseEventData(event.data);
        if (this.currentUser && parsed && typeof parsed === 'object') {
          const info = parsed as Partial<AIMUser>;
          const next: AIMUser = {
            ...this.currentUser,
            nickname: typeof info.nickname === 'string' ? info.nickname : this.currentUser.nickname,
            faceURL: typeof info.faceURL === 'string' ? info.faceURL : this.currentUser.faceURL,
            userName: typeof info.userName === 'string' ? info.userName : this.currentUser.userName,
          };
          this.currentUser = next;
          saveStoredSession(this.token, next);
          this.emit('selfInfo', next);
        }
        break;
      }
      case 'OnRecvCustomBusinessMessage':
        this.emit('customBusiness', parseEventData(event.data));
        break;
      case 'OnConversationUserInputStatusChanged': {
        const raw = typeof event.data === 'string' ? parseJson<Record<string, unknown>>(event.data) : undefined;
        if (raw) {
          const platformIDs = Array.isArray(raw.platformIDs) ? raw.platformIDs.map((n) => Number(n)).filter((n) => Number.isFinite(n)) : [];
          this.emit('typing', {
            conversationID: String(raw.conversationID || ''),
            userID: String(raw.userID || ''),
            platformIDs,
            active: platformIDs.length > 0,
            updatedAt: Date.now(),
          });
        }
        break;
      }
      // 登录连接成功后 SDK 才拉取离线消息/会话；本地库可能先为空，需通知当前聊天页重新拉取历史
      case 'OnSyncServerStart':
        break;
      case 'OnSyncServerFinish':
        this.emit('syncFinished', Boolean(event.data));
        break;
      case 'OnSyncServerFailed':
        break;
      case 'OnNewConversation':
      case 'OnConversationChanged': {
        const list = typeof event.data === 'string' ? parseJson<SdkConversation[]>(event.data) : undefined;
        const conversations = (list ?? []).map((raw) => this.mapConversation(raw));
        // 只推送一次事件；会话列表查询 getConversations 会统一补齐缺失的最新消息预览，
        // 避免一次会话变更触发两轮 invalidation 和重复的历史回查、拖慢会话切换。
        conversations.forEach((item) => this.emit('conversation', item));
        break;
      }
      default:
        break;
    }
  }

  private setState(state: ConnectionState): void {
    if (this.state === state) return;
    this.state = state;
    this.emit('connection', state);
  }

  private emit<K extends keyof AIMEventMap>(event: K, payload: AIMEventMap[K]): void {
    // 单个监听器异常不能阻断其它监听器，也不能让内核事件回调抛出到 Go runtime。
    this.listeners.get(event)?.forEach((listener) => {
      try {
        (listener as (payload: AIMEventMap[K]) => void)(payload);
      } catch (error) {
        this.listenerErrors += 1;
        console.warn(`[aim] listener for "${String(event)}" threw`, error);
      }
    });
    this.anyListeners.forEach((listener) => {
      try {
        listener(event, payload);
      } catch (error) {
        this.listenerErrors += 1;
        console.warn('[aim] wildcard listener threw', error);
      }
    });
  }

  private rawCall(name: string, ...args: unknown[]): unknown {
    const fn = (globalThis as Record<string, unknown>)[name];
    if (typeof fn !== 'function') throw new AIMError(`wasm SDK 未就绪：${name}`, 1001);
    return (fn as (...a: unknown[]) => unknown)(...args);
  }

  private async goCall<T>(name: string, ...args: unknown[]): Promise<T> {
    // 页面刷新后 React 可能先于 wasm 启动完成发起查询；这里统一等到内核初始化完成再调用，
    // 避免把“内核还没加载完”误报成“wasm SDK 未就绪：某方法”。
    if (!this.sdkReady) await this.ensureSdk();
    try {
      const result = await Promise.resolve(this.rawCall(name, ...args));
      return unwrapGoResult<T>(result);
    } catch (error) {
      if (error instanceof AIMError) throw error;
      // Go wasm 侧 reject 的是 {errCode, errMsg} 普通对象，统一转成 AIMError，
      // 否则页面只能拿到非 Error 对象、只能显示“未知错误”
      const payload = error as { errCode?: number; errMsg?: string } | null | undefined;
      if (payload && typeof payload === 'object' && typeof payload.errMsg === 'string') {
        throw new AIMError(`${payload.errMsg}${payload.errCode ? ` (${payload.errCode})` : ''}`, payload.errCode ?? -1);
      }
      throw error;
    }
  }

  private absoluteApiURL(): string {
    const api = this.options.apiURL;
    if (/^http/.test(api)) return api;
    return `${window.location.origin}${api.startsWith('/') ? '' : '/'}${api}`;
  }

  private absoluteGatewayURL(): string {
    const gw = this.options.gatewayURL;
    if (/^ws/.test(gw)) return gw;
    const origin = window.location.origin.replace(/^http/, 'ws');
    return `${origin}${gw.startsWith('/') ? '' : '/'}${gw}`;
  }

  private mapMessage(raw: SdkMsg, status: MessageData['status']): MessageData {
    // 历史消息里 Go 侧常把 content 置空、正文放在 textElem/pictureElem 等结构体内，
    // 所以 content 为空时必须回退到 elem 取值，否则气泡显示空白。
    const content = raw.content || elemContent(raw);
    const rawStatus = Number(raw.status ?? 0);
    // Go SDK 本地库把发送失败的消息 status 记为 3（MsgStatusSendFailed）。
    // 历史分页必须保留该状态，否则刷新/重新进入会话后拒收消息会伪装成已送达。
    const failed = rawStatus === 3 || (rawStatus === 0 && status === 'failed');
    const attach = parseJson<{ hasReadTime?: number }>(raw.attachedInfo || '') ?? {};
    const hasReadTime = Number(raw.hasReadTime || attach.hasReadTime) || undefined;
    return {
      clientMsgID: raw.clientMsgID ?? '',
      serverMsgID: raw.serverMsgID || undefined,
      sendID: raw.sendID ?? '',
      recvID: raw.recvID || undefined,
      groupID: raw.groupID || undefined,
      senderNickname: raw.senderNickname ?? '',
      senderFaceURL: raw.senderFaceUrl ?? '',
      sessionType: Number(raw.sessionType ?? 1),
      contentType: Number(raw.contentType ?? 101),
      content: bytesToBase64(encodeMessageText(content)),
      seq: Number(raw.seq) || undefined,
      sendTime: Number(raw.sendTime) || Number(raw.createTime) || Date.now(),
      status: failed ? 'failed' : status,
      error: failed ? (loadSendFailure(raw.clientMsgID ?? '') ?? '发送失败') : undefined,
      isRead: Boolean(raw.isRead || hasReadTime),
      hasReadTime,
    };
  }

  private rememberReceived(message: SdkMsg): void {
    const preview = this.latestPreviewOfSdkMsg(message);
    if (!preview) return;
    const conversationID = this.conversationIDOf(message);
    if (conversationID) {
      this.rememberLatest(conversationID, preview);
      // 已读清零的本地覆盖只应作用于当前已读时刻；收到对方新消息后必须失效，否则会话列表永远不显示未读角标
      if (this.currentUser && message.sendID !== this.currentUser.userID) {
        const override = this.conversationOverrides.get(conversationID);
        if (override && override.unreadCount !== undefined) {
          const next = { ...override };
          delete next.unreadCount;
          this.conversationOverrides.set(conversationID, next);
        }
      }
    }
  }

  private mapConversation(raw: SdkConversation): Conversation {
    let latest: SdkMsg | undefined;
    if (raw.latestMsg) latest = parseJson<SdkMsg>(raw.latestMsg);
    const type = Number(latest?.contentType ?? 0);
    const content = latest ? (latest.content || elemContent(latest)) : '';
    const rowTime = Number(raw.latestMsgSendTime ?? 0);
    const conversation: Conversation = {
      conversationID: raw.conversationID,
      unreadCount: Number(raw.unreadCount ?? 0),
      isPinned: Boolean(raw.isPinned),
      recvMsgOpt: Number(raw.recvMsgOpt ?? 0),
      draftText: raw.draftText || undefined,
      msgInfo: latest ? {
        serverMsgID: latest.serverMsgID,
        clientMsgID: latest.clientMsgID,
        sessionType: latest.sessionType,
        sendID: latest.sendID,
        recvID: latest.recvID,
        groupID: latest.groupID,
        senderName: latest.senderNickname,
        latestMsgRecvTime: rowTime,
        contentType: type,
        content,
        failed: Number(latest?.status) === 3 || undefined,
      } : undefined,
      displayName: raw.showName || raw.conversationID,
      faceURL: raw.faceURL || '',
    };
    const ov = this.conversationOverrides.get(raw.conversationID);
    if (ov) {
      if (ov.isPinned !== undefined) conversation.isPinned = ov.isPinned;
      if (ov.recvMsgOpt !== undefined) conversation.recvMsgOpt = ov.recvMsgOpt;
      if (ov.draftText !== undefined) conversation.draftText = ov.draftText || undefined;
      if (ov.unreadCount !== undefined) conversation.unreadCount = ov.unreadCount;
    }
    // 会话行正文可用时也记入覆盖表（时间更旧则不会覆盖已有更新记录）
    const rowPreview = latest ? this.latestPreviewOfSdkMsg(latest, rowTime) : null;
    const override = rowPreview ? this.rememberLatest(raw.conversationID, rowPreview) : this.latestOverrides.get(raw.conversationID);
    if (override) this.applyLatestPreview(conversation, override);
    return conversation;
  }

  /**
   * GET 请求：与 POST 共用同一 axios 实例、鉴权头与 errCode 校验逻辑。
   * 用户名查询类接口是 GET + query，不能走 POST。
   */
  private async requestGet<T>(path: string, params?: Record<string, string>): Promise<T> {
    if (!this.token) throw new AIMError('缺少登录 token', 1001);
    const resp = await this.http.get<ApiResponse<T>>(path, {
      params,
      headers: { operationID: genOperationID(), token: this.token },
      timeout: 20000,
    });
    const payload = resp.data;
    if (payload.errCode !== 0) throw new AIMError(payload.errMsg || `请求失败 (${payload.errCode})`, payload.errCode);
    return payload.data;
  }

  private async request<T>(path: string, body: unknown): Promise<T> {
    if (!this.token) throw new AIMError('缺少登录 token', 1001);
    const resp = await this.http.post<ApiResponse<T>>(path, body, {
      headers: { operationID: genOperationID(), token: this.token },
      timeout: 20000,
    });
    const payload = resp.data;
    if (payload.errCode !== 0) throw new AIMError(payload.errMsg || `请求失败 (${payload.errCode})`, payload.errCode);
    return payload.data;
  }
}

function parseJson<T>(value: string | undefined): T | undefined {
  if (!value) return undefined;
  try { return JSON.parse(value) as T; } catch { return undefined; }
}

function parseEventData(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  return parseJson<unknown>(value) ?? value;
}

function extractGroupID(data: unknown): string | undefined {
  if (!data || typeof data !== 'object') return undefined;
  const obj = data as Record<string, unknown>;
  const nested = obj.groupInfo as Record<string, unknown> | undefined;
  const id = String(obj.groupID || nested?.groupID || '');
  return id || undefined;
}

/** 返回可尝试的对象存储上传地址：同源代理优先，其次原始地址。 */
function uploadURLCandidates(raw: string): string[] {
  try {
    const url = new URL(raw, window.location.origin);
    if (url.origin === window.location.origin) return [raw];
    const proxied = `${window.location.origin}/rustfs${url.pathname}${url.search}`;
    return [proxied, raw];
  } catch {
    return [raw];
  }
}

function describeUploadError(error: unknown): string {
  if (error instanceof AIMError) return error.message;
  if (error && typeof error === 'object') {
    const e = error as { response?: { status?: number; data?: { message?: string } }; message?: string; code?: string };
    if (e.response?.status) return `HTTP ${e.response.status}${e.response.data?.message ? `：${e.response.data.message}` : ''}`;
    if (e.message === 'Network Error') return '无法连接对象存储（可能是跨源被拦截或存储服务未启动）';
    if (e.message) return e.message;
  }
  return String(error);
}

/** 按发送时间升序排序（seq 在部分 wasm 发送路径下是 0，不能作为主排序键） */
function compareMessages(a: MessageData, b: MessageData): number {
  // AIM ID Standard 1.0：以 conversation_seq 为主序，未分配 seq 的待发送消息排在最后。
  return compareMessageOrder(a, b);
}

/** 从 MsgStruct 的各 *Elem 字段反推正文（content 为空时兜底）。 */
function elemContent(raw: SdkMsg): string {
  const pickObj = (v?: Record<string, unknown>) => (v ? JSON.stringify(v) : '');
  switch (Number(raw.contentType ?? 0)) {
    case 101: return String((raw.textElem as { content?: string } | undefined)?.content ?? '');
    case 102: {
      const p = raw.pictureElem as { sourcePicture?: Record<string, unknown> } | undefined;
      return pickObj(p?.sourcePicture ?? p);
    }
    case 103: return pickObj(raw.soundElem);
    case 104: return pickObj(raw.videoElem);
    case 105: return pickObj(raw.fileElem);
    case 123:
    case 124: return pickObj(raw.callRecordElem);
    case 106: {
      const at = raw.atTextElem as { text?: string; atUserList?: string[] } | undefined;
      return at ? JSON.stringify({ text: at.text || '', atUserList: at.atUserList || [] }) : '';
    }
    case 110: {
      const custom = raw.customElem as { data?: string } | undefined;
      return String(custom?.data ?? '');
    }
    case 107: return pickObj(raw.mergeElem);
    case 114: {
      const quote = raw.quoteElem as Record<string, unknown> | undefined;
      return quote ? JSON.stringify(quote) : '';
    }
    default: return '';
  }
}

function describeError(error: unknown): string {
  if (error instanceof AIMError) return error.message;
  if (error && typeof error === 'object') {
    const payload = error as { errMsg?: string; errCode?: number; message?: string };
    if (payload.errMsg) return `${payload.errMsg}${payload.errCode ? ` (${payload.errCode})` : ''}`;
    if (payload.message) return payload.message;
  }
  return String(error);
}

function decodeJwtPayload(token: string): Record<string, unknown> | null {
  const part = token.split('.')[1];
  if (!part) return null;
  try {
    const base64 = part.replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const bytes = Uint8Array.from(atob(padded), (char) => char.charCodeAt(0));
    return JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>;
  } catch {
    return null;
  }
}

async function sha256(file: File): Promise<string | undefined> {
  // 非安全上下文（如通过局域网 http://192.168.x.x 打开前端）没有 crypto.subtle
  if (!globalThis.crypto?.subtle) return undefined;
  const buffer = await file.arrayBuffer();
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}



