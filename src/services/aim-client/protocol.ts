import * as protobuf from 'protobufjs';

const schema = `
syntax = "proto3";
package aim.sdkws;
message MsgData {
  string sendID = 1;
  string recvID = 2;
  string groupID = 3;
  string clientMsgID = 4;
  string serverMsgID = 5;
  int32 senderPlatformID = 6;
  string senderNickname = 7;
  string senderFaceURL = 8;
  int32 sessionType = 9;
  int32 msgFrom = 10;
  int32 contentType = 11;
  bytes content = 12;
  int64 seq = 14;
  int64 sendTime = 15;
  int64 createTime = 16;
  int32 status = 17;
  bool isRead = 18;
  map<string, bool> options = 19;
  string attachedInfo = 22;
  string ex = 23;
}
message SendMsgResp { string serverMsgID = 1; string clientMsgID = 2; int64 sendTime = 3; MsgData modify = 4; }
message PullMsgs { repeated MsgData Msgs = 1; bool isEnd = 2; int64 endSeq = 3; }
message PushMessages { map<string, PullMsgs> msgs = 1; map<string, PullMsgs> notificationMsgs = 2; }
`;

const root = protobuf.parse(schema).root;
export const MsgDataType = root.lookupType('aim.sdkws.MsgData');
export const SendMsgRespType = root.lookupType('aim.sdkws.SendMsgResp');
export const PushMessagesType = root.lookupType('aim.sdkws.PushMessages');

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

export function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}

export function encodeMessageText(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

export function decodeMessageText(content: string): string {
  if (!content) return '';
  try {
    return new TextDecoder().decode(base64ToBytes(content));
  } catch {
    return content;
  }
}

export interface WireMsgData {
  sendID: string;
  recvID?: string;
  groupID?: string;
  clientMsgID: string;
  serverMsgID?: string;
  senderPlatformID?: number;
  senderNickname?: string;
  senderFaceURL?: string;
  sessionType: number;
  contentType: number;
  content: Uint8Array;
  seq?: number | string;
  sendTime?: number | string;
}

export function encodeWireMessage(data: WireMsgData): Uint8Array {
  return MsgDataType.encode(MsgDataType.create(data)).finish();
}

export function decodePush(dataBase64: string): WireMsgData[] {
  const decoded = PushMessagesType.toObject(PushMessagesType.decode(base64ToBytes(dataBase64)), {
    longs: Number,
    bytes: Uint8Array,
  }) as { msgs?: Record<string, { Msgs?: WireMsgData[] }>; notificationMsgs?: Record<string, { Msgs?: WireMsgData[] }> };
  const result: WireMsgData[] = [];
  for (const bucket of [decoded.msgs, decoded.notificationMsgs]) {
    if (!bucket) continue;
    for (const pull of Object.values(bucket)) {
      if (pull?.Msgs) result.push(...pull.Msgs);
    }
  }
  return result;
}

export function decodeSendResp(dataBase64: string): { serverMsgID?: string; clientMsgID?: string; sendTime?: number; modify?: WireMsgData } {
  return SendMsgRespType.toObject(SendMsgRespType.decode(base64ToBytes(dataBase64)), { longs: Number, bytes: Uint8Array }) as never;
}
