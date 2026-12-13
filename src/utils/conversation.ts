export function directConversationID(a: string, b: string): string {
  return `si_${[a, b].sort().join('_')}`;
}
export function groupConversationID(groupID: string): string { return `sg_${groupID}`; }
export function conversationPeer(conversationID: string, selfID: string): string {
  if (!conversationID.startsWith('si_')) return '';
  return conversationID.slice(3).split('_').find((id) => id !== selfID) ?? '';
}
export function isSelfConversation(conversationID: string, userID: string): boolean {
  return conversationID.startsWith('si_') && conversationPeer(conversationID, userID) !== '';
}
