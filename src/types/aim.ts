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
}

export interface Conversation {
  conversationID: string;
  unreadCount: number;
  isPinned: boolean;
  recvMsgOpt: number;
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
}

export interface FriendRequest {
  fromUserID: string;
  toUserID: string;
  reqMsg: string;
  createTime?: number;
  handleResult?: number;
}

export interface GroupInfo {
  groupID: string;
  groupName: string;
  faceURL: string;
  ownerUserID: string;
  memberCount: number;
  introduction?: string;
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

export interface UploadResult {
  url: string;
  name: string;
  size: number;
  contentType: string;
  sha256?: string;
}

export interface AIMEventMap {
  connection: ConnectionState;
  message: MessageData;
  kick: string;
  error: string;
  conversation: Conversation;
}

export interface AIMClientOptions {
  apiURL: string;
  gatewayURL: string;
  brokerURL: string;
  platformID?: number;
  operationID?: string;
}
