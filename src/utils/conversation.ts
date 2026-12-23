export function directConversationID(a: string, b: string): string {
  return `si_${[a, b].sort().join('_')}`;
}
export function groupConversationID(groupID: string): string { return `sg_${groupID}`; }

// 单聊会话 ID 是 "si_" + 两个用户 ID 排序后用 "_" 拼接。
// 用户 ID 本身可以包含下划线（例如 u_local_a），所以不能按 "_" 切开取第一个
// 不等于自己的片段——那样会把 "si_u_local_a_u_local_b" 解析成 "u"。
// 只有已知自己的 ID 时才能无歧义还原对方：剥掉自己的那一段拼接。
export function conversationPeer(conversationID: string, selfID: string): string {
  if (!conversationID.startsWith('si_') || !selfID) return '';
  const rest = conversationID.slice(3);
  const selfFirst = `${selfID}_`;
  if (rest.startsWith(selfFirst)) {
    const peer = rest.slice(selfFirst.length);
    // peer === selfID 表示“给自己发消息”的单聊（si_me_me），仍然是合法对端。
    return peer || '';
  }
  const selfLast = `_${selfID}`;
  if (rest.endsWith(selfLast)) {
    const peer = rest.slice(0, rest.length - selfLast.length);
    return peer || '';
  }
  return '';
}
export function isSelfConversation(conversationID: string, userID: string): boolean {
  return conversationID.startsWith('si_') && conversationPeer(conversationID, userID) === userID;
}