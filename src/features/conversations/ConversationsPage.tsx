import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert, Avatar, Badge, Box, Button, Chip, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, Divider, IconButton,
  InputAdornment, List, ListItemAvatar, ListItemButton, ListItemText, Menu, MenuItem, ListItemIcon, Stack, TextField, Tooltip, Typography, useMediaQuery, useTheme,
} from '@mui/material';
import {
  AddComment, Search, Refresh, PushPinOutlined, NotificationsOffOutlined, DoneAllOutlined, DeleteOutlined, DeleteSweepOutlined,
  MoreVertOutlined, PhoneOutlined, VideocamOutlined, ChatBubbleOutlined, InfoOutlined, SearchOutlined,
} from '@mui/icons-material';
import { useSearchParams } from 'react-router-dom';
import { aimClient } from '../../services/aim/client';
import { decodeMessageText } from '../../services/aim-client/protocol';
import { useAuthStore } from '../../stores/auth';
import { useRuntimeStore } from '../../stores/runtime';
import { IS_DEV_TEST_ENV } from '../../config';
import { ChatPanel } from '../chat/ChatPanel';
import { useCall } from '../calls/CallProvider';
import { CallType } from '../../services/rtc/client';
import { rtcEvents } from '../../services/rtc/events';
import { directConversationID, groupConversationID, conversationPeer } from '../../utils/conversation';
import { conversationPreview } from '../../utils/messagePreview';
import { shortTime } from '../../utils/format';
import { getDraft, subscribeDrafts } from '../../utils/drafts';
import type { AIMUser, Conversation, GroupInfo, MessageData } from '../../types/aim';

export function ConversationsPage() {
  const muiTheme = useTheme();
  const me = useAuthStore((s) => s.user)!;
  const isMobile = useMediaQuery(muiTheme.breakpoints.down('md'));
  const [params, setParams] = useSearchParams();
  const activeID = params.get('c') || '';
  const peer = params.get('peer') || '';
  const focusMessageID = params.get('m') || '';
  const openSearchOnMount = params.get('s') === '1';
  const connection = useRuntimeStore((s) => s.connection);
  const [filter, setFilter] = useState('');
  const [newOpen, setNewOpen] = useState(false);
  const [newPeer, setNewPeer] = useState('');
  const [newError, setNewError] = useState('');
  const [respondError, setRespondError] = useState('');
  const [actionError, setActionError] = useState('');
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [chatRefreshKey, setChatRefreshKey] = useState(0);
  const [ctx, setCtx] = useState<{ x: number; y: number; conversation: Conversation } | null>(null);
  const [confirmClear, setConfirmClear] = useState<Conversation | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<Conversation | null>(null);
  const [, setDraftTick] = useState(0);
  const longPressRef = useRef<number | null>(null);
  const longPressFiredRef = useRef<{ x: number; y: number } | null>(null);
  const unreadCaptureRef = useRef<{ id: string; count: number } | null>(null);
  const activeIDRef = useRef(activeID);
  activeIDRef.current = activeID;
  const convInvalidateRef = useRef<number | null>(null);
  const strangerInvalidateRef = useRef<number | null>(null);
  const clearLongPress = () => {
    if (longPressRef.current !== null) {
      window.clearTimeout(longPressRef.current);
      longPressRef.current = null;
    }
    longPressFiredRef.current = null;
  };
  useEffect(() => clearLongPress, []);
  const qc = useQueryClient();
  const conversations = useQuery({ queryKey: ['conversations'], queryFn: () => aimClient.getConversations(), staleTime: 5000 });
  const strangerRequests = useQuery({
    queryKey: ['stranger-requests'],
    queryFn: () => aimClient.getStrangerMsgRequests([1]),
    // 没有独立的陌生人请求内核事件，保留 60s 兜底；新会话/新消息事件会立即触发刷新
    refetchInterval: 60000,
    retry: false,
  });
  const pendingRequests = strangerRequests.data ?? [];

  useEffect(() => subscribeDrafts(() => setDraftTick((n) => n + 1)), []);

  useEffect(() => {
    const scheduleConversations = (delay = 250) => {
      if (convInvalidateRef.current) window.clearTimeout(convInvalidateRef.current);
      convInvalidateRef.current = window.setTimeout(() => {
        convInvalidateRef.current = null;
        void qc.invalidateQueries({ queryKey: ['conversations'] });
      }, delay);
    };
    const scheduleStrangerRequests = () => {
      if (strangerInvalidateRef.current) window.clearTimeout(strangerInvalidateRef.current);
      strangerInvalidateRef.current = window.setTimeout(() => {
        strangerInvalidateRef.current = null;
        void qc.invalidateQueries({ queryKey: ['stranger-requests'] });
      }, 600);
    };
    const offMessage = aimClient.subscribeEvents('message', (message) => {
      const conversationID = message.groupID
        ? groupConversationID(message.groupID)
        : directConversationID(message.sendID, message.recvID || me.userID);
      let existing = false;
      qc.setQueryData<Conversation[]>(['conversations'], (prev) => {
        if (!prev) return prev;
        const idx = prev.findIndex((c) => c.conversationID === conversationID);
        if (idx < 0) return prev;
        existing = true;
        const incoming = message.sendID !== me.userID;
        const activeNow = activeIDRef.current === conversationID;
        const updated: Conversation = {
          ...prev[idx],
          msgInfo: { ...(prev[idx].msgInfo ?? {}), ...pickMsgInfo(message) },
          unreadCount: incoming && !activeNow ? (prev[idx].unreadCount || 0) + 1 : prev[idx].unreadCount,
        };
        const next = [...prev];
        next[idx] = updated;
        return sortConversations(next);
      });
      // 陌生人的首条消息不会出现在现有会话中：当作陌生请求/新会话信号刷新；普通消息已本地乐观更新，等 conversation 事件校准
      if (!existing) {
        scheduleConversations(200);
        scheduleStrangerRequests();
      }
    });
    const offConversation = aimClient.subscribeEvents('conversation', () => {
      // SDK 一次同步/已读/草稿更新可能连续推送多个会话事件，合并成一次列表刷新，避免请求风暴拖慢切换
      scheduleConversations(250);
    });
    // 好友/群资料变化会影响会话名称与头像，通过事件回调刷新列表
    const offFriend = aimClient.subscribeEvents('friend', (event) => {
      if (event.type === 'friendInfoChanged' || event.type === 'friendDeleted' || event.type === 'friendAdded') scheduleConversations(250);
    });
    const offGroup = aimClient.subscribeEvents('group', () => scheduleConversations(250));
    const offSync = aimClient.subscribeEvents('syncFinished', () => {
      scheduleConversations(100);
      scheduleStrangerRequests();
    });
    const offConnection = aimClient.subscribeEvents('connection', (state) => {
      if (state === 'connected') scheduleConversations(150);
    });
    // 通话结束事件回调：刷新会话列表里的通话记录/最新消息预览
    const offRtcCall = rtcEvents.on('callEnded', () => scheduleConversations(200));
    return () => {
      offMessage(); offConversation(); offFriend(); offGroup(); offSync(); offConnection(); offRtcCall();
      if (convInvalidateRef.current) { window.clearTimeout(convInvalidateRef.current); convInvalidateRef.current = null; }
      if (strangerInvalidateRef.current) { window.clearTimeout(strangerInvalidateRef.current); strangerInvalidateRef.current = null; }
    };
  }, [me.userID, qc]);

  const respondRequest = async (fromUserID: string, handleResult: number) => {
    setRespondError('');
    try {
      await aimClient.respondStrangerMsgRequest(fromUserID, handleResult);
      await strangerRequests.refetch();
      qc.invalidateQueries({ queryKey: ['conversations'] });
    } catch (error) {
      setRespondError(error instanceof Error ? error.message : '处理陌生人消息请求失败');
    }
  };

  const list = useMemo(() => sortConversations((conversations.data ?? []).filter((c) => !filter || (c.displayName || '').toLowerCase().includes(filter.toLowerCase()))), [conversations.data, filter]);
  const active = (conversations.data ?? []).find((c) => c.conversationID === activeID);
  const showChat = Boolean(activeID);

  const open = (id: string, p?: string, m?: string, openSearch = false) => {
    // 在乐观清零前捕获真实未读数，供聊天页绘制“以下为未读消息”分界线
    const current = (conversations.data ?? []).find((c) => c.conversationID === id);
    unreadCaptureRef.current = { id, count: current?.unreadCount || 0 };
    // 点击会话立即乐观清零未读角标，服务端已读由 ChatPanel 标记并校验
    patchCached(id, { unreadCount: 0 });
    const next = new URLSearchParams(); next.set('c', id); if (p) next.set('peer', p); if (m) next.set('m', m); if (openSearch) next.set('s', '1'); setParams(next);
    setDetailsOpen(false);
  };

  const openConversationDetail = (c: Conversation) => {
    if (activeID !== c.conversationID) {
      const p = c.conversationID.startsWith('si_') ? conversationPeer(c.conversationID, me.userID) : '';
      open(c.conversationID, p);
    }
    setDetailsOpen(true);
  };

  const startChat = () => {
    const id = newPeer.trim();
    if (!/^[a-zA-Z0-9_.-]{2,64}$/.test(id)) { setNewError('请输入合法用户 ID'); return; }
    if (id === me.userID) { setNewError('不能和自己聊天'); return; }
    const cid = directConversationID(me.userID, id);
    setNewOpen(false); setNewPeer(''); setNewError(''); open(cid, id);
  };

  const patchCached = (id: string, patch: Partial<Conversation>) => {
    qc.setQueryData<Conversation[]>(['conversations'], (prev) => prev ? sortConversations(prev.map((c) => c.conversationID === id ? { ...c, ...patch } : c)) : prev);
  };

  const updateConversation = async (c: Conversation, patch: { isPinned?: boolean; recvMsgOpt?: number }) => {
    setActionError('');
    const previous = { isPinned: c.isPinned, recvMsgOpt: c.recvMsgOpt };
    patchCached(c.conversationID, patch);
    try {
      await aimClient.setConversation(c.conversationID, patch);
      qc.invalidateQueries({ queryKey: ['conversations'] });
    } catch (e) {
      patchCached(c.conversationID, previous);
      const suffix = '（若当前 SDK 本地数据库未重建，请重新登录后重试）';
      setActionError(`${e instanceof Error ? e.message : '会话设置失败'}${suffix}`);
    }
  };

  const markRead = async (c: Conversation) => {
    setActionError('');
    patchCached(c.conversationID, { unreadCount: 0 });
    try {
      await aimClient.markConversationRead(c.conversationID);
      qc.invalidateQueries({ queryKey: ['conversations'] });
    } catch (e) {
      setActionError(e instanceof Error ? e.message : '标记已读失败');
      qc.invalidateQueries({ queryKey: ['conversations'] });
    }
  };

  const deleteConversation = async (c: Conversation) => {
    setConfirmDelete(null);
    setActionError('');
    try {
      await aimClient.hideConversation(c.conversationID);
      qc.setQueryData<Conversation[]>(['conversations'], (prev) => prev?.filter((item) => item.conversationID !== c.conversationID));
      if (activeID === c.conversationID) setParams({});
      qc.invalidateQueries({ queryKey: ['conversations'] });
    } catch (e) {
      setActionError(e instanceof Error ? e.message : '删除会话失败');
    }
  };

  const clearMessages = async (c: Conversation) => {
    setConfirmClear(null);
    setActionError('');
    try {
      await aimClient.clearConversationMessages(c.conversationID);
      patchCached(c.conversationID, { unreadCount: 0, msgInfo: undefined, draftText: undefined });
      setChatRefreshKey((k) => k + 1);
      qc.invalidateQueries({ queryKey: ['conversations'] });
    } catch (e) {
      setActionError(e instanceof Error ? e.message : '清空本地聊天记录失败');
    }
  };

  const openCtx = (target: HTMLElement, c: Conversation) => {
    const rect = target.getBoundingClientRect();
    setCtx({ x: rect.right - 8, y: rect.bottom, conversation: c });
  };

  const initialUnread = unreadCaptureRef.current?.id === activeID ? unreadCaptureRef.current.count : (active?.unreadCount || 0);
  const detailProps = active ? { conversation: active, onPatch: (patch: { isPinned?: boolean; recvMsgOpt?: number }) => void updateConversation(active, patch), onMarkRead: () => void markRead(active), onClear: () => setConfirmClear(active), onDelete: () => void deleteConversation(active), onClose: () => setDetailsOpen(false) } : null;

  return (
    <Box sx={{ height: { xs: 'calc(100dvh - 56px)', md: '100vh' }, display: 'flex', minHeight: 0 }}>
      <Box sx={{ width: { xs: '100%', md: 320 }, flexShrink: 0, borderRight: '1px solid', borderColor: 'divider', display: showChat ? { xs: 'none', md: 'flex' } : 'flex', flexDirection: 'column', bgcolor: 'background.paper' }}>
        <Box sx={{ p: 1.5, borderBottom: '1px solid', borderColor: 'divider' }}>
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center', mb: 1.25 }}>
            <Typography variant="h6" style={{ fontWeight: 700 }} sx={{ flexGrow: 1 }}>消息</Typography>
            <Tooltip title="刷新会话"><IconButton size="small" onClick={() => conversations.refetch()}><Refresh fontSize="small" /></IconButton></Tooltip>
            <Tooltip title="发起新会话"><IconButton size="small" onClick={() => setNewOpen(true)}><AddComment fontSize="small" /></IconButton></Tooltip>
          </Stack>
          <TextField size="small" fullWidth placeholder="搜索会话" value={filter} onChange={(e) => setFilter(e.target.value)} slotProps={{ input: { startAdornment: <InputAdornment position="start"><Search fontSize="small" /></InputAdornment> } }} />
        </Box>
        {actionError && <Alert severity="error" sx={{ m: 1 }} onClose={() => setActionError('')}>{actionError}</Alert>}
        {strangerRequests.isError && (
          <Alert severity="warning" sx={{ m: 1 }}>
            陌生人消息请求读取失败：{strangerRequests.error instanceof Error ? strangerRequests.error.message : '未知错误'}
          </Alert>
        )}
        {pendingRequests.length > 0 && (
          <Box sx={{ p: 1, borderBottom: '1px solid', borderColor: 'divider', bgcolor: 'action.hover' }}>
            <Typography variant="caption" color="text.secondary">陌生人消息请求（{pendingRequests.length}）</Typography>
            {pendingRequests.map((r) => (
              <Stack key={r.fromUserID} spacing={0.5} sx={{ py: 0.75 }}>
                <Typography variant="body2" noWrap>{r.fromUserID} 请求与你聊天</Typography>
                {r.reqMsg && <Typography variant="caption" color="text.secondary" noWrap>{r.reqMsg}</Typography>}
                <Stack direction="row" spacing={0.75}>
                  <Button size="small" variant="contained" onClick={() => respondRequest(r.fromUserID, 1)}>接受</Button>
                  <Button size="small" color="inherit" onClick={() => respondRequest(r.fromUserID, 2)}>拒绝</Button>
                  <Button size="small" color="error" onClick={() => respondRequest(r.fromUserID, 3)}>屏蔽</Button>
                </Stack>
              </Stack>
            ))}
            {respondError && <Alert severity="error">{respondError}</Alert>}
          </Box>
        )}
        {conversations.isError && <Alert severity="error" sx={{ m: 1 }} action={<Button onClick={() => conversations.refetch()}>重试</Button>}>{conversations.error instanceof Error ? conversations.error.message : '会话加载失败'}</Alert>}
        {conversations.isLoading ? <Box sx={{ p: 3, textAlign: 'center' }}><CircularProgress size={26} /></Box> : (
          <List sx={{ overflowY: 'auto', flexGrow: 1, p: 0.75 }}>
            {list.map((c) => {
              const basePreview = conversationPreview(c.msgInfo?.contentType, c.msgInfo?.content, me.userID) || (c.msgInfo ? '[消息]' : '暂无消息');
              const rawPreview = c.msgInfo?.failed ? `[未送达] ${basePreview}` : basePreview;
              const inGroup = c.conversationID.startsWith('sg_');
              const preview = inGroup && c.msgInfo?.senderName && c.msgInfo?.sendID !== me.userID ? `${c.msgInfo.senderName}: ${rawPreview}` : rawPreview;
              const draft = getDraft(c.conversationID) || c.draftText || '';
              const muted = c.recvMsgOpt === 2;
              const isActive = activeID === c.conversationID;
              return (
                <ListItemButton key={c.conversationID} selected={isActive} data-conversation-id={c.conversationID} data-active={isActive ? 'true' : 'false'} onClick={() => open(c.conversationID)}
                  onContextMenu={(e) => { e.preventDefault(); setCtx({ x: e.clientX, y: e.clientY, conversation: c }); }}
                  onTouchStart={(e) => {
                    if (e.touches.length !== 1) return;
                    const touch = e.touches[0];
                    clearLongPress();
                    longPressRef.current = window.setTimeout(() => {
                      longPressRef.current = null;
                      longPressFiredRef.current = { x: touch.clientX, y: touch.clientY };
                    }, 520);
                  }}
                  onTouchMove={clearLongPress}
                  onTouchEnd={(e) => {
                    if (longPressFiredRef.current) {
                      e.preventDefault();
                      const pos = longPressFiredRef.current;
                      clearLongPress();
                      setCtx({ x: pos.x, y: pos.y, conversation: c });
                      return;
                    }
                    clearLongPress();
                  }}
                  onTouchCancel={clearLongPress}
                  sx={{
                    borderRadius: 2, mb: 0.5, py: 1, pr: 0.5,
                    ...(isActive ? {
                      bgcolor: 'primary.main',
                      color: 'primary.contrastText',
                      '&:hover': { bgcolor: 'primary.main' },
                      '&.Mui-selected': { bgcolor: 'primary.main', color: 'primary.contrastText' },
                      '&.Mui-selected:hover': { bgcolor: 'primary.main', color: 'primary.contrastText' },
                    } : {}),
                    '&:hover .conv-more': { opacity: 1 },
                  }}>
                  <ListItemAvatar>
                    <Badge badgeContent={c.unreadCount || 0} color={muted ? 'default' : 'error'} max={99}>
                      <Avatar src={c.faceURL} sx={{ width: 42, height: 42, ...(isActive ? { bgcolor: 'primary.contrastText', color: 'primary.main' } : {}) }}>{(c.displayName || '?').slice(0, 1)}</Avatar>
                    </Badge>
                  </ListItemAvatar>
                  <ListItemText
                    primary={
                      <Box sx={{ display: 'flex', gap: 0.75, alignItems: 'center' }}>
                        {c.isPinned && <PushPinOutlined sx={{ fontSize: 14, color: isActive ? 'inherit' : 'text.disabled', opacity: isActive ? 0.85 : 1, transform: 'rotate(35deg)' }} />}
                        <Typography variant="body2" style={{ fontWeight: 650 }} noWrap sx={{ flexGrow: 1, minWidth: 0 }}>{c.displayName || c.conversationID}</Typography>
                        <Typography variant="caption" color={isActive ? 'inherit' : 'text.secondary'} sx={{ flexShrink: 0, opacity: isActive ? 0.82 : 1 }}>{shortTime(c.msgInfo?.latestMsgRecvTime)}</Typography>
                      </Box>
                    }
                    slotProps={{ secondary: { component: 'div' } }}
                    secondary={
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, mt: 0.25 }}>
                        {muted && <NotificationsOffOutlined sx={{ fontSize: 14, color: isActive ? 'inherit' : 'text.disabled', opacity: isActive ? 0.82 : 1, flexShrink: 0 }} />}
                        <Typography variant="caption" color={isActive ? 'inherit' : c.msgInfo?.failed ? 'error' : draft ? 'primary' : 'text.secondary'} noWrap sx={{ flexGrow: 1, minWidth: 0, opacity: isActive ? 0.86 : 1 }}>
                          {draft ? `[草稿] ${draft}` : preview}
                        </Typography>
                        <IconButton className="conv-more" size="small" sx={{ p: 0.25, color: isActive ? 'inherit' : undefined, opacity: { xs: 1, md: 0 }, transition: 'opacity .15s' }}
                          onClick={(e) => { e.stopPropagation(); openCtx(e.currentTarget, c); }}><MoreVertOutlined fontSize="small" /></IconButton>
                      </Box>
                    }
                  />
                </ListItemButton>
              );
            })}
            {!conversations.isLoading && list.length === 0 && (
              <Box sx={{ py: 7, px: 2, textAlign: 'center', color: 'text.secondary' }}>
                {filter.trim() ? (
                  <>
                    <Typography variant="body2">没有找到与“{filter.trim()}”匹配的会话</Typography>
                    <Button size="small" sx={{ mt: 1 }} onClick={() => setFilter('')}>清空搜索</Button>
                  </>
                ) : conversations.isError ? (
                  <>
                    <Typography variant="body2">会话列表加载失败，请检查网络后重试</Typography>
                    <Button size="small" sx={{ mt: 1 }} variant="outlined" onClick={() => conversations.refetch()}>重新加载</Button>
                  </>
                ) : connection !== 'connected' ? (
                  <>
                    <Typography variant="body2">网络已断开，正在等待重新连接…</Typography>
                    <Typography variant="caption" sx={{ display: 'block', mt: 0.5 }}>恢复连接后会自动刷新会话</Typography>
                    <Button size="small" sx={{ mt: 1 }} variant="outlined" onClick={() => conversations.refetch()}>手动刷新</Button>
                  </>
                ) : (
                  <>
                    <Typography variant="body2">暂无会话</Typography>
                    <Typography variant="caption" sx={{ display: 'block', mt: 0.5 }}>点击右上角发起新会话，或到通讯录选择好友</Typography>
                  </>
                )}
              </Box>
            )}
          </List>
        )}
        {IS_DEV_TEST_ENV && (
          <>
            <Divider />
            <Typography variant="caption" color="text.secondary" sx={{ p: 1.5 }}>Gateway {aimClient.getConnectionState() === 'connected' ? '已连接' : '未连接'} · 会话事件实时同步（断线重连后自动校准）</Typography>
          </>
        )}
      </Box>
      {showChat ? (
        <Box sx={{ flex: '1 1 auto', minWidth: 0, display: 'flex', overflow: 'hidden', position: 'relative' }}>
          <ChatPanel key={`${activeID}-${chatRefreshKey}`} conversationID={activeID} peer={peer} conversation={active} focusMessageID={focusMessageID || undefined}
            initialUnread={initialUnread} openSearchOnMount={openSearchOnMount}
            onBack={() => setParams({})} onOpenDetails={() => setDetailsOpen(true)} />
          {detailsOpen && detailProps && (
            isMobile
              ? <Dialog open fullScreen onClose={() => setDetailsOpen(false)}><ConversationDetail {...detailProps} /></Dialog>
              : <Box sx={{ width: 320, flexShrink: 0, borderLeft: '1px solid', borderColor: 'divider', bgcolor: 'background.paper', overflowY: 'auto' }}><ConversationDetail {...detailProps} /></Box>
          )}
        </Box>
      ) : (
        <Box sx={{ flexGrow: 1, display: { xs: 'none', md: 'grid' }, placeItems: 'center', bgcolor: 'background.default' }}>
          <Box sx={{ textAlign: 'center' }}>
            <Typography variant="h5" style={{ fontWeight: 700 }}>选择会话开始聊天</Typography>
            <Typography color="text.secondary" sx={{ mt: 1 }}>支持单聊、群聊、图片、视频、文件与语音消息，桌面端支持右键会话菜单</Typography>
          </Box>
        </Box>
      )}
      <Menu anchorReference="anchorPosition" anchorPosition={ctx ? { left: ctx.x, top: ctx.y } : undefined} open={Boolean(ctx)} onClose={() => setCtx(null)}>
        {ctx && [
          <MenuItem key="detail" onClick={() => { const c = ctx.conversation; setCtx(null); openConversationDetail(c); }}><ListItemIcon><InfoOutlined fontSize="small" /></ListItemIcon><ListItemText>查看资料</ListItemText></MenuItem>,
          <MenuItem key="search" onClick={() => { const c = ctx.conversation; setCtx(null); open(c.conversationID, c.conversationID.startsWith('si_') ? conversationPeer(c.conversationID, me.userID) : '', undefined, true); }}><ListItemIcon><SearchOutlined fontSize="small" /></ListItemIcon><ListItemText>搜索聊天记录</ListItemText></MenuItem>,
          <Divider key="d0" />,
          <MenuItem key="pin" onClick={() => { void updateConversation(ctx.conversation, { isPinned: !ctx.conversation.isPinned }); setCtx(null); }}><ListItemIcon><PushPinOutlined fontSize="small" /></ListItemIcon><ListItemText>{ctx.conversation.isPinned ? '取消置顶' : '置顶会话'}</ListItemText></MenuItem>,
          <MenuItem key="read" onClick={() => { void markRead(ctx.conversation); setCtx(null); }}><ListItemIcon><DoneAllOutlined fontSize="small" /></ListItemIcon><ListItemText>标记已读</ListItemText></MenuItem>,
          <MenuItem key="mute" onClick={() => { void updateConversation(ctx.conversation, { recvMsgOpt: ctx.conversation.recvMsgOpt === 2 ? 0 : 2 }); setCtx(null); }}><ListItemIcon><NotificationsOffOutlined fontSize="small" /></ListItemIcon><ListItemText>{ctx.conversation.recvMsgOpt === 2 ? '取消免打扰' : '消息免打扰'}</ListItemText></MenuItem>,
          <Divider key="d1" />,
          <MenuItem key="clear" onClick={() => { setConfirmClear(ctx.conversation); setCtx(null); }}><ListItemIcon><DeleteSweepOutlined fontSize="small" /></ListItemIcon><ListItemText>清空本地聊天记录</ListItemText></MenuItem>,
          <MenuItem key="delete" sx={{ color: 'error.main' }} onClick={() => { setConfirmDelete(ctx.conversation); setCtx(null); }}><ListItemIcon><DeleteOutlined fontSize="small" color="error" /></ListItemIcon><ListItemText>删除会话</ListItemText></MenuItem>,
        ]}
      </Menu>
      <Dialog open={Boolean(confirmClear)} onClose={() => setConfirmClear(null)} maxWidth="xs" fullWidth>
        <DialogTitle>清空本地聊天记录？</DialogTitle>
        <DialogContent><Typography variant="body2">将清空与「{confirmClear?.displayName || confirmClear?.conversationID}」在本机的聊天记录，不会删除好友或群组关系，也不会撤回已发送消息。此操作不可恢复。</Typography></DialogContent>
        <DialogActions><Button onClick={() => setConfirmClear(null)}>取消</Button><Button color="error" variant="contained" onClick={() => confirmClear && void clearMessages(confirmClear)}>确认清空</Button></DialogActions>
      </Dialog>
      <Dialog open={Boolean(confirmDelete)} onClose={() => setConfirmDelete(null)} maxWidth="xs" fullWidth>
        <DialogTitle>删除会话？</DialogTitle>
        <DialogContent><Typography variant="body2">将把与「{confirmDelete?.displayName || confirmDelete?.conversationID}」的会话从列表隐藏，不会删除好友或群组关系；收到新消息后会话会重新出现。</Typography></DialogContent>
        <DialogActions><Button onClick={() => setConfirmDelete(null)}>取消</Button><Button color="error" variant="contained" onClick={() => confirmDelete && void deleteConversation(confirmDelete)}>确认删除</Button></DialogActions>
      </Dialog>
      <Dialog open={newOpen} onClose={() => setNewOpen(false)} fullWidth maxWidth="xs">
        <DialogTitle>发起新会话</DialogTitle>
        <DialogContent><TextField autoFocus fullWidth label="对方用户 ID" value={newPeer} onChange={(e) => setNewPeer(e.target.value)} sx={{ mt: 1 }} error={Boolean(newError)} helperText={newError || '输入已注册 AIM 用户 ID'} /></DialogContent>
        <DialogActions><Button onClick={() => setNewOpen(false)}>取消</Button><Button variant="contained" onClick={startChat}>开始聊天</Button></DialogActions>
      </Dialog>
    </Box>
  );
}

function ConversationDetail({ conversation, onPatch, onMarkRead, onClear, onDelete, onClose }: {
  conversation: Conversation;
  onPatch: (patch: { isPinned?: boolean; recvMsgOpt?: number }) => void;
  onMarkRead: () => void;
  onClear: () => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  const isGroup = conversation.conversationID.startsWith('sg_');
  const groupID = isGroup ? conversation.conversationID.slice(3) : '';
  const qc = useQueryClient();
  const me = useAuthStore((s) => s.user)!;
  const callApi = useCall();
  const otherID = isGroup ? '' : conversationPeer(conversation.conversationID, me.userID);
  const userQuery = useQuery({ queryKey: ['user-detail', otherID], queryFn: () => aimClient.getUsersInfo([otherID]), enabled: !isGroup && Boolean(otherID) });
  const groupQuery = useQuery({ queryKey: ['group-detail', groupID], queryFn: () => aimClient.getGroupsInfo([groupID]), enabled: isGroup });
  const membersQuery = useQuery({ queryKey: ['group-members', groupID], queryFn: () => aimClient.getGroupMembers(groupID), enabled: isGroup });
  useEffect(() => {
    const offFriend = aimClient.subscribeEvents('friend', (event) => {
      if (!isGroup && event.type === 'friendInfoChanged' && otherID) void qc.invalidateQueries({ queryKey: ['user-detail', otherID] });
    });
    const offGroup = aimClient.subscribeEvents('group', (event) => {
      if (!isGroup || !groupID) return;
      if (event.groupID && event.groupID !== groupID) return;
      void qc.invalidateQueries({ queryKey: ['group-detail', groupID] });
      void qc.invalidateQueries({ queryKey: ['group-members', groupID] });
    });
    return () => { offFriend(); offGroup(); };
  }, [groupID, isGroup, otherID, qc]);
  const user: AIMUser | undefined = userQuery.data?.[0];
  const group: GroupInfo | undefined = groupQuery.data?.[0];
  const members = membersQuery.data ?? [];
  const name = isGroup ? (group?.groupName || conversation.displayName || groupID) : (conversation.displayName || user?.nickname || otherID);
  const avatar = isGroup ? group?.faceURL : (user?.faceURL || conversation.faceURL);
  const callBusy = Boolean(callApi.call);

  return (
    <Box sx={{ p: 2, width: '100%' }}>
      <Stack direction="row" sx={{ alignItems: 'center',  mb: 2 }} >
        <Typography style={{ fontWeight: 700 }} sx={{ flexGrow: 1 }}>{isGroup ? '群聊信息' : '聊天详情'}</Typography>
        <IconButton size="small" onClick={onClose}><span aria-hidden style={{ fontSize: 18 }}>✕</span></IconButton>
      </Stack>
      <Stack spacing={1} sx={{ alignItems: 'center',  mb: 2 }} >
        <Avatar src={avatar} sx={{ width: 64, height: 64, fontSize: 24 }}>{name.slice(0, 1)}</Avatar>
        <Typography style={{ fontWeight: 650 }}>{name}</Typography>
        <Typography variant="caption" color="text.secondary">{isGroup ? `群号 ${groupID}` : `AIM ID ${otherID}`}</Typography>
        {!isGroup && user && <Typography variant="caption" color="text.secondary">昵称：{user.nickname || '(未设置)'}</Typography>}
        {isGroup && group && <Typography variant="caption" color="text.secondary">{group.memberCount || members.length} 名成员 · 群主 {group.ownerUserID}</Typography>}
      </Stack>
      {!isGroup && (
        <Stack direction="row" spacing={1} sx={{ mb: 2 }}>
          <Button fullWidth variant="outlined" startIcon={<ChatBubbleOutlined />} disabled={!otherID} onClick={() => { onClose(); }}>当前聊天</Button>
          <Button fullWidth variant="outlined" startIcon={<PhoneOutlined />} disabled={!otherID || callBusy} onClick={() => otherID && void callApi.startCall(otherID, CallType.Audio)}>语音</Button>
          <Button fullWidth variant="outlined" startIcon={<VideocamOutlined />} disabled={!otherID || callBusy} onClick={() => otherID && void callApi.startCall(otherID, CallType.Video)}>视频</Button>
        </Stack>
      )}
      {isGroup && (
        <Box sx={{ mb: 2 }}>
          <Typography variant="subtitle2" sx={{ mb: 0.5 }}>群公告</Typography>
          <Typography variant="body2" color={group?.notification ? 'text.primary' : 'text.secondary'} sx={{ whiteSpace: 'pre-wrap', p: 1.25, borderRadius: 1.5, bgcolor: 'action.hover', minHeight: 44 }}>{group?.notification || '暂无群公告'}</Typography>
          <Typography variant="subtitle2" sx={{ mt: 1.5, mb: 0.75 }}>群成员（{members.length}）</Typography>
          <Box sx={{ maxHeight: 220, overflowY: 'auto', border: '1px solid', borderColor: 'divider', borderRadius: 1.5 }}>
            {[...members].sort((a, b) => (b.roleLevel ?? 0) - (a.roleLevel ?? 0)).map((m) => (
              <Stack key={m.userID} direction="row" spacing={1} sx={{ alignItems: 'center',  px: 1, py: 0.75 }} >
                <Avatar sx={{ width: 28, height: 28, fontSize: 12 }}>{String(m.nickname || m.userID).slice(0, 1)}</Avatar>
                <Typography variant="body2" noWrap sx={{ flexGrow: 1 }}>{m.nickname || m.userID}{m.userID === me.userID ? '（我）' : ''}</Typography>
                {m.roleLevel === 100 && <Chip size="small" label="群主" color="primary" variant="outlined" />}
                {m.roleLevel === 60 && <Chip size="small" label="管理员" variant="outlined" />}
              </Stack>
            ))}
            {members.length === 0 && <Typography variant="caption" color="text.secondary" sx={{ display: 'block', p: 1.5 }}>{membersQuery.isLoading ? '加载中…' : '暂无成员信息'}</Typography>}
          </Box>
        </Box>
      )}
      <Stack spacing={0.5}>
        <Button color="inherit" startIcon={<PushPinOutlined />} onClick={() => onPatch({ isPinned: !conversation.isPinned })} sx={{ justifyContent: 'flex-start' }}>{conversation.isPinned ? '取消置顶' : '置顶会话'}</Button>
        <Button color="inherit" startIcon={<NotificationsOffOutlined />} onClick={() => onPatch({ recvMsgOpt: conversation.recvMsgOpt === 2 ? 0 : 2 })} sx={{ justifyContent: 'flex-start' }}>{conversation.recvMsgOpt === 2 ? '取消消息免打扰' : '消息免打扰'}</Button>
        <Button color="inherit" startIcon={<DoneAllOutlined />} onClick={onMarkRead} sx={{ justifyContent: 'flex-start' }}>标记已读</Button>
        <Button color="inherit" startIcon={<DeleteSweepOutlined />} onClick={onClear} sx={{ justifyContent: 'flex-start' }}>清空本地聊天记录</Button>
        <Button color="error" startIcon={<DeleteOutlined />} onClick={onDelete} sx={{ justifyContent: 'flex-start' }}>删除会话</Button>
      </Stack>
      <Typography variant="caption" color="text.disabled" sx={{ display: 'block', mt: 2 }}>删除会话仅从会话列表隐藏，不会删除好友或群组关系。</Typography>
    </Box>
  );
}

function sortConversations(list: Conversation[]): Conversation[] {
  return [...list].sort((a, b) => {
    if (Boolean(a.isPinned) !== Boolean(b.isPinned)) return a.isPinned ? -1 : 1;
    return (b.msgInfo?.latestMsgRecvTime ?? 0) - (a.msgInfo?.latestMsgRecvTime ?? 0);
  });
}

function pickMsgInfo(message: MessageData) {
  return {
    clientMsgID: message.clientMsgID, serverMsgID: message.serverMsgID, sessionType: message.sessionType,
    sendID: message.sendID, recvID: message.recvID, groupID: message.groupID, senderName: message.senderNickname,
    contentType: message.contentType, content: decodeMessageText(message.content), latestMsgRecvTime: message.sendTime,
  };
}







