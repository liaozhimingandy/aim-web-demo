import axios, { type AxiosInstance } from 'axios';
import { PLATFORM_ID } from '../../config';
import { loadEndpoints, type AIMEndpoints } from './endpoints';
import type {
  AIMClientOptions, AIMEventMap, AIMUser, BlackUser, ConnectionState, Conversation, Friend, FriendRequest,
  GroupInfo, GroupMember, MessageData, SearchMessageHit, MessageSearchParams, StrangerMsgRequest, UploadResult,
  UserNameState, UserNameSetResult, UserNameCheckResult,
} from '../../types/aim';
import { bytesToBase64, decodePush, decodeSendResp, encodeMessageText, encodeWireMessage } from './protocol';
import { conversationPeer } from '../../utils/conversation';
import { newUUIDv7, normalizeSeq } from '../../utils/message-order';
import { broadcastLogout, loadStoredSession, removeStoredSession, saveStoredSession } from '../../utils/authSession';
import { buildGatewayURL, gatewaySubprotocols } from './gateway-url';

interface ApiResponse<T> {
  errCode: number;
  errMsg: string;
  errDlt?: string;
  data: T;
}

interface WireMsgDataLike {
  sendID: string; recvID?: string; groupID?: string; clientMsgID: string; serverMsgID?: string;
  senderNickname?: string; senderFaceURL?: string; sessionType: number; contentType: number;
  content: Uint8Array | string; seq?: number | string; sendTime?: number | string;
}

interface PendingSend {
  resolve: (message: MessageData) => void;
  reject: (error: Error) => void;
  timeout: number;
  message: MessageData;
}

type Listener<K extends keyof AIMEventMap> = (payload: AIMEventMap[K]) => void;

export class AIMError extends Error {
  code: number;
  constructor(message: string, code = -1) {
    super(message);
    this.name = 'AIMError';
    this.code = code;
  }
}

const genOperationID = () => `aim-web-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
// AIM ID Standard 1.0：客户端消息主键统一 UUIDv7（与服务端、SDK Core 同格式）。
const genClientMsgID = () => newUUIDv7();

/** 服务端 constant.SingleChatType */
const SESSION_SINGLE = 1;
/** 服务端 constant.ReadGroupChatType。注意 2 是 WriteGroupChatType，SendMsg 会返回 unknown sessionType */
const SESSION_GROUP = 3;
/** 建群时服务端只接受普通群（2） */
const GROUP_TYPE_NORMAL = 2;

/** proto 里部分字段首字母大写（如 MsgInfo.LatestMsgRecvTime、Resp.FriendRequests），这里做大小写兼容 */
const pick = <T,>(obj: Record<string, unknown> | undefined, ...keys: string[]): T | undefined => {
  if (!obj) return undefined;
  for (const key of keys) {
    if (obj[key] !== undefined && obj[key] !== null) return obj[key] as T;
  }
  return undefined;
};

export class AIMClient {
  private options: AIMClientOptions;
  private readonly http: AxiosInstance;
  private ws: WebSocket | null = null;
  private listeners = new Map<keyof AIMEventMap, Set<(payload: never) => void>>();
  private token = '';
  private currentUser: AIMUser | null = null;
  private state: ConnectionState = 'idle';
  private reconnectAttempt = 0;
  private reconnectTimer: number | null = null;
  private heartbeatTimer: number | null = null;
  private pending = new Map<string, PendingSend>();
  private manualClose = false;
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
    if (this.ws || this.state === 'connected' || this.state === 'connecting' || this.state === 'reconnecting') {
      this.manualClose = true;
      this.stopHeartbeat();
      this.ws?.close();
      this.ws = null;
      this.setState('disconnected');
    }
  }

  async initialize(): Promise<void> {
    // WEB-03：token 存在 sessionStorage（按标签页隔离），统一走 authSession 读取并校验过期。
    const session = loadStoredSession();
    if (!session) return;
    this.token = session.token;
    this.currentUser = session.user;
  }

  async connect(): Promise<void> {
    if (this.ws?.readyState === WebSocket.OPEN) return;
    if (!this.token || !this.currentUser) throw new AIMError('请先登录', 1001);
    this.manualClose = false;
    this.setState(this.reconnectAttempt > 0 ? 'reconnecting' : 'connecting');
    try {
      // WEB-02：token 走 Sec-WebSocket-Protocol，不再出现在 URL query 里。
      await this.openGatewaySocket(false);
    } catch (error) {
      // 兼容窗口：老网关不认子协议、或不回显 aim.v1 时，退回带 query token 的旧握手。
      // 这是有意的降级路径，只有握手阶段失败才会走，不影响业务消息。
      await this.openGatewaySocket(true);
      this.lastError = '';
      void error;
    }
  }

  /** 建立 Gateway 连接。legacyToken=true 时把 token 放回 URL query（兼容老网关）。 */
  private async openGatewaySocket(legacyToken: boolean): Promise<void> {
    const url = buildGatewayURL(this.options.gatewayURL, {
      userID: this.currentUser?.userID ?? '',
      token: legacyToken ? this.token : undefined,
      platformID: this.options.platformID ?? PLATFORM_ID,
      operationID: genOperationID(),
    });
    const protocols = legacyToken ? undefined : gatewaySubprotocols(this.token);
    await new Promise<void>((resolve, reject) => {
      const ws = protocols ? new WebSocket(url, protocols) : new WebSocket(url);
      this.ws = ws;
      ws.binaryType = 'arraybuffer';
      let opened = false;
      const timeout = window.setTimeout(() => {
        ws.close();
        reject(new AIMError('Gateway 连接超时'));
      }, 12000);
      ws.onopen = () => {
        opened = true;
        window.clearTimeout(timeout);
        this.reconnectAttempt = 0;
        this.lastError = '';
        this.setState('connected');
        this.startHeartbeat();
        resolve();
      };
      ws.onmessage = (event) => this.handleFrame(event.data);
      ws.onerror = () => {
        this.lastError = 'WebSocket 连接错误';
      };
      ws.onclose = (event) => {
        window.clearTimeout(timeout);
        this.stopHeartbeat();
        // 握手阶段就断开（老网关不认子协议 / token 被拒）：立即失败，交给上层决定是否降级重试，
        // 不要等到 12s 超时，否则降级路径要白等一轮。
        if (!opened && !this.manualClose) {
          if (this.ws === ws) this.ws = null;
          reject(new AIMError(`Gateway 握手失败（${event.code}）`));
          return;
        }
        if (!this.manualClose && this.state !== 'idle') {
          this.reconnectAttempt += 1;
          this.reconnectCount += 1;
          this.setState('reconnecting');
          this.scheduleReconnect();
        } else {
          this.setState(this.manualClose ? 'disconnected' : 'error');
        }
        if (event.code === 4003) this.emit('kick', '账号在其它设备登录');
      };
    });
  }

  async login(userID: string, nickname?: string): Promise<AIMUser> {
    const resp = await axios.post<ApiResponse<{ token: string; user: AIMUser; isNew: boolean }>>(
      `${this.options.brokerURL}/api/login`, { userID, nickname },
    );
    if (resp.data.errCode !== 0 || !resp.data.data?.token) throw new AIMError(resp.data.errMsg || '登录失败', resp.data.errCode);
    this.token = resp.data.data.token;
    this.currentUser = resp.data.data.user;
    saveStoredSession(this.token, this.currentUser);
    await this.connect();
    return this.currentUser;
  }

  async register(userID: string, nickname: string, faceURL = ''): Promise<AIMUser> {
    const resp = await axios.post<ApiResponse<{ token: string; user: AIMUser }>>(
      `${this.options.brokerURL}/api/register`, { userID, nickname, faceURL },
    );
    if (resp.data.errCode !== 0 || !resp.data.data?.token) throw new AIMError(resp.data.errMsg || '注册失败', resp.data.errCode);
    this.token = resp.data.data.token;
    this.currentUser = resp.data.data.user;
    saveStoredSession(this.token, this.currentUser);
    await this.connect();
    return this.currentUser;
  }

  /**
   * 直接使用外部签发的用户 Token 登录，不经过 Token Broker。
   * 先用 /user/get_users_info 校验 Token 与用户是否匹配，再建立 Gateway 连接。
   */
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
      throw new AIMError(tokenLoginErrorMessage(error), 1001);
    }

    saveStoredSession(this.token, this.currentUser);
    await this.connect();
    return this.currentUser;
  }

  /** 只清本地会话（服务端 token 已失效时用，避免再打服务端） */
  clearSession(): void {
    this.token = '';
    this.currentUser = null;
    removeStoredSession();
    this.setState('disconnected');
  }

  async logout(): Promise<void> {
    this.manualClose = true;
    this.stopHeartbeat();
    this.ws?.close();
    this.ws = null;
    this.token = '';
    this.currentUser = null;
    removeStoredSession();
    // WEB-03：sessionStorage 不触发 storage 事件，用 BroadcastChannel 通知其它标签页同步退出。
    broadcastLogout();
    this.setState('disconnected');
  }

  async disconnect(): Promise<void> {
    this.manualClose = true;
    this.ws?.close();
    this.ws = null;
    this.stopHeartbeat();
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

  subscribeAllEvents(_listener: (event: keyof AIMEventMap, payload: unknown) => void): () => void {
    return () => undefined;
  }

  getEventDiagnostics(): {
    sdk: { stats: Record<string, number>; recent: unknown[] };
    counts: Record<string, number>;
    recent: Array<{ event: string; errCode: number; errMsg: string; at: number; data?: unknown }>;
    listenerErrors: number;
    wildcardListeners: number;
  } {
    return { sdk: { stats: {}, recent: [] }, counts: {}, recent: [], listenerErrors: 0, wildcardListeners: 0 };
  }

  async getConversations(): Promise<Conversation[]> {
    if (!this.currentUser) return [];
    let data: { conversationElems?: Conversation[] };
    try {
      data = await this.request<{ conversationElems?: Conversation[] }>('/conversation/get_sorted_conversation_list', {
        userID: this.currentUser.userID, pagination: { pageNumber: 1, showNumber: 100 },
      });
    } catch (error) {
      // 老服务端在"没有任何会话"时返回 1004 RecordNotFound，按空列表处理，别让页面报错
      if (error instanceof AIMError && error.code === 1004) return [];
      throw error;
    }
    const list = data.conversationElems ?? [];
    const userIDs = new Set<string>();
    const groupIDs = new Set<string>();
    for (const c of list) {
      // 服务端 MsgInfo 的时间字段是首字母大写的 LatestMsgRecvTime，统一成小驼峰给页面用
      if (c.msgInfo) {
        const recvTime = pick<number>(c.msgInfo as unknown as Record<string, unknown>, 'latestMsgRecvTime', 'LatestMsgRecvTime');
        if (recvTime !== undefined) c.msgInfo.latestMsgRecvTime = recvTime;
      }
      if (c.conversationID.startsWith('si_')) {
        const other = conversationPeer(c.conversationID, this.currentUser.userID);
        if (other) userIDs.add(other);
      } else if (c.conversationID.startsWith('sg_')) groupIDs.add(c.conversationID.slice(3));
    }
    const users = userIDs.size ? await this.getUsersInfo([...userIDs]) : [];
    const groups = groupIDs.size ? await this.getGroupsInfo([...groupIDs]) : [];
    const userMap = new Map(users.map((u) => [u.userID, u]));
    const groupMap = new Map(groups.map((g) => [g.groupID, g]));
    return list.map((c) => {
      let displayName = c.msgInfo?.senderName || c.conversationID;
      let faceURL = '';
      if (c.conversationID.startsWith('si_')) {
        const other = conversationPeer(c.conversationID, this.currentUser!.userID);
        const u = userMap.get(other);
        displayName = u?.nickname || (c.msgInfo?.sendID === other ? c.msgInfo?.senderName : '') || other;
        faceURL = u?.faceURL || '';
      } else if (c.conversationID.startsWith('sg_')) {
        const g = groupMap.get(c.conversationID.slice(3));
        displayName = g?.groupName || c.conversationID;
        faceURL = g?.faceURL || '';
      }
      return { ...c, displayName, faceURL };
    });
  }

  async getHistoryMessages(conversationID: string, pageNumber = 1, showNumber = 30): Promise<MessageData[]> {
    const data = await this.request<{ chatLogs?: Array<{ chatLog: Record<string, unknown> }> }>('/msg/search_msg', {
      conversationID, pagination: { pageNumber, showNumber },
    });
    return (data.chatLogs ?? []).map((item) => this.mapHistory(item.chatLog));
  }

  /** 兼容接口：真实运行时是 WasmAIMClient，这里的 HTTP 实现只保证类型/兜底一致。 */
  async getHistoryPage(conversationID: string, _startClientMsgID = '', showNumber = 30): Promise<{ messages: MessageData[]; isEnd: boolean; nextCursor: string }> {
    const messages = await this.getHistoryMessages(conversationID, 1, showNumber);
    messages.sort((a, b) => a.sendTime - b.sendTime);
    return { messages, isEnd: messages.length < showNumber, nextCursor: messages[0]?.clientMsgID ?? '' };
  }

  async updateProfile(patch: { nickname?: string; faceURL?: string }): Promise<void> {
    if (!this.currentUser) throw new AIMError('未登录');
    const userInfo = { userID: this.currentUser.userID, nickname: patch.nickname ?? this.currentUser.nickname, faceURL: patch.faceURL ?? this.currentUser.faceURL };
    await this.request('/user/update_user_info', { userInfo });
    this.currentUser = { ...this.currentUser, ...patch };
    saveStoredSession(this.token, this.currentUser);
  }

  // ---- 公开用户名（user_name）----
  // 约定：user_id 取自 Token；用户名可空、全局唯一、大小写不敏感，唯一性由服务端判定。

  async getUserName(): Promise<UserNameState> {
    const data = await this.requestGet<{ userName?: string; set?: boolean; userID?: string }>('/user/user_name');
    const userName = String(data?.userName ?? '');
    return { userID: data?.userID, userName, set: Boolean(data?.set) || userName.length > 0 };
  }

  async setUserName(userName: string): Promise<UserNameSetResult> {
    const data = await this.request<UserNameSetResult>('/user/set_user_name', { user_name: userName });
    return { userName: String(data?.userName ?? ''), normalized: data?.normalized };
  }

  async checkUserName(userName: string): Promise<UserNameCheckResult> {
    const data = await this.requestGet<{ available?: boolean; reason?: string; normalized?: string }>(
      '/user/check_user_name', { user_name: userName },
    );
    return { available: Boolean(data?.available), reason: String(data?.reason ?? ''), normalized: data?.normalized };
  }

  async searchByUserName(userName: string): Promise<AIMUser | null> {
    const data = await this.requestGet<{ found?: boolean; user?: Record<string, unknown> }>(
      '/user/search_by_user_name', { user_name: userName },
    );
    if (!data?.found || !data.user) return null;
    const u = data.user;
    return {
      userID: String(u.userID ?? ''), nickname: String(u.nickname ?? ''), faceURL: String(u.faceURL ?? ''),
      createTime: 0, userName: String(u.userName ?? ''),
    };
  }

  async getUsersInfo(userIDs: string[]): Promise<AIMUser[]> {
    if (!userIDs.length) return [];
    const data = await this.request<{ usersInfo?: Array<Record<string, unknown>> }>('/user/get_users_info', { userIDs });
    return (data.usersInfo ?? []).map((u) => ({
      userID: String(u.userID ?? ''), nickname: String(u.nickname ?? ''), faceURL: String(u.faceURL ?? ''),
      createTime: Number(u.createTime ?? 0), userName: String(u.userName ?? ''),
    }));
  }

  async getGroupsInfo(groupIDs: string[]): Promise<GroupInfo[]> {
    if (!groupIDs.length) return [];
    const data = await this.request<{ groupInfos?: GroupInfo[] }>('/group/get_groups_info', { groupIDs });
    return data.groupInfos ?? [];
  }

  // 陌生人消息策略：运行时由 WasmAIMClient 实现，这里只提供类型占位（前端永远走 wasm）
  async getStrangerMsgPolicy(): Promise<number> {
    if (!this.currentUser) throw new AIMError('未登录');
    const data = await this.request<{ policy?: number }>('/privacy/get_stranger_msg_policy', { userID: this.currentUser.userID });
    return Number(data.policy ?? 1);
  }

  async setStrangerMsgPolicy(policy: number): Promise<void> {
    if (!this.currentUser) throw new AIMError('未登录');
    await this.request('/privacy/set_stranger_msg_policy', { userID: this.currentUser.userID, policy });
  }

  async getStrangerMsgRequests(statuses: number[] = [1]): Promise<StrangerMsgRequest[]> {
    if (!this.currentUser) throw new AIMError('未登录');
    const data = await this.request<{ requests?: StrangerMsgRequest[] }>('/privacy/get_stranger_msg_requests', { userID: this.currentUser.userID, statuses });
    return data.requests ?? [];
  }

  async respondStrangerMsgRequest(fromUserID: string, handleResult: number): Promise<void> {
    if (!this.currentUser) throw new AIMError('未登录');
    await this.request('/privacy/respond_stranger_msg_request', { userID: this.currentUser.userID, fromUserID, handleResult });
  }

  async getFriends(): Promise<Friend[]> {
    if (!this.currentUser) return [];
    const data = await this.request<{ friendsInfo?: Array<Friend & { friendUser?: { userID: string; nickname: string; faceURL: string } }> }>('/friend/get_friend_list', {
      userID: this.currentUser.userID, pagination: { pageNumber: 1, showNumber: 100 },
    });
    return (data.friendsInfo ?? []).map((f) => ({
      ...f,
      friendUserID: f.friendUserID || f.friendUser?.userID || '',
      friendNickname: f.friendNickname || f.friendUser?.nickname || '',
      friendFaceURL: f.friendFaceURL || f.friendUser?.faceURL || '',
    }));
  }

  async getFriendRequests(): Promise<FriendRequest[]> {
    if (!this.currentUser) return [];
    // get_friend_apply_list 是"别人发给我的申请"（ApplyTo）；
    // get_self_friend_apply_list 是"我发出去的申请"（ApplyFrom），不能用来渲染待处理列表。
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

  async getBlackList(): Promise<BlackUser[]> { return []; }
  async addBlack(_userID: string, _ex = ''): Promise<void> { throw new AIMError('当前运行内核不支持黑名单操作'); }
  async removeBlack(_userID: string): Promise<void> { throw new AIMError('当前运行内核不支持黑名单操作'); }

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
    // 服务端入参是 groupInfoForSet，不是 groupInfo；字段名错了会返回 "GroupInfoForSets is empty"
    await this.request('/group/set_group_info', { groupInfoForSet: { groupID, groupName } });
  }

  // ---------- 以下为产品化补齐的统一调用面（运行时由 WasmAIMClient 实现） ----------
  async setConversation(_conversationID: string, _patch: { isPinned?: boolean; recvMsgOpt?: number }): Promise<void> { /* runtime wasm */ }
  async setConversationDraft(_conversationID: string, _draftText: string): Promise<void> { /* runtime wasm */ }
  async hideConversation(_conversationID: string): Promise<void> { /* runtime wasm */ }
  async clearConversationMessages(_conversationID: string): Promise<void> { /* runtime wasm */ }
  async markConversationRead(_conversationID: string): Promise<void> { /* runtime wasm */ }
  async getTotalUnread(): Promise<number> { return 0; }
  async deleteMessageLocal(_conversationID: string, _clientMsgID: string): Promise<void> { /* runtime wasm */ }
  async revokeMessage(_conversationID: string, _clientMsgID: string): Promise<void> { /* runtime wasm */ }
  async searchMessages(_params: MessageSearchParams): Promise<SearchMessageHit[]> { return []; }
  async updateFriendRemark(friendUserID: string, remark: string): Promise<void> {
    if (!this.currentUser) throw new AIMError('未登录');
    await this.request('/friend/set_friend_remark', { ownerUserID: this.currentUser.userID, friendUserID, remark });
  }
  async updateGroup(groupID: string, patch: { groupName?: string; faceURL?: string; introduction?: string; notification?: string }): Promise<void> {
    await this.request('/group/set_group_info', { groupInfoForSet: { groupID, ...patch } });
  }
  async kickGroupMember(groupID: string, userID: string, reason = ''): Promise<void> {
    await this.request('/group/kick_group', { groupID, kickedUserIDs: [userID], reason });
  }
  async dismissGroup(groupID: string): Promise<void> {
    await this.request('/group/dismiss_group', { groupID });
  }
  async setGroupMemberRole(groupID: string, userID: string, roleLevel: number): Promise<void> {
    await this.request('/group/set_group_member_info', { members: [{ groupID, userID, roleLevel }] });
  }
  async inviteGroupMembers(_groupID: string, _userIDs: string[], _reason = ''): Promise<void> { /* runtime wasm */ }
  async updateFriendProfile(_friendUserID: string, _patch: { remark?: string; isPinned?: boolean; ex?: string }): Promise<void> { /* runtime wasm */ }
  async transferGroupOwner(_groupID: string, _newOwnerUserID: string): Promise<void> { /* runtime wasm */ }
  async changeInputState(_conversationID: string, _focus: boolean): Promise<void> { /* runtime wasm */ }
  async getInputStates(_conversationID: string, _userID: string): Promise<number[]> { return []; }
  async forwardMessage(_message: MessageData, _target: { recvID?: string; groupID?: string }): Promise<MessageData> {
    throw new AIMError('当前运行时未实现消息转发');
  }
  async forwardMessages(_messages: MessageData[], _target: { recvID?: string; groupID?: string }, _merged = true): Promise<MessageData[]> {
    throw new AIMError('当前运行时未实现消息转发');
  }
  async sendQuoteMessage(_input: { recvID?: string; groupID?: string; text: string; quoted: MessageData; clientMsgID?: string }): Promise<MessageData> {
    throw new AIMError('当前运行时未实现引用回复');
  }

  async sendMessage(input: {
    recvID?: string; groupID?: string; text?: string; contentType?: number; content?: string;
    clientMsgID?: string; timeoutMs?: number;
  }): Promise<MessageData> {
    if (!this.currentUser) throw new AIMError('未登录');
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) throw new AIMError('网关未连接');
    const isGroup = Boolean(input.groupID);
    const clientMsgID = input.clientMsgID ?? genClientMsgID();
    const contentType = input.contentType ?? 101;
    const contentBytes = input.content !== undefined ? encodeMessageText(input.content) : encodeMessageText(input.text ?? '');
    const message: MessageData = {
      clientMsgID, sendID: this.currentUser.userID, recvID: input.recvID, groupID: input.groupID,
      senderNickname: this.currentUser.nickname, senderFaceURL: this.currentUser.faceURL,
      sessionType: isGroup ? SESSION_GROUP : SESSION_SINGLE, contentType, content: bytesToBase64(contentBytes),
      sendTime: Date.now(), status: 'sending',
    };
    const msgIncr = `send-${clientMsgID}`;
    const wire = encodeWireMessage({
      sendID: message.sendID, recvID: isGroup ? undefined : input.recvID, groupID: isGroup ? input.groupID : undefined,
      clientMsgID, sessionType: message.sessionType, contentType, content: contentBytes, sendTime: message.sendTime,
      senderPlatformID: this.options.platformID, senderNickname: message.senderNickname, senderFaceURL: message.senderFaceURL,
    });
    const frame = JSON.stringify({ reqIdentifier: 1003, sendID: message.sendID, operationID: genOperationID(), msgIncr, data: bytesToBase64(wire) });
    return new Promise<MessageData>((resolve, reject) => {
      const timeout = window.setTimeout(() => {
        this.pending.delete(msgIncr);
        reject(new AIMError('消息发送超时'));
      }, input.timeoutMs ?? 10000);
      this.pending.set(msgIncr, { resolve, reject, timeout, message });
      this.ws!.send(new TextEncoder().encode(frame));
    });
  }

  async syncOfflineMessages(conversationIDs: string[]): Promise<MessageData[]> {
    const result: MessageData[] = [];
    for (const id of conversationIDs) result.push(...await this.getHistoryMessages(id, 1, 30));
    return result;
  }

  async uploadFile(file: File, onProgress?: (percent: number) => void): Promise<UploadResult> {
    if (!this.currentUser) throw new AIMError('未登录');
    const name = `${this.currentUser.userID}/${Date.now()}_${file.name.replace(/[^\w.\-]+/g, '_')}`;
    const init = await this.request<{ id: string; url: string; file: string; formData: Record<string, string> }>('/object/initiate_form_data', {
      name, size: file.size, contentType: file.type || 'application/octet-stream', absolute: true,
    });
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
    });
    const payload = resp.data;
    if (payload.errCode !== 0) throw new AIMError(payload.errMsg || `请求失败 (${payload.errCode})`, payload.errCode);
    return payload.data;
  }

  private mapHistory(raw: Record<string, unknown>): MessageData {
    const content = String(raw.content ?? '');
    return {
      clientMsgID: String(raw.clientMsgID ?? ''), serverMsgID: String(raw.serverMsgID ?? ''),
      sendID: String(raw.sendID ?? ''), recvID: String(raw.recvID ?? ''), groupID: String(raw.groupID ?? ''),
      senderNickname: String(raw.senderNickname ?? ''), senderFaceURL: String(raw.senderFaceURL ?? ''),
      sessionType: Number(raw.sessionType ?? 1), contentType: Number(raw.contentType ?? 101),
      content: bytesToBase64(encodeMessageText(content)), seq: normalizeSeq(raw.seq as number | string | undefined),
      sendTime: Number(raw.sendTime ?? 0), status: 'received',
    };
  }

  private handleFrame(raw: unknown): void {
    try {
      const text = typeof raw === 'string' ? raw : new TextDecoder().decode(raw as ArrayBuffer);
      const frame = JSON.parse(text) as { reqIdentifier: number; msgIncr?: string; errCode: number; errMsg?: string; data?: string };
      if (frame.reqIdentifier === 1003 && frame.msgIncr && this.pending.has(frame.msgIncr)) {
        const pending = this.pending.get(frame.msgIncr)!;
        window.clearTimeout(pending.timeout);
        this.pending.delete(frame.msgIncr);
        if (frame.errCode !== 0) {
          pending.reject(new AIMError(frame.errMsg || '消息发送失败', frame.errCode));
        } else {
          const resp = frame.data ? decodeSendResp(frame.data) : {};
          pending.resolve({ ...pending.message, serverMsgID: resp.serverMsgID, sendTime: resp.sendTime || pending.message.sendTime, status: 'sent' });
        }
        return;
      }
      if (frame.reqIdentifier === 2001 && frame.data) {
        for (const item of decodePush(frame.data)) this.emit('message', this.mapWire(item));
      }
      if (frame.reqIdentifier === 2002) this.emit('kick', frame.errMsg || '账号在其它设备登录');
    } catch (error) {
      this.lastError = error instanceof Error ? error.message : '解析网关消息失败';
      this.emit('error', this.lastError);
    }
  }

  private mapWire(item: WireMsgDataLike): MessageData {
    return {
      clientMsgID: item.clientMsgID, serverMsgID: item.serverMsgID,
      sendID: item.sendID, recvID: item.recvID, groupID: item.groupID,
      senderNickname: item.senderNickname, senderFaceURL: item.senderFaceURL,
      sessionType: Number(item.sessionType), contentType: Number(item.contentType),
      content: typeof item.content === 'string' ? item.content : bytesToBase64(item.content),
      seq: normalizeSeq(item.seq), sendTime: Number(item.sendTime) || Date.now(), status: 'received',
    };
  }

  private startHeartbeat(): void {
    this.stopHeartbeat();
    this.heartbeatTimer = window.setInterval(() => {
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN || !this.currentUser) return;
      this.lastHeartbeatAt = Date.now();
      const data = encodeWireMessage({ sendID: this.currentUser.userID, clientMsgID: genClientMsgID(), sessionType: 1, contentType: 101, content: new Uint8Array(), sendTime: Date.now() });
      // 1001 心跳请求会返回业务错误，但能刷新网关读超时，且不会影响连接。
      this.ws.send(new TextEncoder().encode(JSON.stringify({ reqIdentifier: 1001, sendID: this.currentUser.userID, operationID: genOperationID(), msgIncr: `hb-${Date.now()}`, data: bytesToBase64(data) })));
    }, 25000);
  }

  private stopHeartbeat(): void {
    if (this.heartbeatTimer !== null) window.clearInterval(this.heartbeatTimer);
    this.heartbeatTimer = null;
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer !== null) return;
    const delay = Math.min(30000, 1000 * 2 ** Math.min(this.reconnectAttempt, 5));
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      this.connect().catch((error) => {
        this.lastError = error instanceof Error ? error.message : '重连失败';
        this.reconnectAttempt += 1;
        this.scheduleReconnect();
      });
    }, delay);
  }

  private setState(state: ConnectionState): void {
    this.state = state;
    this.emit('connection', state);
  }

  private emit<K extends keyof AIMEventMap>(event: K, payload: AIMEventMap[K]): void {
    this.listeners.get(event)?.forEach((listener) => (listener as (payload: AIMEventMap[K]) => void)(payload));
  }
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

function tokenLoginErrorMessage(error: unknown): string {
  if (error instanceof AIMError) return error.message;
  if (axios.isAxiosError(error)) {
    const payload = error.response?.data as { errMsg?: string } | undefined;
    if (payload?.errMsg) return payload.errMsg;
    if (error.response?.status === 401 || error.response?.status === 403) return 'Token 无效或已过期';
    return error.message || 'Token 校验失败';
  }
  return error instanceof Error ? error.message : 'Token 校验失败';
}

async function sha256(file: File): Promise<string> {
  const buffer = await file.arrayBuffer();
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export const aimClient = new AIMClient();

