import axios, { type AxiosInstance } from 'axios';
import { PLATFORM_ID } from '../../config';
import { loadEndpoints, type AIMEndpoints } from '../aim-client/endpoints';
import { AIMError } from '../aim-client/AIMClient';
import { bytesToBase64, encodeMessageText } from '../aim-client/protocol';
import { conversationPeer } from '../../utils/conversation';
import { bindEventCallback, loadWasmSdk, unwrapGoResult, type GoSdkEvent } from './sdk';
import type {
  AIMClientOptions, AIMEventMap, AIMUser, ConnectionState, Conversation, Friend, FriendRequest,
  GroupInfo, GroupMember, MessageData, StrangerMsgRequest, UploadResult,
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
}

/** sdk_struct.LocalConversation 的 JSON 形态 */
interface SdkConversation {
  conversationID: string; conversationType?: number; userID?: string; groupID?: string;
  showName?: string; faceURL?: string; recvMsgOpt?: number; unreadCount?: number;
  latestMsg?: string; latestMsgSendTime?: number; isPinned?: boolean;
}

const genOperationID = () => `aim-wasm-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const genClientMsgID = () => `c${Date.now()}${Math.random().toString(36).slice(2, 6)}`;

/**
 * 会话预览兜底缓存：会话 ID → 最近一次确实拿到正文的类型与文本。
 * 本地会话行的 latestMsg 会被 SDK 覆盖成“只有类型、没有正文”的形态，
 * 有了这份缓存，后续刷新不会把已经显示出来的预览再清空。
 */
const previewCache = new Map<string, { contentType: number; content: string }>();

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
  private token = '';
  private currentUser: AIMUser | null = null;
  private state: ConnectionState = 'idle';
  private sdkReady = false;
  private initPromise: Promise<void> | null = null;
  private historyCursor = new Map<string, string>();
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
    const saved = localStorage.getItem('aim.session');
    if (!saved) return;
    try {
      const session = JSON.parse(saved) as { token: string; user: AIMUser };
      if (session.token && session.user?.userID) {
        this.token = session.token;
        this.currentUser = session.user;
      }
    } catch {
      localStorage.removeItem('aim.session');
    }
    // 预热 wasm（36MB），失败不阻塞进入登录页
    loadWasmSdk().catch((error) => { this.lastError = describeError(error); });
  }

  async connect(): Promise<void> {
    if (!this.token || !this.currentUser) throw new AIMError('请先登录', 1001);
    if (this.state === 'connected') return;
    await this.sdkLogin();
  }

  async login(userID: string, nickname?: string): Promise<AIMUser> {
    const resp = await axios.post<ApiResponse<{ token: string; user: AIMUser; isNew: boolean }>>(
      `${this.options.brokerURL}/api/login`, { userID, nickname }, { timeout: 20000 },
    );
    if (resp.data.errCode !== 0 || !resp.data.data?.token) throw new AIMError(resp.data.errMsg || '登录失败', resp.data.errCode);
    this.token = resp.data.data.token;
    this.currentUser = resp.data.data.user;
    localStorage.setItem('aim.session', JSON.stringify({ token: this.token, user: this.currentUser }));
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
    localStorage.setItem('aim.session', JSON.stringify({ token: this.token, user: this.currentUser }));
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

    localStorage.setItem('aim.session', JSON.stringify({ token: this.token, user: this.currentUser }));
    await this.sdkLogin();
    return this.currentUser;
  }

  /** 只清本地会话，不调用服务端 logout（服务端 token 已失效时用） */
  clearSession(): void {
    this.token = '';
    this.currentUser = null;
    this.historyCursor.clear();
    localStorage.removeItem('aim.session');
    this.setState('disconnected');
  }

  async logout(): Promise<void> {
    if (this.sdkReady) {
      try { await this.goCall('logout', genOperationID()); } catch { /* 退出失败不影响本地清态 */ }
    }
    this.token = '';
    this.currentUser = null;
    this.historyCursor.clear();
    localStorage.removeItem('aim.session');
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

  async getConversations(): Promise<Conversation[]> {
    if (!this.currentUser) return [];
    const raw = await this.goCall<string>('getAllConversationList', genOperationID());
    const list = parseJson<SdkConversation[]>(raw) ?? [];
    const conversations = list.map((item) => this.mapConversation(item));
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
        const [users, groups] = await Promise.all([
          userIDs.size ? this.getUsersInfo([...userIDs]) : Promise.resolve<AIMUser[]>([]),
          groupIDs.size ? this.getGroupsInfo([...groupIDs]) : Promise.resolve<GroupInfo[]>([]),
        ]);
        const userMap = new Map(users.map((u) => [u.userID, u]));
        const groupMap = new Map(groups.map((g) => [g.groupID, g]));
        for (const c of conversations) {
          if (c.conversationID.startsWith('si_')) {
            const other = conversationPeer(c.conversationID, this.currentUser!.userID);
            const u = userMap.get(other);
            if (u) { c.displayName = u.nickname || c.displayName; c.faceURL = u.faceURL || c.faceURL; }
          } else if (c.conversationID.startsWith('sg_')) {
            const g = groupMap.get(c.conversationID.slice(3));
            if (g) { c.displayName = g.groupName || c.displayName; c.faceURL = g.faceURL || c.faceURL; }
          }
        }
      } catch { /* 昵称/头像补全失败不影响会话列表 */ }
    }
    // 本地会话表里的 latestMsg 常常只存了类型、正文被清空（文本消息尤其明显），
    // 这时列表只能显示名字。对这类会话回查一条本地历史消息补齐预览。
    await this.fillLatestPreviewFromHistory(conversations);
    return conversations.sort((a, b) => (b.msgInfo?.latestMsgRecvTime ?? 0) - (a.msgInfo?.latestMsgRecvTime ?? 0));
  }

  /** 已知能直接渲染成文案的消息类型；其余（通知类/未知类型）视为需要回查。 */
  private static readonly PREVIEWABLE_TYPES = new Set([101, 102, 103, 104, 105, 106, 107, 108, 109, 110, 111, 113, 114, 115, 118]);

  private static previewUsable(info?: Conversation['msgInfo']): boolean {
    if (!info || !info.contentType) return false;
    const type = Number(info.contentType);
    if (!WasmAIMClient.PREVIEWABLE_TYPES.has(type)) return false;
    if (type === 101) return Boolean(String(info.content ?? '').trim());
    return true;
  }

  private async fillLatestPreviewFromHistory(conversations: Conversation[]): Promise<Conversation[]> {
    const targets = conversations.filter((c) => !WasmAIMClient.previewUsable(c.msgInfo));
    // 历史回查走 wasm 单线程运行时，按 4 路分批并发，避免几十个会话同时打满内核。
    const batch = 4;
    const changed: Conversation[] = [];
    for (let i = 0; i < targets.length; i += batch) {
      await Promise.all(targets.slice(i, i + batch).map(async (c) => {
        try {
          const raw = await this.goCall<string>('getAdvancedHistoryMessageList', genOperationID(), JSON.stringify({
            conversationID: c.conversationID, startClientMsgID: '', count: 1, viewType: 1,
          }));
          const latest = parseJson<{ messageList?: SdkMsg[] }>(raw)?.messageList?.[0];
          if (!latest) return;
          const content = latest.content || elemContent(latest);
          if (!content) return;
          c.msgInfo = {
            ...(c.msgInfo ?? {}),
            serverMsgID: latest.serverMsgID || c.msgInfo?.serverMsgID,
            clientMsgID: latest.clientMsgID || c.msgInfo?.clientMsgID,
            sessionType: Number(latest.sessionType ?? c.msgInfo?.sessionType ?? 1),
            sendID: latest.sendID || c.msgInfo?.sendID,
            recvID: latest.recvID || c.msgInfo?.recvID,
            groupID: latest.groupID || c.msgInfo?.groupID,
            senderName: latest.senderNickname || c.msgInfo?.senderName,
            contentType: Number(latest.contentType ?? c.msgInfo?.contentType ?? 0),
            content,
            latestMsgRecvTime: c.msgInfo?.latestMsgRecvTime || Number(latest.sendTime || latest.createTime || 0),
          };
          changed.push(c);
        } catch { /* 回查失败时保留原样，渲染层仍会给出兜底文案 */ }
      }));
    }
    return changed;
  }

  async getHistoryMessages(conversationID: string, pageNumber = 1, showNumber = 30): Promise<MessageData[]> {
    if (!this.currentUser) return [];
    const startClientMsgID = pageNumber <= 1 ? '' : (this.historyCursor.get(conversationID) ?? '');
    const raw = await this.goCall<string>('getAdvancedHistoryMessageList', genOperationID(), JSON.stringify({
      conversationID, startClientMsgID, count: showNumber, viewType: 1,
    }));
    const parsed = parseJson<{ messageList?: SdkMsg[]; isEnd?: boolean }>(raw);
    const list = parsed?.messageList ?? [];
    if (list.length) {
      // 返回顺序是从新到旧，游标取最旧的一条
      const oldest = list[list.length - 1];
      this.historyCursor.set(conversationID, oldest.clientMsgID);
    }
    return list.map((item) => this.mapMessage(item, 'received'));
  }

  async getUsersInfo(userIDs: string[]): Promise<AIMUser[]> {
    if (!userIDs.length) return [];
    const data = await this.request<{ usersInfo?: Array<Record<string, unknown>> }>('/user/get_users_info', { userIDs });
    return (data.usersInfo ?? []).map((u) => ({
      userID: String(u.userID ?? ''), nickname: String(u.nickname ?? ''), faceURL: String(u.faceURL ?? ''),
      createTime: Number(u.createTime ?? 0),
    }));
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

  async sendMessage(input: {
    recvID?: string; groupID?: string; text?: string; contentType?: number; content?: string;
    clientMsgID?: string; timeoutMs?: number;
  }): Promise<MessageData> {
    if (!this.currentUser) throw new AIMError('未登录');
    if (this.state !== 'connected') throw new AIMError('消息服务未连接');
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
      sessionType: message.sessionType, contentType, content: payload, sendTime,
      senderNickname: message.senderNickname, senderFaceUrl: message.senderFaceURL,
      ...buildSendElem(contentType, payload),
    };
    const timeoutMs = input.timeoutMs ?? 12000;
    const raw = await Promise.race([
      this.goCall<string>('sendMessage', genOperationID(), JSON.stringify(sdkMsg), input.recvID ?? '', input.groupID ?? '', '{}', false),
      new Promise<string>((_resolve, reject) => window.setTimeout(() => reject(new AIMError('消息发送超时')), timeoutMs)),
    ]);
    const resp = parseJson<SdkMsg>(raw) ?? ({} as SdkMsg);
    return {
      ...message,
      serverMsgID: resp.serverMsgID || undefined,
      seq: resp.seq ? Number(resp.seq) : undefined,
      sendTime: Number(resp.sendTime) || sendTime,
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
    const uploadResp = await axios.post(init.url, form, {
      timeout: 60000, onUploadProgress: (e) => { if (e.total) onProgress?.(Math.round((e.loaded / e.total) * 100)); },
    });
    if (uploadResp.status >= 300) throw new AIMError(`上传失败: HTTP ${uploadResp.status}`);
    const completed = await this.request<{ url: string }>('/object/complete_form_data', { id: init.id });
    const result: UploadResult = { url: completed.url, name: file.name, size: file.size, contentType: file.type };
    result.sha256 = await sha256(file);
    return result;
  }

  async downloadFile(url: string): Promise<Blob> {
    const resp = await axios.get(url, { responseType: 'blob', timeout: 60000 });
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
        const code = (error as { errCode?: number }).errCode;
        if (code !== 10102) throw error;
        // logout 在未连上 Gateway 时也可能卡住，必须加超时，否则重登路径会一直转圈
        await this.callWithTimeout('logout', [genOperationID()], 8000, '退出登录超时').catch(() => undefined);
        await this.sdkRestartOnRepeat();
        await this.loginWithTimeout();
      }
      await wait;
    } catch (error) {
      this.connectionWaiters.length = 0;
      const code = (error as { errCode?: number }).errCode;
      // 1507：服务端 token 记录已被注销（例如同一 token 登出过），必须重新签 token
      if (code === 1507) {
        this.lastError = 'Token 已失效（服务端已注销或已过期），请重新用 Broker 登录获取新 token';
      } else if (code === 10003) {
        // 超时的这一次尝试会在内核里留下悬空连接，同账号再登会被服务端互踢，只能换新内核
        this.lastError = `${describeError(error)}；请刷新页面后重试`;
      } else {
        this.lastError = describeError(error);
      }
      this.setState('error');
      this.emit('error', this.lastError);
      throw error instanceof AIMError ? error : new AIMError(this.lastError);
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
    // 任何内核事件都说明链路还活着，用它刷新「最近心跳」，避免诊断页永远显示“等待中”
    this.lastHeartbeatAt = Date.now();
    this.emit('heartbeat', this.lastHeartbeatAt);
    switch (event.event) {
      case 'OnConnecting':
        this.setState('connecting');
        break;
      case 'OnConnectSuccess':
        this.lastHeartbeatAt = Date.now();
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
        this.emit('error', 'Token 已过期，请重新登录');
        break;
      case 'OnUserTokenInvalid':
        this.emit('error', typeof event.data === 'string' ? event.data : 'Token 无效');
        break;
      case 'OnRecvNewMessage':
      case 'OnRecvOfflineNewMessage':
      case 'OnRecvOnlineOnlyMessage': {
        const message = typeof event.data === 'string' ? parseJson<SdkMsg>(event.data) : undefined;
        if (message) this.emit('message', this.mapMessage(message, 'received'));
        break;
      }
      case 'OnRecvNewMessages':
      case 'OnRecvOfflineNewMessages': {
        const list = typeof event.data === 'string' ? parseJson<SdkMsg[]>(event.data) : undefined;
        (list ?? []).forEach((item) => this.emit('message', this.mapMessage(item, 'received')));
        break;
      }
      case 'OnNewConversation':
      case 'OnConversationChanged': {
        const list = typeof event.data === 'string' ? parseJson<SdkConversation[]>(event.data) : undefined;
        const conversations = (list ?? []).map((item) => this.mapConversation(item));
        conversations.forEach((item) => this.emit('conversation', item));
        // 推送来的会话行同样可能缺正文：补齐后再推一次，避免列表停在“只有名称”。
        void this.fillLatestPreviewFromHistory(conversations).then((changed) => {
          changed.forEach((item) => this.emit('conversation', item));
        });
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
    this.listeners.get(event)?.forEach((listener) => (listener as (payload: AIMEventMap[K]) => void)(payload));
  }

  private rawCall(name: string, ...args: unknown[]): unknown {
    const fn = (globalThis as Record<string, unknown>)[name];
    if (typeof fn !== 'function') throw new AIMError(`wasm SDK 未就绪：${name}`, 1001);
    return (fn as (...a: unknown[]) => unknown)(...args);
  }

  private async goCall<T>(name: string, ...args: unknown[]): Promise<T> {
    const result = await Promise.resolve(this.rawCall(name, ...args));
    return unwrapGoResult<T>(result);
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
      status,
    };
  }

  private mapConversation(raw: SdkConversation): Conversation {
    let latest: SdkMsg | undefined;
    if (raw.latestMsg) latest = parseJson<SdkMsg>(raw.latestMsg);
    const type = Number(latest?.contentType ?? 0);
    const content = latest ? (latest.content || elemContent(latest)) : '';
    if (type && content.trim()) previewCache.set(raw.conversationID, { contentType: type, content });
    const cached = previewCache.get(raw.conversationID);
    // 会话行的 latestMsg 被 SDK 覆盖成“只有类型、没有正文”时，用缓存里的预览兜底，
    // 避免刚显示出来的最新消息又被清空。
    const usableFromRow = Boolean(type && content.trim());
    return {
      conversationID: raw.conversationID,
      unreadCount: Number(raw.unreadCount ?? 0),
      isPinned: Boolean(raw.isPinned),
      recvMsgOpt: Number(raw.recvMsgOpt ?? 0),
      msgInfo: latest ? {
        serverMsgID: latest.serverMsgID,
        clientMsgID: latest.clientMsgID,
        sessionType: latest.sessionType,
        sendID: latest.sendID,
        recvID: latest.recvID,
        groupID: latest.groupID,
        senderName: latest.senderNickname,
        latestMsgRecvTime: Number(raw.latestMsgSendTime ?? 0),
        contentType: usableFromRow ? type : (cached?.contentType ?? type),
        content: usableFromRow ? content : (cached?.content ?? ''),
      } : undefined,
      displayName: raw.showName || raw.conversationID,
      faceURL: raw.faceURL || '',
    };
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

async function sha256(file: File): Promise<string> {
  const buffer = await file.arrayBuffer();
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
