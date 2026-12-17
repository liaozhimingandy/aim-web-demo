export type ConnectionState = 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'disconnected' | 'error';

export interface AIMUser {
  userID: string;
  nickname: string;
  faceURL: string;
  createTime?: number;
}

export interface MessageData {
  clientMsgID: string;
  serverMsgID?: string;
  sendID: string;
  recvID?: string;
  groupID?: string;
  senderNickname?: string;
  senderFaceURL?: string;
  sessionType: number;
  contentType: number;
  content: string;
  seq?: number;
  sendTime: number;
  status: 'sending' | 'sent' | 'failed' | 'received';
  error?: string;
  localOnly?: boolean;
  /** 单聊已读回执（SDK 本地库 isRead / attachedInfo.hasReadTime 同步） */
  isRead?: boolean;
  hasReadTime?: number;
}

export interface HistoryPage {
  messages: MessageData[];
  isEnd: boolean;
  nextCursor: string;
}

export interface Conversation {
  conversationID: string;
  unreadCount: number;
  isPinned: boolean;
  recvMsgOpt: number;
  draftText?: string;
  msgInfo?: {
    serverMsgID?: string;
    clientMsgID?: string;
    sessionType?: number;
    sendID?: string;
    recvID?: string;
    groupID?: string;
    senderName?: string;
    latestMsgRecvTime?: number;
    contentType?: number;
    content?: string;
    /** 最后一条消息发送失败（如被陌生人策略/黑名单拒收），仍保留在消息记录中 */
    failed?: boolean;
  };
  displayName?: string;
  faceURL?: string;
}

export interface Friend {
  ownerUserID: string;
  friendUserID: string;
  friendNickname: string;
  friendFaceURL: string;
  remark: string;
  createTime: number;
  /** 服务端好友置顶（FriendInfo.isPinned） */
  isPinned?: boolean;
  /** 服务端好友扩展字段（FriendInfo.ex，当前无结构化业务语义） */
  ex?: string;
}

export interface FriendRequest {
  fromUserID: string;
  toUserID: string;
  reqMsg: string;
  createTime?: number;
  handleResult?: number;
}

/** 陌生人消息请求（服务端 privacy 表返回结构） */
export interface StrangerMsgRequest {
  fromUserID: string;
  toUserID?: string;
  reqMsg?: string;
  status?: number;
  handleResult?: number;
  createTime?: number;
}

export interface GroupInfo {
  groupID: string;
  groupName: string;
  faceURL: string;
  ownerUserID: string;
  memberCount: number;
  introduction?: string;
  notification?: string;
  createTime?: number;
}

export interface GroupMember {
  groupID: string;
  userID: string;
  nickname: string;
  faceURL: string;
  roleLevel: number;
  joinTime?: number;
}

export interface SearchMessageHit {
  conversationID: string;
  showName?: string;
  message: MessageData;
}

export interface MessageSearchParams {
  conversationID?: string;
  keywordList: string[];
  keywordListMatchType?: number;
  senderUserIDList?: string[];
  messageTypeList?: number[];
  searchTimePosition?: number;
  searchTimePeriod?: number;
  pageIndex?: number;
  count?: number;
}

export interface UploadResult {
  url: string;
  name: string;
  size: number;
  contentType: string;
  sha256?: string;
}

export interface MessageRevokedEvent {
  clientMsgID?: string;
  serverMsgID?: string;
}

export interface AIMEventMap {
  connection: ConnectionState;
  message: MessageData;
  messageRevoked: MessageRevokedEvent;
  /** SDK 首次登录/重连后的服务端同步完成事件，用于刷新当前会话历史 */
  syncFinished: boolean;
  kick: string;
  error: string;
  conversation: Conversation;
  /** 内核任意事件的时间戳，用于诊断页展示「最近心跳」 */
  heartbeat: number;
  /** 单聊已读回执（SDK OnRecvC2CReadReceipt） */
  readReceipt: { userID: string; msgIDList: string[]; readTime: number; sessionType?: number };
  /** 输入状态变化（SDK OnConversationUserInputStatusChanged） */
  typing: { conversationID: string; userID: string; platformIDs: number[]; active: boolean; updatedAt: number };
}

export interface AIMClientOptions {
  apiURL: string;
  gatewayURL: string;
  brokerURL: string;
  platformID?: number;
  operationID?: string;
}
