/** 运行期会话草稿（仅当前运行内存，不写入 IndexedDB / OPFS 账号库） */
const drafts = new Map<string, string>();
const listeners = new Set<() => void>();

export function getDraft(conversationID: string): string {
  return drafts.get(conversationID) ?? '';
}

export function setDraft(conversationID: string, value: string): void {
  if (value) drafts.set(conversationID, value);
  else drafts.delete(conversationID);
  listeners.forEach((fn) => fn());
}

export function clearAllDrafts(): void {
  drafts.clear();
  listeners.forEach((fn) => fn());
}

export function subscribeDrafts(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
