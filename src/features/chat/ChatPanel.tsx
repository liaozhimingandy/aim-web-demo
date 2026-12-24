import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState, type ChangeEvent, type ClipboardEvent, type DragEvent, type KeyboardEvent, type ReactNode } from 'react';
import {
  Alert, Avatar, Box, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, Divider, IconButton, LinearProgress,
  ListItemIcon, ListItemText, Menu, MenuItem, Paper, Snackbar, TextField, Tooltip, Typography, Select, MenuItem as SelectItem, InputLabel, FormControl,
} from '@mui/material';
import {
  AttachFile, ImageOutlined, Send, ArrowBack, PhoneOutlined, VideocamOutlined, KeyboardArrowDown, EmojiEmotionsOutlined,
  SearchOutlined, InfoOutlined, Close, Mic, ReplyOutlined, ContentCopyOutlined, DeleteOutlined, UndoOutlined,
  CheckBoxOutlined, InfoOutlined as DetailOutlined, StopCircleOutlined, VideoLibraryOutlined, AlternateEmail,
  ForwardToInboxOutlined, ContentCut, DownloadOutlined, ReplayOutlined,
} from '@mui/icons-material';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Conversation, MessageData, SearchMessageHit, UploadResult } from '../../types/aim';
import { CallType } from '../../services/rtc/client';
import { useCall } from '../calls/CallProvider';
import { aimClient } from '../../services/aim/client';
import { bytesToBase64, encodeMessageText } from '../../services/aim-client/protocol';
import { compareMessageOrder, newUUIDv7 } from '../../utils/message-order';
import { useAuthStore } from '../../stores/auth';
import { useUiStore } from '../../stores/ui';
import { MessageBubble } from '../../components/message/MessageBubble';
import { EmojiPicker } from './EmojiPicker';
import { ForwardDialog } from './ForwardDialog';
import { ScreenshotDialog } from './ScreenshotDialog';
import { conversationPeer, directConversationID, groupConversationID } from '../../utils/conversation';
import {
  ContentType, NOTICE_LABELS, buildAtTextContent, buildPictureContent, buildFileContent, buildVideoContent, buildVoiceContentWithDuration,
  decodeTextContent, isNoticeType, parseAtText, parseFile, parseJsonObject, parsePicture, parseVideo,
} from '../../utils/messageContent';
import { formatChatTimestamp } from '../../utils/format';
import { describeSendFailure } from '../../utils/sendFailure';
import { canRecallMessage, formatRecallRemaining, recallRemainingMs } from '../../utils/messageRecall';
import { getDraft, setDraft } from '../../utils/drafts';
import { copyText } from '../../utils/clipboard';
import { conversationPreview } from '../../utils/messagePreview';

// 不清空运行期草稿，避免切换会话后丢失；仅退出登录时由 AppShell 清理

interface Props {
  conversationID: string;
  peer?: string;
  conversation?: Conversation;
  groupName?: string;
  onBack?: () => void;
  onOpenDetails?: () => void;
  focusMessageID?: string;
  /** 打开会话前（乐观清零前）的真实未读数，用于绘制未读分界线 */
  initialUnread?: number;
  /** 从会话菜单“搜索聊天记录”进入时自动打开搜索弹窗 */
  openSearchOnMount?: boolean;
}

const PAGE_SIZE = 30;
const TIME_GAP_MS = 5 * 60 * 1000;

export function ChatPanel({ conversationID, peer, conversation, groupName, onBack, onOpenDetails, focusMessageID, initialUnread = 0, openSearchOnMount = false }: Props) {
  const me = useAuthStore((s) => s.user)!;
  const callApi = useCall();
  const queryClient = useQueryClient();
  const isGroup = conversationID.startsWith('sg_');
  const groupID = isGroup ? conversationID.slice(3) : '';
  const otherID = peer || conversationPeer(conversationID, me.userID);
  const [messages, setMessages] = useState<MessageData[]>([]);
  const [initialLoading, setInitialLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const initialDraftOf = () => getDraft(conversationID) || conversation?.draftText || '';
  const [text, setText] = useState(initialDraftOf);
  const [sending, setSending] = useState(false);
  const [uploading, setUploading] = useState(0);
  const [uploadingLabel, setUploadingLabel] = useState('');
  const [error, setError] = useState('');
  const [scrollDownVisible, setScrollDownVisible] = useState(false);
  const [newBelow, setNewBelow] = useState(0);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [replyTarget, setReplyTarget] = useState<MessageData | null>(null);
  const [menu, setMenu] = useState<{ anchor: HTMLElement; message: MessageData } | null>(null);
  const [recallTick, setRecallTick] = useState(() => Date.now());
  useEffect(() => {
    if (!menu) return undefined;
    setRecallTick(Date.now());
    const timer = window.setInterval(() => setRecallTick(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [menu]);
  const [selectMode, setSelectMode] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [detail, setDetail] = useState<MessageData | null>(null);
  const [highlightID, setHighlightID] = useState('');
  const [dragOver, setDragOver] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchKeyword, setSearchKeyword] = useState('');
  const [searchType, setSearchType] = useState('all');
  const [searchSender, setSearchSender] = useState('');
  const [searchFrom, setSearchFrom] = useState('');
  const [searchBusy, setSearchBusy] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [searchHits, setSearchHits] = useState<SearchMessageHit[]>([]);
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [confirmAction, setConfirmAction] = useState<{ type: 'delete' | 'revoke'; targets: MessageData[] } | null>(null);
  const [notice, setNotice] = useState('');
  const [unreadAnchorID, setUnreadAnchorID] = useState('');
  const [mention, setMention] = useState<{ start: number; query: string } | null>(null);
  const [mentionIndex, setMentionIndex] = useState(0);
  const [searchPerformed, setSearchPerformed] = useState(false);
  const [screenshotCanvas, setScreenshotCanvas] = useState<HTMLCanvasElement | null>(null);
  const screenshotBusyRef = useRef(false);
  const [forwardPlan, setForwardPlan] = useState<{ messages: MessageData[] } | null>(null);
  const [typingUsers, setTypingUsers] = useState<string[]>([]);
  const enterToSend = useUiStore((s) => s.enterToSend);
  const showMessageTime = useUiStore((s) => s.showMessageTime);
  const showAvatars = useUiStore((s) => s.showAvatars);
  const membersQuery = useQuery({ queryKey: ['group-members', groupID], queryFn: () => aimClient.getGroupMembers(groupID), enabled: isGroup, staleTime: 60000 });
  const groupMembers = membersQuery.data ?? [];
  const myRole = groupMembers.find((m) => m.userID === me.userID)?.roleLevel ?? 0;
  const canMentionAll = isGroup && (myRole === 100 || myRole === 60);
  const initialUnreadRef = useRef(Math.max(0, initialUnread));
  const focusHandledRef = useRef('');
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const imageRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLInputElement>(null);
  const cursorRef = useRef('');
  const loadingMoreRef = useRef(false);
  const pendingScrollRef = useRef<'bottom' | null>(null);
  const autoScrollRef = useRef(false);
  const pendingPrependRef = useRef<{ height: number; top: number } | null>(null);
  const draftTimerRef = useRef<number | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);
  const recordSecondsRef = useRef(0);
  const recordStreamRef = useRef<MediaStream | null>(null);
  const textRef = useRef(getDraft(conversationID));
  const sendQueueRef = useRef<Promise<void>>(Promise.resolve());
  const pendingSendRef = useRef(0);
  const activeConvRef = useRef(conversationID);
  activeConvRef.current = conversationID;
  const selectionRef = useRef<{ start: number; end: number } | null>(null);
  const typingIdleRef = useRef<number | null>(null);
  const typingSentRef = useRef(false);
  const typingLastAttemptRef = useRef(0);
  const typingExpireRef = useRef<Map<string, number>>(new Map());

  const displayName = isGroup ? (groupName || conversation?.displayName || groupID) : (conversation?.displayName || otherID || '新会话');
  const faceURL = conversation?.faceURL;
  const typingLabel = typingUsers.length > 0
    ? (isGroup
      ? `${typingUsers.map((uid) => groupMembers.find((m) => m.userID === uid)?.nickname || uid).join('、')} 正在输入…`
      : '对方正在输入…')
    : '';
  const openForward = (list: MessageData[]) => {
    const valid = list.filter(canForwardMessage);
    setMenu(null);
    if (valid.length === 0) { setNotice('所选消息不支持转发'); return; }
    setForwardPlan({ messages: valid });
  };

  useEffect(() => {
    let cancelled = false;
    pendingSendRef.current = 0; setSending(false); selectionRef.current = null;
    const initialDraft = getDraft(conversationID) || conversation?.draftText || '';
    textRef.current = initialDraft;
    setMessages([]); setHasMore(true); setError(''); setText(initialDraft);
    setReplyTarget(null); setSelectMode(false); setSelected(new Set()); setMenu(null); setEmojiOpen(false); setConfirmAction(null);
    setSearchOpen(false); setSearchHits([]); setSearchKeyword(''); setSearchError(''); setSearchPerformed(false);
    setNotice(''); setUnreadAnchorID(''); setMention(null); setMentionIndex(0); setDetail(null);
    setForwardPlan(null); setTypingUsers([]);
    typingExpireRef.current.forEach((timer) => window.clearTimeout(timer));
    typingExpireRef.current.clear();
    if (typingIdleRef.current) { window.clearTimeout(typingIdleRef.current); typingIdleRef.current = null; }
    typingSentRef.current = false;
    focusHandledRef.current = '';
    cursorRef.current = '';
    setNewBelow(0); setScrollDownVisible(false);
    if (!conversationID) return undefined;
    pendingScrollRef.current = 'bottom';
    setInitialLoading(true);
    aimClient.getHistoryPage(conversationID, '', PAGE_SIZE).then((page) => {
      if (cancelled) return;
      // 历史首页返回前可能有实时消息先到，合并而不是覆盖，避免丢消息
      setMessages((prev) => page.messages.reduce((acc, item) => mergeMessage(acc, item), prev));
      // 初始同步未完成时首页可能为空，不要用空游标覆盖同步完成后的游标
      if (page.nextCursor) {
        cursorRef.current = page.nextCursor;
        setHasMore(!page.isEnd);
      } else if (page.isEnd) {
        setHasMore(false);
      }
      pendingScrollRef.current = 'bottom';
      // 进入会话自动标记已读（私聊和群聊一致），避免未读数停留
      if (page.messages.length) aimClient.markConversationRead(conversationID).catch(() => undefined);
    }).catch((e) => {
      if (!cancelled) setError(e instanceof Error ? e.message : '历史消息加载失败');
    }).finally(() => {
      if (!cancelled) setInitialLoading(false);
    });
    const offRevoked = aimClient.subscribeEvents('messageRevoked', (info) => {
      if (!info.clientMsgID && !info.serverMsgID) return;
      const revokedContent = bytesToBase64(encodeMessageText('[消息已撤回]'));
      setMessages((prev) => prev.map((m) => (
        (info.clientMsgID && m.clientMsgID === info.clientMsgID)
        || (info.serverMsgID && m.serverMsgID === info.serverMsgID)
          ? { ...m, contentType: ContentType.REVOKE, content: revokedContent }
          : m
      )));
    });
    const offReceipt = aimClient.subscribeEvents('readReceipt', (info) => {
      if (info.sessionType && info.sessionType !== (isGroup ? 2 : 1)) return;
      const readIDs = new Set(info.msgIDList || []);
      if (readIDs.size === 0) return;
      setMessages((prev) => prev.map((m) => (
        m.sendID === me.userID && readIDs.has(m.clientMsgID)
          ? { ...m, isRead: true, hasReadTime: info.readTime || Date.now() }
          : m
      )));
    });
    const offModified = aimClient.subscribeEvents('messageModified', (message) => {
      const target = message.groupID ? groupConversationID(message.groupID) : directConversationID(message.sendID, message.recvID || me.userID);
      if (target !== conversationID) return;
      setMessages((prev) => prev.map((m) => m.clientMsgID === message.clientMsgID ? { ...m, ...message, status: m.status, isRead: m.isRead || message.isRead } : m));
    });
    const offDeleted = aimClient.subscribeEvents('messageDeleted', (clientMsgID) => {
      setMessages((prev) => prev.filter((m) => m.clientMsgID !== clientMsgID));
    });
    const offGroup = aimClient.subscribeEvents('group', (event) => {
      if (!isGroup) return;
      const gid = conversationID.slice(3);
      if (event.groupID && event.groupID !== gid) return;
      void queryClient.invalidateQueries({ queryKey: ['group-detail', gid] });
      void queryClient.invalidateQueries({ queryKey: ['group-members', gid] });
      if (event.type === 'dismissed' || event.type === 'left') setError('群聊已解散或你已退出群聊');
    });
    const offTyping = aimClient.subscribeEvents('typing', (evt) => {
      if (evt.conversationID !== conversationID || evt.userID === me.userID) return;
      if (!evt.active) {
        setTypingUsers((prev) => prev.filter((id) => id !== evt.userID));
        const timer = typingExpireRef.current.get(evt.userID);
        if (timer) { window.clearTimeout(timer); typingExpireRef.current.delete(evt.userID); }
        return;
      }
      setTypingUsers((prev) => (prev.includes(evt.userID) ? prev : [...prev, evt.userID]));
      const oldTimer = typingExpireRef.current.get(evt.userID);
      if (oldTimer) window.clearTimeout(oldTimer);
      const timer = window.setTimeout(() => {
        setTypingUsers((prev) => prev.filter((id) => id !== evt.userID));
        typingExpireRef.current.delete(evt.userID);
      }, 11000);
      typingExpireRef.current.set(evt.userID, timer);
    });
    // SDK 停止输入时不发回调；单聊轮询 GetInputStates，让“正在输入”能及时消失
    const typingPoll = window.setInterval(() => {
      if (isGroup || !otherID) return;
      aimClient.getInputStates(conversationID, otherID).then((platformIDs) => {
        setTypingUsers((prev) => {
          const active = platformIDs.length > 0;
          if (active) return prev.includes(otherID) ? prev : [...prev, otherID];
          return prev.includes(otherID) ? prev.filter((id) => id !== otherID) : prev;
        });
      }).catch(() => undefined);
    }, 2000);
    const off = aimClient.subscribeEvents('message', (message) => {
      const incomingConversation = message.groupID ? groupConversationID(message.groupID) : directConversationID(message.sendID, message.recvID || me.userID);
      if (incomingConversation !== conversationID) return;
      const incoming = { ...message, status: 'received' as const };
      const el = scrollRef.current;
      const nearBottom = !el || el.scrollHeight - el.scrollTop - el.clientHeight < 140;
      const fromMe = incoming.sendID === me.userID;
      autoScrollRef.current = fromMe || nearBottom;
      if (!fromMe && !nearBottom) setNewBelow((n) => n + 1);
      setMessages((prev) => mergeMessage(prev, incoming));
      if (document.hasFocus() && !document.hidden) {
        aimClient.markConversationRead(conversationID).catch(() => undefined);
      }
    });
    // 登录后或断网重连后 SDK 才完成服务端同步；重新合并最新一页，避免页面停在“还没有消息”
    const refreshLatestHistory = () => {
      aimClient.getHistoryPage(conversationID, '', PAGE_SIZE).then((page) => {
        if (cancelled || !page.messages.length) return;
        setMessages((prev) => page.messages.reduce((acc, item) => mergeMessage(acc, item), prev));
        if (!cursorRef.current && page.nextCursor) {
          cursorRef.current = page.nextCursor;
          setHasMore(!page.isEnd);
        }
        aimClient.markConversationRead(conversationID).catch(() => undefined);
      }).catch(() => undefined);
    };
    const offSync = aimClient.subscribeEvents('syncFinished', () => refreshLatestHistory());
    const offConnection = aimClient.subscribeEvents('connection', (state) => {
      if (state === 'connected') refreshLatestHistory();
    });
    return () => {
      cancelled = true;
      off();
      offRevoked();
      offReceipt();
      offModified();
      offDeleted();
      offGroup();
      offTyping();
      offSync();
      offConnection();
      window.clearInterval(typingPoll);
      typingExpireRef.current.forEach((timer) => window.clearTimeout(timer));
      typingExpireRef.current.clear();
      if (typingIdleRef.current) { window.clearTimeout(typingIdleRef.current); typingIdleRef.current = null; }
      if (typingSentRef.current) {
        typingSentRef.current = false;
        aimClient.changeInputState(conversationID, false).catch(() => undefined);
      }
      if (draftTimerRef.current) window.clearTimeout(draftTimerRef.current);
      stopRecordingCleanup();
    };
  }, [conversationID, me.userID, queryClient, isGroup]);

  useEffect(() => {
    if (openSearchOnMount) setSearchOpen(true);
  }, [openSearchOnMount, conversationID]);

  // 从会话列表进入时会话数据可能晚于首帧到达：本地内存无草稿时，用 SDK 持久化的 draftText 兜底还原。
  useEffect(() => {
    const persisted = conversation?.draftText || '';
    if (!persisted || textRef.current) return;
    textRef.current = persisted;
    setText(persisted);
    setDraft(conversationID, persisted);
  }, [conversation?.draftText, conversationID]);

  // 右键菜单打开期间每秒刷新撤回倒计时，到点后自动禁用撤回入口。
  useEffect(() => {
    if (!menu) return undefined;
    setRecallTick(Date.now());
    const timer = window.setInterval(() => setRecallTick(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [menu]);

  // 打开会话后根据进入前捕获的真实未读数定位第一条未读消息（仅计算一次）
  useEffect(() => {
    if (initialUnread > 0) initialUnreadRef.current = Math.max(initialUnreadRef.current, initialUnread);
  }, [initialUnread]);

  useEffect(() => {
    if (unreadAnchorID || initialLoading || !messages.length) return;
    const count = initialUnreadRef.current;
    if (count <= 0) return;
    const idx = Math.max(0, messages.length - count);
    const anchor = messages[idx];
    initialUnreadRef.current = 0;
    if (anchor) setUnreadAnchorID(anchor.clientMsgID);
  }, [messages, initialLoading, unreadAnchorID, initialUnread]);

  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') { setReplyTarget(null); setEmojiOpen(false); setMenu(null); setMention(null); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setSearchOpen(true); setSearchError('');
      }
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'm') {
        e.preventDefault();
        const next = conversation?.recvMsgOpt === 2 ? 0 : 2;
        aimClient.setConversation(conversationID, { recvMsgOpt: next })
          .then(() => queryClient.invalidateQueries({ queryKey: ['conversations'] }))
          .catch((err) => setError(err instanceof Error ? err.message : '切换免打扰失败'));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [conversationID, conversation?.recvMsgOpt, queryClient]);
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const prepend = pendingPrependRef.current;
    if (prepend) {
      pendingPrependRef.current = null;
      el.scrollTop = prepend.top + (el.scrollHeight - prepend.height);
      return;
    }
    if (pendingScrollRef.current === 'bottom' || autoScrollRef.current) {
      pendingScrollRef.current = null;
      autoScrollRef.current = false;
      el.scrollTop = el.scrollHeight;
      setNewBelow(0);
      setScrollDownVisible(false);
    }
  }, [messages]);

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    const atBottom = distance < 120;
    setScrollDownVisible(!atBottom && messages.length > 0);
    if (atBottom && newBelow > 0) setNewBelow(0);
    if (atBottom) aimClient.markConversationRead(conversationID).catch(() => undefined);
    if (el.scrollTop < 40 && hasMore && !loadingMoreRef.current && !initialLoading && messages.length > 0) {
      void loadMore();
    }
  };

  const loadMore = async () => {
    if (loadingMoreRef.current || !hasMore || !cursorRef.current) return;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    try {
      const page = await aimClient.getHistoryPage(conversationID, cursorRef.current, PAGE_SIZE);
      if (page.messages.length === 0) { setHasMore(false); return; }
      const el = scrollRef.current;
      pendingPrependRef.current = el ? { height: el.scrollHeight, top: el.scrollTop } : null;
      setMessages((prev) => mergeOlderMessages(prev, page.messages));
      cursorRef.current = page.nextCursor || cursorRef.current;
      setHasMore(!page.isEnd);
    } catch (e) {
      setError(e instanceof Error ? e.message : '加载更多失败');
    } finally {
      loadingMoreRef.current = false;
      setLoadingMore(false);
    }
  };

  const scrollToBottom = () => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
    setNewBelow(0);
    setScrollDownVisible(false);
  };

  const stopTyping = () => {
    if (typingIdleRef.current) { window.clearTimeout(typingIdleRef.current); typingIdleRef.current = null; }
    if (typingSentRef.current) {
      typingSentRef.current = false;
      aimClient.changeInputState(conversationID, false).catch(() => undefined);
    }
  };

  const notifyTyping = (value: string) => {
    if (!value.trim()) { stopTyping(); return; }
    if (!typingSentRef.current) {
      const now = Date.now();
      if (now - typingLastAttemptRef.current < 2500) return;
      typingLastAttemptRef.current = now;
      typingSentRef.current = true;
      aimClient.changeInputState(conversationID, true).catch(() => { typingSentRef.current = false; });
    }
    if (typingIdleRef.current) window.clearTimeout(typingIdleRef.current);
    typingIdleRef.current = window.setTimeout(() => {
      typingIdleRef.current = null;
      typingSentRef.current = false;
      aimClient.changeInputState(conversationID, false).catch(() => undefined);
    }, 5000);
  };

  const updateText = (value: string) => {
    textRef.current = value;
    setText(value);
    setDraft(conversationID, value);
    notifyTyping(value);
    if (draftTimerRef.current) window.clearTimeout(draftTimerRef.current);
    draftTimerRef.current = window.setTimeout(() => {
      aimClient.setConversationDraft(conversationID, value).catch(() => undefined);
    }, 700);
  };

  const syncSelection = () => {
    const el = inputRef.current;
    if (!el) return;
    selectionRef.current = { start: el.selectionStart ?? 0, end: el.selectionEnd ?? 0 };
  };

  const insertEmoji = (emoji: string) => {
    const input = inputRef.current;
    const focused = input && document.activeElement === input;
    const stored = selectionRef.current;
    const length = text.length;
    const start = focused && input?.selectionStart !== null && input?.selectionStart !== undefined
      ? input.selectionStart
      : Math.min(stored?.start ?? length, length);
    const end = focused && input?.selectionEnd !== null && input?.selectionEnd !== undefined
      ? input.selectionEnd
      : Math.min(stored?.end ?? length, length);
    const next = `${text.slice(0, start)}${emoji}${text.slice(end)}`;
    updateText(next);
    const pos = start + emoji.length;
    selectionRef.current = { start: pos, end: pos };
    window.requestAnimationFrame(() => {
      if (!input) return;
      input.focus();
      input.setSelectionRange(pos, pos);
    });
  };

  const detectMention = (value: string, cursor: number) => {
    if (!isGroup) { if (mention) setMention(null); return; }
    const before = value.slice(0, cursor);
    const match = /(^|\s)@([^\s@]*)$/.exec(before);
    if (match) {
      const start = cursor - match[2].length - 1;
      setMention((prev) => (prev && prev.start === start && prev.query === match[2] ? prev : { start, query: match[2] }));
      setMentionIndex(0);
    } else if (mention) {
      setMention(null);
    }
  };

  const mentionCandidates = (() => {
    if (!isGroup || !mention) return [] as Array<{ userID: string; name: string; sub?: string; role?: number }>;
    const q = mention.query.toLowerCase();
    const members = [...groupMembers].sort((a, b) => (b.roleLevel ?? 0) - (a.roleLevel ?? 0));
    const list = members
      .map((m) => ({ userID: m.userID, name: m.nickname || m.userID, sub: m.roleLevel === 100 ? '群主' : m.roleLevel === 60 ? '管理员' : m.userID, role: m.roleLevel }))
      .filter((m) => !q || m.name.toLowerCase().includes(q) || m.userID.toLowerCase().includes(q));
    if (canMentionAll && (!q || '所有人'.includes(q))) list.unshift({ userID: 'AtAllTag', name: '所有人', sub: '提醒群内全部成员', role: 200 });
    return list.slice(0, 30);
  })();

  const insertMention = (userID: string, name: string) => {
    const input = inputRef.current;
    const cursor = input?.selectionStart ?? text.length;
    const start = mention ? mention.start : cursor;
    const before = text.slice(0, start);
    const after = text.slice(cursor);
    const inserted = `@${name} `;
    const next = `${before}${inserted}${after}`;
    updateText(next);
    setMention(null);
    setMentionIndex(0);
    const pos = before.length + inserted.length;
    selectionRef.current = { start: pos, end: pos };
    window.requestAnimationFrame(() => {
      if (!input) return;
      input.focus();
      input.setSelectionRange(pos, pos);
    });
    void userID;
  };

  const resolveMentionIDs = (value: string): string[] => {
    if (!isGroup || !value.includes('@')) return [];
    const ids = new Set<string>();
    for (const m of groupMembers) {
      const name = m.nickname || m.userID;
      if (value.includes(`@${name}`)) ids.add(m.userID);
    }
    if (canMentionAll && value.includes('@所有人')) ids.add('AtAllTag');
    return [...ids];
  };

  const send = async (contentType = 101, content?: string, reuseClientMsgID?: string) => {
    if (!isGroup && !otherID) {
      setError(`无法从会话 ID ${conversationID} 解析出对端用户：当前登录账号（${me.userID}）不是该会话的一方，或链接里的会话 ID 不正确。请从会话列表打开，或带上 peer 参数。`);
      return;
    }
    const payloadText = content ?? textRef.current;
    if (contentType === 101 && !payloadText.trim()) return;
    const sendConvID = conversationID;
    const currentReply = contentType === 101 ? replyTarget : null;
    setError('');
    const clientMsgID = reuseClientMsgID ?? newUUIDv7();
    // 群聊中检测真实 @ 关系：只有文本命中成员名单（或群主/管理员 @所有人）才发送标准 106 AT_TEXT + atUserList
    const mentionIDs = contentType === 101 && isGroup ? resolveMentionIDs(payloadText) : [];
    const outgoingType = currentReply ? ContentType.QUOTE : mentionIDs.length ? ContentType.AT_TEXT : contentType;
    const outgoingPayload = mentionIDs.length ? buildAtTextContent(payloadText, mentionIDs) : payloadText;
    const tempContent = currentReply
      ? bytesToBase64(encodeMessageText(JSON.stringify({
        quoteElem: {
          text: payloadText,
          quoteMessage: {
            clientMsgID: currentReply.clientMsgID,
            sendID: currentReply.sendID,
            senderNickname: currentReply.senderNickname || currentReply.sendID,
            contentType: currentReply.contentType,
            content: decodeMessageTextSafe(currentReply.content),
            textElem: { content: safeText(currentReply) },
          },
        },
      })))
      : bytesToBase64(encodeMessageText(outgoingPayload));
    const temp: MessageData = {
      clientMsgID, sendID: me.userID, recvID: isGroup ? undefined : otherID, groupID: isGroup ? groupID : undefined,
      senderNickname: me.nickname, senderFaceURL: me.faceURL, sessionType: isGroup ? 3 : 1,
      contentType: outgoingType,
      content: tempContent, sendTime: Date.now(), status: 'sending',
    };
    autoScrollRef.current = true;
    setMessages((prev) => mergeMessage(prev, temp));
    if (contentType === 101) {
      stopTyping();
      updateText('');
      setReplyTarget(null);
      setMention(null);
    }
    // 串行发送队列：连续发送按调用顺序依次提交，不丢消息，也避免并发乱序
    pendingSendRef.current += 1;
    if (activeConvRef.current === sendConvID) setSending(true);
    const task = async () => {
      try {
        const sent = currentReply
          ? await aimClient.sendQuoteMessage({ recvID: isGroup ? undefined : otherID, groupID: isGroup ? groupID : undefined, text: payloadText, quoted: currentReply, clientMsgID })
          : await aimClient.sendMessage({ recvID: isGroup ? undefined : otherID, groupID: isGroup ? groupID : undefined, contentType: outgoingType, content: outgoingPayload, clientMsgID });
        queryClient.invalidateQueries({ queryKey: ['conversations'] });
        if (activeConvRef.current !== sendConvID) return;
        autoScrollRef.current = true;
        setMessages((prev) => mergeMessage(prev, { ...sent, status: 'sent' }));
        if (contentType === 101) aimClient.setConversationDraft(sendConvID, '').catch(() => undefined);
      } catch (e) {
        if (activeConvRef.current !== sendConvID) return;
        const raw = e instanceof Error ? e.message : '发送失败';
        const detailError = describeSendFailure(raw);
        setMessages((prev) => prev.map((m) => m.clientMsgID === clientMsgID ? { ...m, status: 'failed', error: detailError.label } : m));
        setError(detailError.reason ? `${detailError.label}：${detailError.reason}` : detailError.label);
        // 没有后续排队消息且输入框为空时，把失败内容恢复到输入框，避免用户重打
        if (pendingSendRef.current <= 1 && contentType === 101 && !textRef.current.trim()) {
          if (currentReply) setReplyTarget(currentReply);
          updateText(payloadText);
          setNotice('发送失败，内容已恢复到输入框，可修改后重新发送或点击气泡重试');
        }
      } finally {
        if (activeConvRef.current === sendConvID) {
          pendingSendRef.current = Math.max(0, pendingSendRef.current - 1);
          if (pendingSendRef.current === 0) setSending(false);
        }
      }
    };
    sendQueueRef.current = sendQueueRef.current.then(task, task);
    return sendQueueRef.current;
  };

  /** 微信式「保存图片/保存视频」：拉取原始文件后交给浏览器下载。 */
  const saveMedia = async (url: string | undefined | null, fallbackName: string) => {
    if (!url) { setNotice('媒体地址不存在，无法保存'); return; }
    try {
      const resp = await fetch(url);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const blob = await resp.blob();
      const href = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = href;
      a.download = fallbackName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(href), 1000);
      setNotice('已保存到本地下载目录');
    } catch {
      setNotice('保存失败：可先用图片预览里的下载，或在新窗口打开媒体后另存');
    }
  };

  const retry = (m: MessageData) => {
    if (m.contentType === ContentType.QUOTE) {
      setError('引用消息发送失败，请重新输入回复内容');
      return;
    }
    void send(m.contentType, decodeTextContent(m.content), m.clientMsgID);
  };

  const upload = async (file: File, kind?: 'image' | 'video' | 'voice') => {
    setError('');
    setUploading(1);
    setUploadingLabel(file.name);
    try {
      let duration = 0;
      if (kind === 'voice') duration = recordSecondsRef.current;
      if (kind === 'video' || file.type.startsWith('video/')) {
        duration = await readVideoDuration(file).catch(() => 0);
      }
      const result: UploadResult = await aimClient.uploadFile(file, setUploading);
      if (kind === 'voice') {
        const payload = buildVoiceContentWithDuration(result, Math.max(1, Math.round(duration)));
        await send(ContentType.VOICE, payload);
        return;
      }
      const isImage = kind === 'image' || file.type.startsWith('image/');
      const isVideo = kind === 'video' || file.type.startsWith('video/');
      if (isVideo) {
        const payload = buildVideoContent(result, duration ? Math.round(duration * 1000) : undefined);
        await send(ContentType.VIDEO, payload);
      } else if (isImage) {
        const payload = await buildPictureContent(file, result);
        await send(ContentType.PICTURE, payload);
      } else {
        await send(ContentType.FILE, buildFileContent(result));
      }
    } catch (e) { setError(e instanceof Error ? e.message : '文件上传失败'); }
    finally {
      setUploading(0); setUploadingLabel('');
      if (fileRef.current) fileRef.current.value = '';
      if (imageRef.current) imageRef.current.value = '';
      if (videoRef.current) videoRef.current.value = '';
    }
  };

  const startScreenshot = async () => {
    if (screenshotBusyRef.current) return;
    screenshotBusyRef.current = true;
    try {
      // 直接对当前页面做 DOM 截图，不再弹出浏览器“选择要共享的内容”提示
      const { domToCanvas } = await import('modern-screenshot');
      const scale = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
      // 仅截取应用根节点，排除挂在 body 上的 Tooltip/Snackbar 等浮层
      const target = document.getElementById('root') ?? document.body;
      const blobToDataUrl = (blob: Blob) => new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(blob);
      });
      const canvas = await domToCanvas(target, {
        width: window.innerWidth,
        height: window.innerHeight,
        scale,
        backgroundColor: '#f5f6f8',
        timeout: 8000,
        // 对象存储直链跨源无 CORS 时改为同源代理抓取，保证聊天图片/头像能进入截图且控制台无报错
        fetchFn: async (url) => {
          try {
            const parsed = new URL(url, window.location.href);
            const localHost = parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost';
            const localObjectStorage = localHost && parsed.port === '10005';
            const localApi = localHost && parsed.port === '10002';
            if (!localObjectStorage && !localApi && parsed.origin !== window.location.origin) return false;
            const requestUrl = localObjectStorage
              ? `/rustfs${parsed.pathname}${parsed.search}`
              : localApi
                ? `/api${parsed.pathname}${parsed.search}`
                : parsed.href;
            const res = await fetch(requestUrl);
            if (!res.ok) return false;
            return await blobToDataUrl(await res.blob());
          } catch {
            return false;
          }
        },
        filter: (node) => {
          if (node.nodeType === 1) {
            const el = node as Element;
            if (el.matches('[data-screenshot-ignore], [role="tooltip"], .MuiTooltip-popper, .MuiPopper-root, .MuiTouchRipple-root')) return false;
          }
          return true;
        },
      });
      setScreenshotCanvas(canvas);
    } catch (error) {
      setNotice(`截图生成失败：${error instanceof Error ? error.message : '未知错误'}`);
    } finally {
      screenshotBusyRef.current = false;
    }
  };

  const closeScreenshot = useCallback(() => setScreenshotCanvas(null), []);

  const finishScreenshot = useCallback((message: string) => {
    setScreenshotCanvas(null);
    setNotice(message);
  }, []);

  const sendScreenshot = (file: File) => {
    setScreenshotCanvas(null);
    void upload(file, 'image');
  };

  const sendSticker = async (url: string, stickerID: string) => {
    setEmojiOpen(false);
    const payload = JSON.stringify({ customType: 'sticker', url, width: 120, height: 120, stickerID });
    await send(ContentType.CUSTOM, payload);
  };

  const onPaste = (e: ClipboardEvent<HTMLDivElement>) => {
    const files = Array.from(e.clipboardData?.files ?? []);
    const image = files.find((f) => f.type.startsWith('image/'));
    if (image) {
      e.preventDefault();
      void upload(image, 'image');
    }
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const files = Array.from(e.dataTransfer.files ?? []);
    if (files.length) void upload(files[0]);
  };

  const startRecording = async () => {
    setError('');
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setError('当前浏览器不支持语音录制，请检查浏览器权限或安全上下文（HTTPS / localhost）');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      recordStreamRef.current = stream;
      recordChunksRef.current = [];
      const recorder = new MediaRecorder(stream);
      recorderRef.current = recorder;
      recorder.ondataavailable = (ev) => { if (ev.data.size > 0) recordChunksRef.current.push(ev.data); };
      recorder.onstop = () => {
        const seconds = recordSecondsRef.current;
        const blob = new Blob(recordChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        recordStreamRef.current?.getTracks().forEach((t) => t.stop());
        recordStreamRef.current = null;
        if (blob.size > 0 && seconds > 0) {
          void upload(new File([blob], `voice_${Date.now()}.webm`, { type: blob.type }), 'voice');
        }
      };
      recorder.start();
      recordSecondsRef.current = 0;
      setRecordSeconds(0);
      setRecording(true);
      recordTimerRef.current = window.setInterval(() => {
        recordSecondsRef.current += 1;
        setRecordSeconds(recordSecondsRef.current);
        if (recordSecondsRef.current >= 60) stopRecording();
      }, 1000);
    } catch (err) {
      const name = (err as { name?: string })?.name || '';
      setError(name === 'NotAllowedError' || name === 'PermissionDeniedError' ? '麦克风权限被拒绝，请在浏览器地址栏允许麦克风权限后重试' : `麦克风不可用：${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const stopRecording = () => {
    if (recordTimerRef.current) { window.clearInterval(recordTimerRef.current); recordTimerRef.current = null; }
    setRecording(false);
    try { recorderRef.current?.state !== 'inactive' && recorderRef.current?.stop(); } catch { /* ignore */ }
  };

  const stopRecordingCleanup = () => {
    if (recordTimerRef.current) { window.clearInterval(recordTimerRef.current); recordTimerRef.current = null; }
    try { if (recorderRef.current && recorderRef.current.state !== 'inactive') { recorderRef.current.onstop = null; recorderRef.current.stop(); } } catch { /* ignore */ }
    recordStreamRef.current?.getTracks().forEach((t) => t.stop());
    recordStreamRef.current = null;
    recorderRef.current = null;
  };

  const deleteLocal = async (targets: MessageData[]) => {
    setMenu(null);
    if (!targets.length) return;
    try {
      for (const m of targets) {
        await aimClient.deleteMessageLocal(conversationID, m.clientMsgID).catch(() => undefined);
      }
      const ids = new Set(targets.map((m) => m.clientMsgID));
      setMessages((prev) => prev.filter((m) => !ids.has(m.clientMsgID)));
      queryClient.invalidateQueries({ queryKey: ['conversations'] });
    } catch (e) {
      setError(e instanceof Error ? e.message : '删除消息失败');
    }
  };

  const revoke = async (message: MessageData) => {
    setMenu(null);
    if (!canRecallMessage(message, me.userID)) {
      setNotice('消息已超过 2 分钟撤回时限，无法撤回');
      return;
    }
    try {
      await aimClient.revokeMessage(conversationID, message.clientMsgID);
      setMessages((prev) => prev.map((m) => m.clientMsgID === message.clientMsgID
        ? { ...m, contentType: ContentType.REVOKE, content: bytesToBase64(encodeMessageText('[消息已撤回]')) }
        : m));
      queryClient.invalidateQueries({ queryKey: ['conversations'] });
    } catch (e) {
      setError(e instanceof Error ? e.message : '撤回消息失败');
    }
  };

  /** 危险操作统一二次确认：仅本地删除 / 服务端撤回 */
  const askConfirm = (type: 'delete' | 'revoke', targets: MessageData[]) => {
    setMenu(null);
    if (targets.length) setConfirmAction({ type, targets });
  };

  const runConfirmedAction = async () => {
    const action = confirmAction;
    setConfirmAction(null);
    if (!action) return;
    if (action.type === 'delete') {
      await deleteLocal(action.targets);
      setSelected(new Set());
      setSelectMode(false);
    } else if (action.targets[0]) {
      await revoke(action.targets[0]);
    }
  };

  const toggleSelect = (m: MessageData) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(m.clientMsgID)) next.delete(m.clientMsgID); else next.add(m.clientMsgID);
      return next;
    });
  };

  const runSearch = async () => {
    setSearchBusy(true);
    setSearchPerformed(true);
    setSearchHits([]);
    setSearchError('');
    try {
      const typeMap: Record<string, number[]> = {
        image: [ContentType.PICTURE], video: [ContentType.VIDEO], file: [ContentType.FILE], voice: [ContentType.VOICE], text: [101, 106, 114],
      };
      const params: Parameters<typeof aimClient.searchMessages>[0] = {
        conversationID,
        keywordList: searchKeyword.trim() ? [searchKeyword.trim()] : [],
        senderUserIDList: searchSender.trim() ? [searchSender.trim()] : undefined,
        messageTypeList: typeMap[searchType],
        count: 80,
      };
      if (searchFrom) {
        const from = new Date(searchFrom).getTime();
        if (Number.isFinite(from)) {
          params.searchTimePosition = Math.floor(Date.now() / 1000) + 86400;
          params.searchTimePeriod = Math.max(1, Math.floor((Date.now() - from) / 1000));
        }
      }
      if (!params.keywordList?.length && !params.messageTypeList?.length) {
        setSearchHits(messages.filter((m) => safeText(m).toLowerCase().includes(searchKeyword.trim().toLowerCase())).map((m) => ({ conversationID, message: m })));
        return;
      }
      const hits = await aimClient.searchMessages(params);
      setSearchHits(hits);
    } catch (e) {
      setSearchError(e instanceof Error ? e.message : '搜索消息失败');
    } finally {
      setSearchBusy(false);
    }
  };

  const closeSearch = () => {
    setSearchOpen(false);
    setSearchError('');
    setSearchPerformed(false);
  };

  const locateHit = (hit: SearchMessageHit) => {
    const id = hit.message.clientMsgID;
    if (!messages.some((m) => m.clientMsgID === id)) {
      setMessages((prev) => mergeMessage(prev, hit.message));
    }
    setSearchOpen(false);
    window.setTimeout(() => {
      const el = scrollRef.current?.querySelector(`[data-msgid="${CSS.escape(id)}"]`) as HTMLElement | null;
      el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      setHighlightID(id);
      window.setTimeout(() => setHighlightID(''), 2500);
    }, 60);
  };

  /** 点击引用卡片：定位原消息；如果不在当前已加载页，最多向前翻 5 页历史再定位 */
  const locateMessageByID = async (id: string) => {
    if (!id) return;
    let all = messages;
    if (!all.some((m) => m.clientMsgID === id)) {
      let cursor = cursorRef.current;
      let more = hasMore;
      for (let pageNo = 0; pageNo < 5 && more && cursor; pageNo += 1) {
        try {
          const page = await aimClient.getHistoryPage(conversationID, cursor, PAGE_SIZE);
          all = mergeOlderMessages(all, page.messages);
          cursor = page.nextCursor;
          more = !page.isEnd;
          if (all.some((m) => m.clientMsgID === id)) {
            cursorRef.current = cursor;
            setHasMore(more);
            setMessages(all);
            break;
          }
        } catch (e) {
          setError(e instanceof Error ? e.message : '加载历史消息失败');
          return;
        }
      }
    }
    if (!all.some((m) => m.clientMsgID === id)) {
      setError('未找到目标消息，可能已被删除、撤回或超出可加载范围');
      return;
    }
    if (all.find((m) => m.clientMsgID === id)?.contentType === ContentType.REVOKE) {
      setNotice('原消息已被撤回，无法定位到原内容');
      return;
    }
    window.setTimeout(() => {
      const el = scrollRef.current?.querySelector(`[data-msgid="${CSS.escape(id)}"]`) as HTMLElement | null;
      if (!el) {
        setNotice('已加载原消息，但未能在当前列表中定位');
        return;
      }
      el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      setHighlightID(id);
      window.setTimeout(() => setHighlightID(''), 2500);
    }, 80);
  };

  // 全局搜索跳转定位：已加载则直接滚动；不在当前页时最多向前翻 5 页查找
  useEffect(() => {
    if (!focusMessageID || initialLoading || focusHandledRef.current === focusMessageID) return;
    focusHandledRef.current = focusMessageID;
    const el = scrollRef.current?.querySelector(`[data-msgid="${CSS.escape(focusMessageID)}"]`) as HTMLElement | null;
    if (el) {
      el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      setHighlightID(focusMessageID);
      window.setTimeout(() => setHighlightID(''), 2500);
      return;
    }
    void locateMessageByID(focusMessageID);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusMessageID, initialLoading, messages]);

  const copyMessage = async (message: MessageData) => {
    if (message.contentType === ContentType.PICTURE) {
      const src = parsePicture(message.content)?.sourcePicture?.url || parsePicture(message.content)?.url;
      if (!src) { setNotice('图片地址不存在，无法复制'); return; }
      try {
        if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') throw new Error('unsupported');
        const resp = await fetch(src);
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        const png = await imageBlobToPng(await resp.blob());
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
        setNotice('图片已复制到剪贴板');
      } catch {
        setNotice('复制图片失败：浏览器权限或跨域限制，请使用图片预览中的下载');
      }
      return;
    }
    const text = message.contentType === ContentType.FILE || message.contentType === 150
      ? (parseFile(message.content)?.fileName || '')
      : safeText(message);
    if (!text) { setNotice('该消息没有可复制的文本内容'); return; }
    try {
      await copyText(text);
      setNotice(message.contentType === ContentType.FILE || message.contentType === 150 ? '已复制文件名' : '已复制消息内容');
    } catch {
      setNotice('复制失败，请检查浏览器剪贴板权限');
    }
  };

  const copySelected = async () => {
    const picked = messages.filter((m) => selected.has(m.clientMsgID)).sort(compareByTime);
    if (!picked.length) return;
    const text = picked.map(plainCopyForMessage).filter(Boolean).join('\n');
    if (!text) { setNotice('所选消息没有可复制的文本内容'); return; }
    try {
      await copyText(text);
      setNotice(`已复制 ${picked.length} 条消息`);
    } catch {
      setNotice('复制失败，请检查浏览器剪贴板权限');
    }
  };

  const callBusy = Boolean(callApi.call);
  const replyPreview = replyTarget ? summarizeForReply(replyTarget) : '';
  const menuRecallRemaining = menu ? recallRemainingMs(menu.message, recallTick) : 0;
  const canRecallMenuMessage = Boolean(menu && canRecallMessage(menu.message, me.userID, recallTick));
  const recallExpired = Boolean(
    menu
    && menu.message.sendID === me.userID
    && menu.message.contentType !== ContentType.REVOKE
    && menu.message.status !== 'sending'
    && menu.message.status !== 'failed'
    && menuRecallRemaining <= 0,
  );

  return (
    <Box sx={{ flex: 1, width: '100%', height: '100%', display: 'flex', flexDirection: 'column', minWidth: 0, position: 'relative' }}
      onDragOver={(e) => { e.preventDefault(); if (!dragOver) setDragOver(true); }} onDragLeave={(e) => { if (e.currentTarget === e.target) setDragOver(false); }} onDrop={onDrop}>
      {dragOver && (
        <Box sx={{ position: 'absolute', inset: 8, zIndex: 30, borderRadius: 3, border: '2px dashed', borderColor: 'primary.main', bgcolor: 'rgba(2,122,255,.08)', display: 'grid', placeItems: 'center', pointerEvents: 'none' }}>
          <Typography color="primary" style={{ fontWeight: 700 }}>释放上传文件 / 图片 / 视频</Typography>
        </Box>
      )}
      <Box sx={{ px: 2, py: 1.25, display: 'flex', alignItems: 'center', gap: 1.25, borderBottom: '1px solid', borderColor: 'divider', minHeight: 60 }}>
        {onBack && <IconButton aria-label="返回会话列表" onClick={onBack} sx={{ display: { md: 'none' } }}><ArrowBack /></IconButton>}
        <Avatar src={faceURL} sx={{ width: 36, height: 36 }}>{displayName.slice(0, 1)}</Avatar>
        <Box sx={{ minWidth: 0, flexGrow: 1 }}>
          <Typography style={{ fontWeight: 650 }} noWrap>{displayName}</Typography>
          <Typography data-testid="typing-indicator" variant="caption" color={typingLabel ? 'primary' : 'text.secondary'} sx={{ fontWeight: typingLabel ? 600 : 400 }} noWrap>
            {typingLabel || (isGroup ? `群聊 · ${groupID}` : `用户 ${otherID}`)}
          </Typography>
        </Box>
        <Tooltip title="搜索聊天记录"><IconButton aria-label="搜索聊天记录" size="small" onClick={() => { setSearchOpen(true); setSearchError(''); }}><SearchOutlined fontSize="small" /></IconButton></Tooltip>
        {!isGroup && otherID && (
          <>
            <Tooltip title={callBusy ? '当前正在通话中' : '语音通话'}><span><IconButton aria-label="语音通话" size="small" disabled={callBusy} onClick={() => void callApi.startCall(otherID, CallType.Audio)}><PhoneOutlined fontSize="small" /></IconButton></span></Tooltip>
            <Tooltip title={callBusy ? '当前正在通话中' : '视频通话'}><span><IconButton aria-label="视频通话" size="small" disabled={callBusy} onClick={() => void callApi.startCall(otherID, CallType.Video)}><VideocamOutlined fontSize="small" /></IconButton></span></Tooltip>
          </>
        )}
        {onOpenDetails && <Tooltip title={isGroup ? '群聊信息' : '聊天详情'}><IconButton aria-label={isGroup ? '群聊信息' : '聊天详情'} size="small" onClick={onOpenDetails}><InfoOutlined fontSize="small" /></IconButton></Tooltip>}
      </Box>

      {selectMode && (
        <Box sx={{ px: 2, py: 0.75, display: 'flex', alignItems: 'center', gap: 1, borderBottom: '1px solid', borderColor: 'divider', bgcolor: 'action.hover', flexWrap: 'wrap' }}>
          <Typography variant="body2" sx={{ flexGrow: 1 }}>已选择 {selected.size} 条消息</Typography>
          <Button size="small" disabled={messages.length === 0} onClick={() => setSelected(new Set(messages.map((m) => m.clientMsgID)))}>全选</Button>
          <Button size="small" disabled={selected.size === 0} onClick={() => void copySelected()}>复制所选</Button>
          <Button size="small" startIcon={<ForwardToInboxOutlined />} disabled={selected.size === 0} onClick={() => openForward(messages.filter((m) => selected.has(m.clientMsgID)))}>转发所选</Button>
          <Button size="small" color="error" disabled={selected.size === 0} onClick={() => askConfirm('delete', messages.filter((m) => selected.has(m.clientMsgID)))}>删除所选</Button>
          <Button size="small" onClick={() => { setSelectMode(false); setSelected(new Set()); }}>退出多选</Button>
        </Box>
      )}

      <Box sx={{ position: 'relative', flexGrow: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
        <Box ref={scrollRef} onScroll={handleScroll} sx={{ flexGrow: 1, overflowY: 'auto', py: 2, bgcolor: 'background.default', scrollBehavior: 'auto' }}>
          {initialLoading && <LinearProgress sx={{ mx: 2, mb: 1 }} />}
          {error && <Alert severity="error" sx={{ mx: 2, mb: 1 }} onClose={() => setError('')}>{error}</Alert>}
          {hasMore && messages.length > 0 && (
            <Box sx={{ textAlign: 'center', mb: 1 }}>
              <Button size="small" onClick={() => void loadMore()} disabled={loadingMore} startIcon={loadingMore ? <CircularProgress size={12} /> : undefined}>
                {loadingMore ? '加载中…' : '加载更早消息'}
              </Button>
            </Box>
          )}
          {!hasMore && messages.length > 0 && !initialLoading && (
            <Typography variant="caption" color="text.disabled" sx={{ display: 'block', textAlign: 'center', mb: 1 }}>已显示全部消息</Typography>
          )}
          {!initialLoading && messages.length === 0 && <Typography color="text.secondary" align="center" sx={{ mt: 8 }}>还没有消息，发送第一条开始聊天</Typography>}
          {messages.map((m, i) => {
            const prev = messages[i - 1];
            const showTimeSep = showMessageTime && (!prev || showTimeSeparator(prev.sendTime, m.sendTime));
            const grouped = Boolean(prev && prev.sendID === m.sendID && m.sendTime - prev.sendTime < TIME_GAP_MS && !(showMessageTime && showTimeSeparator(prev.sendTime, m.sendTime)));
            const mentionMe = m.contentType === ContentType.AT_TEXT && m.sendID !== me.userID && Boolean(
              parseAtText(m.content)?.atUserList?.some((id) => id === me.userID || id === 'AtAllTag'),
            );
            return (
              <Fragment key={messageKey(m)}>
                {showTimeSep && (
                  <Box sx={{ display: 'flex', justifyContent: 'center', my: 1.25 }}>
                    <Typography variant="caption" color="text.secondary" sx={{ bgcolor: 'action.hover', px: 1.25, py: 0.35, borderRadius: 99 }}>{formatChatTimestamp(m.sendTime)}</Typography>
                  </Box>
                )}
                {unreadAnchorID && m.clientMsgID === unreadAnchorID && (
                  <Box data-testid="unread-divider" sx={{ display: 'flex', alignItems: 'center', gap: 1, mx: 2, my: 1 }}>
                    <Box sx={{ flexGrow: 1, height: '1px', bgcolor: 'error.main', opacity: 0.45 }} />
                    <Typography variant="caption" color="error.main" sx={{ fontWeight: 600 }}>以下为未读消息</Typography>
                    <Box sx={{ flexGrow: 1, height: '1px', bgcolor: 'error.main', opacity: 0.45 }} />
                  </Box>
                )}
                <MessageBubble
                  message={m}
                  mine={m.sendID === me.userID}
                  onRetry={retry}
                  showAvatar={showAvatars && !grouped}
                  showName={isGroup && !grouped}
                  groupedWithPrev={grouped}
                  showTime={showMessageTime}
                  mentionMe={mentionMe}
                  onRequestMenu={(anchor, message) => { setRecallTick(Date.now()); setMenu({ anchor, message }); }}
                  onLongPress={(anchor, message) => { setRecallTick(Date.now()); setMenu({ anchor, message }); }}
                  onLocateMessage={(id) => void locateMessageByID(id)}
                  selectMode={selectMode}
                  selected={selected.has(m.clientMsgID)}
                  onToggleSelect={toggleSelect}
                  highlighted={highlightID === m.clientMsgID}
                  showReadReceipt={!isGroup}
                />
              </Fragment>
            );
          })}
        </Box>
        {scrollDownVisible && (
          <Button variant="contained" size="small" onClick={scrollToBottom} startIcon={<KeyboardArrowDown />}
            sx={{ position: 'absolute', right: 18, bottom: 14, borderRadius: 99, boxShadow: 3, px: 1.75 }}>
            {newBelow > 0 ? `${newBelow} 条新消息` : '回到底部'}
          </Button>
        )}
      </Box>

      {uploading > 0 && (
        <Box sx={{ px: 2, py: 0.75 }}>
          <LinearProgress variant="determinate" value={uploading} />
          <Typography variant="caption" color="text.secondary">上传中 {uploading}%{uploadingLabel ? ` · ${uploadingLabel}` : ''}</Typography>
        </Box>
      )}
      <Divider />
      <Box sx={{ p: 1.25, pb: 1.5 }}>
        {replyTarget && (
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 0.75, px: 1.25, py: 0.75, borderLeft: '3px solid', borderColor: 'primary.main', bgcolor: 'action.hover', borderRadius: 1.5 }}>
            <Box sx={{ flexGrow: 1, minWidth: 0 }}>
              <Typography variant="caption" color="primary" style={{ fontWeight: 600 }}>回复 {replyTarget.senderNickname || replyTarget.sendID}</Typography>
              <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block' }}>{replyPreview}</Typography>
            </Box>
            <IconButton size="small" onClick={() => setReplyTarget(null)}><Close fontSize="small" /></IconButton>
          </Box>
        )}
        <Paper elevation={0} sx={{ position: 'relative', border: '1px solid', borderColor: 'divider', borderRadius: 2.5, p: 1 }}>
          {isGroup && mention && (
            <Paper elevation={8} data-testid="mention-picker" sx={{ position: 'absolute', bottom: '100%', left: 0, mb: 1, width: { xs: 'calc(100vw - 32px)', sm: 340 }, maxWidth: 360, maxHeight: 260, overflowY: 'auto', borderRadius: 2, border: '1px solid', borderColor: 'divider', zIndex: 21, p: 0.75 }}>
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block', px: 1, py: 0.5 }}>选择要 @ 的成员 · ↑↓ 选择 · Enter 确认 · Esc 取消</Typography>
              {membersQuery.isLoading && <Box sx={{ py: 2, textAlign: 'center' }}><CircularProgress size={18} /></Box>}
              {!membersQuery.isLoading && mentionCandidates.length === 0 && (
                <Typography variant="body2" color="text.secondary" sx={{ px: 1, py: 2, textAlign: 'center' }}>没有匹配的群成员</Typography>
              )}
              {mentionCandidates.map((cand, idx) => (
                <Box
                  key={cand.userID}
                  component="button"
                  type="button"
                  onMouseDown={(e) => { e.preventDefault(); }}
                  onClick={() => insertMention(cand.userID, cand.name)}
                  onMouseEnter={() => setMentionIndex(idx)}
                  sx={{
                    width: '100%', border: 0, borderRadius: 1.5, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 1,
                    px: 1, py: 0.75, textAlign: 'left', bgcolor: idx === mentionIndex ? 'action.selected' : 'transparent', color: 'text.primary',
                    '&:hover': { bgcolor: 'action.hover' },
                  }}
                >
                  <Avatar sx={{ width: 26, height: 26, fontSize: 12 }}>{cand.name.slice(0, 1)}</Avatar>
                  <Box sx={{ minWidth: 0, flexGrow: 1 }}>
                    <Typography variant="body2" noWrap>{cand.name}</Typography>
                    {cand.sub && <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block' }}>{cand.sub}</Typography>}
                  </Box>
                  {cand.userID === 'AtAllTag' && <Typography variant="caption" color="primary">@所有人</Typography>}
                </Box>
              ))}
            </Paper>
          )}
          <EmojiPicker open={emojiOpen} onClose={() => setEmojiOpen(false)} onEmoji={insertEmoji} onSticker={(url, id) => void sendSticker(url, id)} />
          <TextField
            multiline fullWidth maxRows={5} placeholder={`发送消息给 ${displayName}`} value={text}
            inputRef={inputRef}
            onChange={(e: ChangeEvent<HTMLInputElement>) => {
              const value = e.target.value;
              updateText(value);
              detectMention(value, e.target.selectionStart ?? value.length);
            }}
            onSelect={syncSelection}
            onClick={syncSelection}
            onKeyUp={syncSelection}
            onPaste={onPaste}
            onBlur={() => { aimClient.setConversationDraft(conversationID, text).catch(() => undefined); }}
            onKeyDown={(e: KeyboardEvent<HTMLDivElement>) => {
              const composing = e.nativeEvent.isComposing;
              if (isGroup && mention && mentionCandidates.length > 0 && !composing) {
                if (e.key === 'ArrowDown') { e.preventDefault(); setMentionIndex((i) => (i + 1) % mentionCandidates.length); return; }
                if (e.key === 'ArrowUp') { e.preventDefault(); setMentionIndex((i) => (i - 1 + mentionCandidates.length) % mentionCandidates.length); return; }
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  const picked = mentionCandidates[Math.min(mentionIndex, mentionCandidates.length - 1)];
                  if (picked) insertMention(picked.userID, picked.name);
                  return;
                }
              }
              if (e.key === 'Escape') { setMention(null); setReplyTarget(null); setEmojiOpen(false); return; }
              if (e.key === 'Enter' && !composing) {
                const shouldSend = enterToSend ? !e.shiftKey : (e.ctrlKey || e.metaKey);
                if (shouldSend) { e.preventDefault(); void send(); }
              }
            }}
            variant="standard" slotProps={{ input: { disableUnderline: true } }} sx={{ px: 1 }}
          />
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.25, mt: 0.5 }}>
            <input ref={fileRef} type="file" style={{ display: 'none' }} onChange={(e) => e.target.files?.[0] && void upload(e.target.files[0])} />
            <input ref={imageRef} type="file" accept="image/*" style={{ display: 'none' }} onChange={(e) => e.target.files?.[0] && void upload(e.target.files[0], 'image')} />
            <input ref={videoRef} type="file" accept="video/*" style={{ display: 'none' }} onChange={(e) => e.target.files?.[0] && void upload(e.target.files[0], 'video')} />
            <Tooltip title="表情与贴纸"><IconButton aria-label="表情与贴纸" aria-expanded={emojiOpen} data-emoji-toggle="true" size="small" onClick={() => { setEmojiOpen((v) => !v); setMention(null); }}><EmojiEmotionsOutlined /></IconButton></Tooltip>
            {isGroup && (
              <Tooltip title="@ 群成员"><IconButton aria-label="@ 群成员" size="small" disabled={membersQuery.isLoading} onClick={() => {
                const input = inputRef.current;
                if (input) input.focus();
                const cursor = input?.selectionStart ?? textRef.current.length;
                setMention({ start: cursor, query: '' }); setMentionIndex(0); setEmojiOpen(false);
              }}><AlternateEmail fontSize="small" /></IconButton></Tooltip>
            )}
            <Tooltip title="发送图片"><IconButton aria-label="发送图片" size="small" onClick={() => imageRef.current?.click()} disabled={uploading > 0}><ImageOutlined /></IconButton></Tooltip>
            <Tooltip title="截图发送（直接截取当前页面，框选后可标注并发送）"><span><IconButton aria-label="截图发送" size="small" onClick={() => void startScreenshot()} disabled={uploading > 0}><ContentCut fontSize="small" /></IconButton></span></Tooltip>
            <Tooltip title="发送视频"><IconButton aria-label="发送视频" size="small" onClick={() => videoRef.current?.click()} disabled={uploading > 0}><VideoLibraryOutlined fontSize="small" /></IconButton></Tooltip>
            <Tooltip title="发送文件"><IconButton aria-label="发送文件" size="small" onClick={() => fileRef.current?.click()} disabled={uploading > 0}><AttachFile /></IconButton></Tooltip>
            {recording ? (
              <Tooltip title="点击结束并发送语音"><Button size="small" color="error" aria-label={`结束录音并发送，已录制 ${recordSeconds} 秒`} startIcon={<StopCircleOutlined />} onClick={stopRecording}>结束 {recordSeconds}s</Button></Tooltip>
            ) : (
              <Tooltip title="录制语音消息"><span><IconButton aria-label="录制语音消息" size="small" onClick={() => void startRecording()} disabled={uploading > 0}><Mic fontSize="small" /></IconButton></span></Tooltip>
            )}
            <Box sx={{ flexGrow: 1 }} />
            <Typography variant="caption" color="text.secondary" sx={{ mr: 1, display: { xs: 'none', sm: 'block' } }}>{enterToSend ? 'Enter 发送 · Shift+Enter 换行' : 'Enter 换行 · Ctrl/Cmd+Enter 发送'}</Typography>
            <Button variant="contained" endIcon={sending ? <CircularProgress size={16} color="inherit" /> : <Send />} disabled={sending || !text.trim()} onClick={() => void send()}>发送</Button>
          </Box>
        </Paper>
      </Box>

      <Menu anchorEl={menu?.anchor ?? null} open={Boolean(menu)} onClose={() => setMenu(null)}>
        {menu && (
          <MenuItem onClick={() => { const target = menu.message; setMenu(null); void copyMessage(target); }}><ListItemIcon><ContentCopyOutlined fontSize="small" /></ListItemIcon><ListItemText>{copyMenuLabel(menu.message)}</ListItemText></MenuItem>
        )}
        {menu && canForwardMessage(menu.message) && (
          <MenuItem onClick={() => openForward([menu.message])}><ListItemIcon><ForwardToInboxOutlined fontSize="small" /></ListItemIcon><ListItemText>转发</ListItemText></MenuItem>
        )}
        {menu && (
          <MenuItem onClick={() => { setSelectMode(true); setSelected(new Set([menu.message.clientMsgID])); setMenu(null); }}><ListItemIcon><CheckBoxOutlined fontSize="small" /></ListItemIcon><ListItemText>多选</ListItemText></MenuItem>
        )}
        {menu && (
          <MenuItem onClick={() => { setReplyTarget(menu.message); setMenu(null); }}><ListItemIcon><ReplyOutlined fontSize="small" /></ListItemIcon><ListItemText>引用</ListItemText></MenuItem>
        )}
        {menu && menu.message.contentType === ContentType.PICTURE && (
          <MenuItem onClick={() => {
            const pic = parsePicture(menu.message.content);
            const src = pic?.sourcePicture?.url || pic?.url;
            const name = pic?.fileName || 'aim-image.png';
            setMenu(null);
            void saveMedia(src, name);
          }}>
            <ListItemIcon><DownloadOutlined fontSize="small" /></ListItemIcon><ListItemText>保存图片</ListItemText>
          </MenuItem>
        )}
        {menu && menu.message.contentType === ContentType.VIDEO && (
          <MenuItem onClick={() => {
            const video = parseVideo(menu.message.content);
            const src = video?.videoUrl || video?.url;
            const name = video?.fileName || 'aim-video.mp4';
            setMenu(null);
            void saveMedia(src, name);
          }}>
            <ListItemIcon><DownloadOutlined fontSize="small" /></ListItemIcon><ListItemText>保存视频</ListItemText>
          </MenuItem>
        )}
        {menu && menu.message.sendID === me.userID && menu.message.status === 'failed' && (
          <MenuItem onClick={() => { const target = menu.message; setMenu(null); retry(target); }}>
            <ListItemIcon><ReplayOutlined fontSize="small" /></ListItemIcon><ListItemText>重新发送</ListItemText>
          </MenuItem>
        )}
        {menu && menu.message.sendID === me.userID && menu.message.contentType !== ContentType.REVOKE
          && menu.message.status !== 'sending' && menu.message.status !== 'failed' && (
          <MenuItem disabled={!canRecallMenuMessage} onClick={() => { if (canRecallMenuMessage) askConfirm('revoke', [menu.message]); }}>
            <ListItemIcon><UndoOutlined fontSize="small" /></ListItemIcon>
            <ListItemText
              primary="撤回消息"
              secondary={canRecallMenuMessage
                ? `剩余 ${formatRecallRemaining(menuRecallRemaining)}`
                : recallExpired ? '已超过 2 分钟时限' : '当前消息暂不可撤回'}
            />
          </MenuItem>
        )}
        {menu && (
          <MenuItem onClick={() => { setDetail(menu.message); setMenu(null); }}><ListItemIcon><DetailOutlined fontSize="small" /></ListItemIcon><ListItemText>消息详情</ListItemText></MenuItem>
        )}
        {menu && (
          <MenuItem sx={{ color: 'error.main' }} onClick={() => askConfirm('delete', [menu.message])}><ListItemIcon><DeleteOutlined fontSize="small" color="error" /></ListItemIcon><ListItemText>仅本地删除</ListItemText></MenuItem>
        )}
      </Menu>

      <Dialog open={searchOpen} onClose={closeSearch} fullWidth maxWidth="sm">
        <DialogTitle sx={{ display: 'flex', alignItems: 'center' }}>搜索聊天记录 <Box sx={{ flexGrow: 1 }} /><IconButton size="small" aria-label="关闭搜索" onClick={closeSearch}><Close fontSize="small" /></IconButton></DialogTitle>
        <DialogContent dividers>
          <Box sx={{ display: 'grid', gap: 1, gridTemplateColumns: { xs: '1fr', sm: '2fr 1fr' } }}>
            <TextField size="small" label="关键词" value={searchKeyword} onChange={(e) => setSearchKeyword(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void runSearch(); }} />
            <FormControl size="small"><InputLabel>消息类型</InputLabel>
              <Select label="消息类型" value={searchType} onChange={(e) => setSearchType(e.target.value)}>
                <SelectItem value="all">全部</SelectItem><SelectItem value="text">文本</SelectItem><SelectItem value="image">图片</SelectItem>
                <SelectItem value="video">视频</SelectItem><SelectItem value="file">文件</SelectItem><SelectItem value="voice">语音</SelectItem>
              </Select>
            </FormControl>
          </Box>
          <Box sx={{ display: 'grid', gap: 1, gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, mt: 1 }}>
            <TextField size="small" label="发送者用户 ID" value={searchSender} onChange={(e) => setSearchSender(e.target.value)} />
            <TextField size="small" label="起始日期" type="date" value={searchFrom} onChange={(e) => setSearchFrom(e.target.value)} slotProps={{ inputLabel: { shrink: true } }} />
          </Box>
          <Button variant="contained" sx={{ mt: 1.5 }} onClick={() => void runSearch()} disabled={searchBusy} startIcon={searchBusy ? <CircularProgress size={14} /> : <SearchOutlined />}>搜索</Button>
          {searchError && <Alert severity="error" sx={{ mt: 1.5 }}>{searchError}</Alert>}
          <Box sx={{ mt: 1.5 }}>
            {searchHits.map((hit) => (
              <Box key={hit.message.clientMsgID} role="button" tabIndex={0} onClick={() => locateHit(hit)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); locateHit(hit); } }} sx={{ p: 1, borderRadius: 1.5, cursor: 'pointer', '&:hover': { bgcolor: 'action.hover' }, display: 'flex', gap: 1, alignItems: 'center' }}>
                <Box sx={{ minWidth: 0, flexGrow: 1 }}>
                  <Typography variant="body2" noWrap>{highlightKeyword(describeHit(hit.message), searchKeyword)}</Typography>
                  <Typography variant="caption" color="text.secondary">{hit.message.senderNickname || hit.message.sendID} · {new Date(hit.message.sendTime).toLocaleString()}</Typography>
                </Box>
              </Box>
            ))}
            {searchBusy && <Box sx={{ py: 3, textAlign: 'center' }}><CircularProgress size={22} /></Box>}
            {!searchBusy && !searchHits.length && <Typography variant="body2" color="text.secondary" align="center" sx={{ py: 4 }}>{searchPerformed ? '没有找到匹配的聊天记录，请尝试调整关键词或筛选条件' : '输入关键词或选择筛选条件后搜索本地聊天记录'}</Typography>}
          </Box>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(detail)} onClose={() => setDetail(null)} fullWidth maxWidth="xs">
        <DialogTitle>消息详情</DialogTitle>
        <DialogContent dividers>
          {detail && (
            <Box sx={{ display: 'grid', gridTemplateColumns: '88px minmax(0, 1fr)', rowGap: 1.25, columnGap: 1.5 }}>
              <DetailRow label="发送者" value={detail.sendID === me.userID ? `我（${me.nickname || me.userID}）` : (detail.senderNickname || detail.sendID)} />
              <DetailRow label="发送时间" value={detail.sendTime ? new Date(detail.sendTime).toLocaleString('zh-CN', { hour12: false }) : '未知'} />
              <DetailRow label="消息类型" value={messageTypeLabel(detail)} />
              <DetailRow label="会话类型" value={detail.groupID ? '群聊' : '单聊'} />
              <DetailRow label="发送状态" value={messageStatusLabel(detail)} tone={detail.status === 'failed' ? 'error' : undefined} />
              {detail.status === 'failed' && detail.error && <DetailRow label="失败原因" value={describeSendFailure(detail.error).label} tone="error" />}
              {detail.contentType === ContentType.QUOTE && <DetailRow label="关联信息" value="引用回复（点击气泡中的引用卡片可定位原消息）" />}
              {detail.contentType === ContentType.AT_TEXT && <DetailRow label="关联信息" value="群聊 @ 消息（atUserList 随消息同步）" />}
              <DetailRow label="内容摘要" value={messageSummaryForDetail(detail)} />
            </Box>
          )}
        </DialogContent>
        <DialogActions><Button onClick={() => setDetail(null)}>关闭</Button></DialogActions>
      </Dialog>

      <ForwardDialog
        open={Boolean(forwardPlan)}
        messages={forwardPlan?.messages ?? []}
        onClose={() => setForwardPlan(null)}
        onDone={(target, count) => {
          const targetCID = target.conversationID;
          const countSent = count;
          setForwardPlan(null);
          setSelectMode(false);
          setSelected(new Set());
          setNotice(`已转发 ${countSent} 条消息至 ${target.name}`);
          queryClient.invalidateQueries({ queryKey: ['conversations'] });
          if (targetCID === conversationID) {
            aimClient.getHistoryPage(conversationID, '', PAGE_SIZE).then((page) => {
              if (page.messages.length) setMessages((prev) => page.messages.reduce((acc, item) => mergeMessage(acc, item), prev));
            }).catch(() => undefined);
          }
        }}
      />

      <Snackbar open={Boolean(notice)} autoHideDuration={2600} onClose={() => setNotice('')} anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}>
        <Alert severity="info" onClose={() => setNotice('')} sx={{ py: 0.5 }}>{notice}</Alert>
      </Snackbar>

      <Dialog open={Boolean(confirmAction)} onClose={() => setConfirmAction(null)} fullWidth maxWidth="xs">
        <DialogTitle>{confirmAction?.type === 'revoke' ? '撤回消息' : '仅本地删除消息'}</DialogTitle>
        <DialogContent dividers>
          <Typography variant="body2">
            {confirmAction?.type === 'revoke'
              ? '撤回后，双方聊天中都会显示“消息已撤回”，此操作不可撤销。仅支持撤回 2 分钟内发送的消息（引用消息也可撤回）。'
              : `将从当前设备删除 ${confirmAction?.targets.length ?? 0} 条消息，不会影响对方和其他设备上的记录。`}
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirmAction(null)}>取消</Button>
          <Button variant="contained" color={confirmAction?.type === 'revoke' ? 'primary' : 'error'} onClick={() => void runConfirmedAction()}>
            {confirmAction?.type === 'revoke' ? '确认撤回' : '确认删除'}
          </Button>
        </DialogActions>
      </Dialog>

      <ScreenshotDialog
        sourceCanvas={screenshotCanvas}
        onClose={closeScreenshot}
        onCapture={sendScreenshot}
        onDone={finishScreenshot}
      />
    </Box>
  );
}

function decodeMessageTextSafe(base64: string): string {
  try { return decodeMessageTextBase64(base64); } catch { return base64; }
}

function decodeMessageTextBase64(content: string): string {
  try {
    const binary = atob(content);
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  } catch { return content; }
}

function safeText(message: MessageData): string {
  if ([ContentType.TEXT, ContentType.AT_TEXT, ContentType.QUOTE, ContentType.COMMON, ContentType.MARKDOWN_TEXT, ContentType.ADVANCED_TEXT].includes(message.contentType as never)) {
    return decodeTextContent(message.content);
  }
  return conversationPreview(message.contentType, decodeMessageTextSafe(message.content)) || '';
}

function describeHit(message: MessageData): string {
  return conversationPreview(message.contentType, decodeMessageTextSafe(message.content)) || '[消息]';
}

function summarizeForReply(message: MessageData): string {
  return conversationPreview(message.contentType, decodeMessageTextSafe(message.content)) || '[消息]';
}

function DetailRow({ label, value, tone }: { label: string; value: string; tone?: 'error' }) {
  return (
    <>
      <Typography variant="caption" color="text.secondary">{label}</Typography>
      <Typography variant="body2" color={tone === 'error' ? 'error.main' : 'text.primary'} sx={{ wordBreak: 'break-word', whiteSpace: 'pre-wrap' }}>{value}</Typography>
    </>
  );
}

function messageTypeLabel(m: MessageData): string {
  if (m.sessionType === 4 || m.contentType === 210) return '系统提示';
  if (isNoticeType(m.contentType)) return `系统通知：${NOTICE_LABELS[m.contentType || 0] || ''}`;
  if (m.contentType === 101) return '文本';
  if (m.contentType === 102) return '图片';
  if (m.contentType === 103) return '语音';
  if (m.contentType === 104) return '视频';
  if (m.contentType === 105 || (m.contentType as number) === 150) return '文件';
  if (m.contentType === 106) return '@ 消息';
  if (m.contentType === 107) return '聊天记录';
  if (m.contentType === 108) return '个人名片';
  if (m.contentType === 109) return '位置';
  if (m.contentType === 110) return parseJsonObject(m.content)?.customType === 'sticker' ? '贴纸表情' : '自定义消息';
  if (m.contentType === 111) return '已撤回消息';
  if (m.contentType === 114) return '引用回复';
  if (m.contentType === 123) return '语音通话记录';
  if (m.contentType === 124) return '视频通话记录';
  if ([117, 118, 200].includes(m.contentType as number)) return '文本';
  return '系统通知';
}

function messageStatusLabel(m: MessageData): string {
  switch (m.status) {
    case 'sending': return '正在发送';
    case 'failed': return '发送失败';
    case 'sent': return '已发送到服务器';
    default: return '已收到';
  }
}

function messageSummaryForDetail(m: MessageData): string {
  if (m.contentType === 102) return parsePicture(m.content)?.fileName || '[图片]';
  if (m.contentType === 103) return '[语音]';
  if (m.contentType === 104) return '[视频]';
  if (m.contentType === 105 || (m.contentType as number) === 150) {
    const file = parseFile(m.content);
    return `${file?.fileName || '文件'}${file?.fileSize ? `（${Math.round(file.fileSize / 1024)} KB）` : ''}`;
  }
  if (m.contentType === 114) {
    const quote = parseJsonObject(m.content);
    const elem = (quote?.quoteElem && typeof quote.quoteElem === 'object' ? quote.quoteElem : quote) as Record<string, unknown> | undefined;
    return typeof elem?.text === 'string' ? elem.text : '[引用消息]';
  }
  if (m.contentType === 106) return parseAtText(m.content)?.text || '[（@ 消息）]';
  if (m.contentType === 123 || m.contentType === 124) return '通话记录';
  if (m.contentType === 110) {
    const custom = parseJsonObject(m.content);
    if (custom?.customType === 'sticker') return '贴纸表情';
  }
  if (m.sessionType === 4 || m.contentType === 210) return decodeTextContent(m.content) || '系统提示';
  return safeText(m) || '[无文本内容]';
}

function copyMenuLabel(m: MessageData): string {
  if (m.contentType === 102) return '复制图片';
  if (m.contentType === 105 || (m.contentType as number) === 150) return '复制文件名';
  return '复制';
}

function plainCopyForMessage(m: MessageData): string {
  if (m.contentType === 102) return '[图片]';
  if (m.contentType === 103) return '[语音]';
  if (m.contentType === 104) return '[视频]';
  if (m.contentType === 105 || (m.contentType as number) === 150) return parseFile(m.content)?.fileName || '[文件]';
  return safeText(m);
}

async function imageBlobToPng(blob: Blob): Promise<Blob> {
  if (blob.type === 'image/png') return blob;
  const bitmap = await createImageBitmap(blob);
  try {
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return blob;
    ctx.drawImage(bitmap, 0, 0);
    const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    return png || blob;
  } finally {
    bitmap.close?.();
  }
}

function highlightKeyword(text: string, keyword: string): ReactNode {
  const q = keyword.trim();
  if (!q) return text;
  const idx = text.toLowerCase().indexOf(q.toLowerCase());
  if (idx < 0) return text;
  return (
    <>
      {text.slice(0, idx)}
      <Box component="mark" sx={{ bgcolor: 'rgba(255,193,7,.38)', color: 'inherit', px: 0.1, borderRadius: 0.5 }}>{text.slice(idx, idx + q.length)}</Box>
      {text.slice(idx + q.length)}
    </>
  );
}

function readVideoDuration(file: File): Promise<number> {
  return new Promise((resolve, reject) => {
    const video = document.createElement('video');
    const url = URL.createObjectURL(file);
    video.preload = 'metadata';
    video.onloadedmetadata = () => { URL.revokeObjectURL(url); resolve(Number.isFinite(video.duration) ? video.duration : 0); };
    video.onerror = () => { URL.revokeObjectURL(url); reject(new Error('读取视频信息失败')); };
    video.src = url;
  });
}

function canForwardMessage(m: MessageData): boolean {
  if (!m || !m.contentType) return false;
  if (m.status === 'sending' || m.status === 'failed') return false;
  if (m.sessionType === 4) return false;
  if (isNoticeType(m.contentType)) return false;
  // 撤回、输入状态、引用、通话记录不具备可复制转发正文
  if ([111, 113, 114, 123, 124].includes(m.contentType)) return false;
  return true;
}

function messageKey(m: MessageData): string {
  return m.clientMsgID || m.serverMsgID || `${m.sendID}-${m.sendTime}-${m.contentType}`;
}

function showTimeSeparator(prevTs: number, ts: number): boolean {
  if (!prevTs || !ts) return true;
  if (new Date(prevTs).toDateString() !== new Date(ts).toDateString()) return true;
  return ts - prevTs > TIME_GAP_MS;
}

function compareByTime(a: MessageData, b: MessageData): number {
  // AIM ID Standard 1.0：以 conversation_seq 为主序，未分配 seq 的本地待发送消息排在最后。
  return compareMessageOrder(a, b);
}

function mergeMessage(list: MessageData[], incoming: MessageData): MessageData[] {
  const idx = list.findIndex((m) => (incoming.clientMsgID && m.clientMsgID === incoming.clientMsgID)
    || (incoming.serverMsgID && m.serverMsgID === incoming.serverMsgID));
  if (idx >= 0) {
    const next = [...list];
    next[idx] = { ...next[idx], ...incoming, clientMsgID: next[idx].clientMsgID || incoming.clientMsgID };
    return next.sort(compareByTime);
  }
  return [...list, incoming].sort(compareByTime);
}

function mergeOlderMessages(prev: MessageData[], older: MessageData[]): MessageData[] {
  const seen = new Set<string>();
  const result: MessageData[] = [];
  for (const m of [...older, ...prev]) {
    const key = m.clientMsgID || m.serverMsgID || `${m.sendID}-${m.sendTime}-${m.contentType}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(m);
  }
  return result.sort(compareByTime);
}




