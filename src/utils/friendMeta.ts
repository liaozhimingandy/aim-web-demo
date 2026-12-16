/**
 * 好友轻量个性化资料（特别关注 / 本地分组 / 标签 / 备注说明）。
 * 当前 AIM Server 未提供对应字段，这里明确保存在当前浏览器 localStorage，仅本机生效，
 * 不伪装成服务端数据，也不会同步给对方。
 */
export interface FriendMeta {
  starred?: boolean;
  group?: string;
  tags?: string[];
  note?: string;
}

type MetaMap = Record<string, FriendMeta>;
const KEY_PREFIX = 'aim.friendMeta.';

function storageKey(me: string): string {
  return `${KEY_PREFIX}${me}`;
}

export function loadFriendMeta(me: string): MetaMap {
  try {
    return JSON.parse(localStorage.getItem(storageKey(me)) || '{}') as MetaMap;
  } catch {
    return {};
  }
}

export function saveFriendMeta(me: string, friendUserID: string, meta: FriendMeta): MetaMap {
  const all = loadFriendMeta(me);
  const next = { ...(all[friendUserID] ?? {}), ...meta };
  if (!next.starred && !next.group && !next.tags?.length && !next.note) delete all[friendUserID];
  else all[friendUserID] = next;
  localStorage.setItem(storageKey(me), JSON.stringify(all));
  return all;
}
