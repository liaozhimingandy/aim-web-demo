import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Avatar, Badge, Box, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, Divider, IconButton,
  InputAdornment, List, ListItemAvatar, ListItemButton, ListItemText, Stack, TextField, Tooltip, Typography, Alert,
} from '@mui/material';
import { AddComment, Search, Refresh } from '@mui/icons-material';
import { useSearchParams } from 'react-router-dom';
import { aimClient } from '../../services/aim/client';
import { useAuthStore } from '../../stores/auth';
import { ChatPanel } from '../chat/ChatPanel';
import { directConversationID } from '../../utils/conversation';
import { ContentType, normalizeTextPayload, parseAtText } from '../../utils/messageContent';
import { shortTime } from '../../utils/format';

export function ConversationsPage() {
  const me = useAuthStore((s) => s.user)!;
  const [params, setParams] = useSearchParams();
  const activeID = params.get('c') || '';
  const peer = params.get('peer') || '';
  const [filter, setFilter] = useState('');
  const [newOpen, setNewOpen] = useState(false);
  const [newPeer, setNewPeer] = useState('');
  const [newError, setNewError] = useState('');
  const [respondError, setRespondError] = useState('');
  const qc = useQueryClient();
  const conversations = useQuery({ queryKey: ['conversations'], queryFn: () => aimClient.getConversations(), refetchInterval: 30000 });
  // 陌生人消息请求：只有“允许陌生人消息请求”策略下才会有，单独展示，避免和正常会话混淆
  const strangerRequests = useQuery({
    queryKey: ['stranger-requests'],
    queryFn: () => aimClient.getStrangerMsgRequests([1]),
    refetchInterval: 30000,
    retry: false,
  });
  const pendingRequests = strangerRequests.data ?? [];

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

  const list = useMemo(() => (conversations.data ?? []).filter((c) => !filter || (c.displayName || '').toLowerCase().includes(filter.toLowerCase())), [conversations.data, filter]);
  const active = list.find((c) => c.conversationID === activeID) || (activeID ? undefined : undefined);
  const showChat = Boolean(activeID);

  const open = (id: string, p?: string) => {
    const next = new URLSearchParams(); next.set('c', id); if (p) next.set('peer', p); setParams(next);
  };
  const startChat = () => {
    const id = newPeer.trim();
    if (!/^[a-zA-Z0-9_.-]{2,64}$/.test(id)) { setNewError('请输入合法用户 ID'); return; }
    if (id === me.userID) { setNewError('不能和自己聊天'); return; }
    const cid = directConversationID(me.userID, id);
    setNewOpen(false); setNewPeer(''); setNewError(''); open(cid, id);
  };

  return (
    <Box sx={{ height: '100vh', display: 'flex', minHeight: 0 }}>
      <Box sx={{ width: { xs: '100%', md: 320 }, flexShrink: 0, borderRight: '1px solid', borderColor: 'divider', display: showChat ? { xs: 'none', md: 'flex' } : 'flex', flexDirection: 'column', bgcolor: 'background.paper' }}>
        <Box sx={{ p: 1.5, borderBottom: '1px solid', borderColor: 'divider' }}>
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center', mb: 1.25 }}>
            <Typography variant="h6" style={{ fontWeight: 700 }} sx={{ flexGrow: 1 }}>消息</Typography>
            <Tooltip title="刷新会话"><IconButton size="small" onClick={() => conversations.refetch()}><Refresh fontSize="small" /></IconButton></Tooltip>
            <Tooltip title="发起新会话"><IconButton size="small" onClick={() => setNewOpen(true)}><AddComment fontSize="small" /></IconButton></Tooltip>
          </Stack>
          <TextField size="small" fullWidth placeholder="搜索会话" value={filter} onChange={(e) => setFilter(e.target.value)} slotProps={{ input: { startAdornment: <InputAdornment position="start"><Search fontSize="small" /></InputAdornment> } }} />
        </Box>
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
              const preview = previewOf(c.msgInfo?.contentType, c.msgInfo?.content) || (c.msgInfo ? '[消息]' : '暂无消息');
              return (
                <ListItemButton key={c.conversationID} selected={activeID === c.conversationID} onClick={() => open(c.conversationID)} sx={{ borderRadius: 2, mb: 0.5, py: 1 }}>
                  <ListItemAvatar><Badge badgeContent={c.unreadCount || 0} color="error" max={99}><Avatar src={c.faceURL} sx={{ width: 42, height: 42 }}>{(c.displayName || '?').slice(0, 1)}</Avatar></Badge></ListItemAvatar>
                  <ListItemText primary={<Box sx={{ display: 'flex', gap: 1 }}><Typography variant="body2" style={{ fontWeight: 650 }} noWrap sx={{ flexGrow: 1 }}>{c.displayName || c.conversationID}</Typography><Typography variant="caption" color="text.secondary">{shortTime(c.msgInfo?.latestMsgRecvTime)}</Typography></Box>} secondary={<Typography variant="caption" color="text.secondary" noWrap>{preview}</Typography>} />
                </ListItemButton>
              );
            })}
            {!conversations.isLoading && list.length === 0 && <Typography color="text.secondary" align="center" sx={{ py: 8 }}>暂无会话<br />点击右上角发起聊天</Typography>}
          </List>
        )}
        <Divider />
        <Typography variant="caption" color="text.secondary" sx={{ p: 1.5 }}>Gateway {aimClient.getConnectionState() === 'connected' ? '已连接' : '未连接'} · 会话每 30 秒自动刷新</Typography>
      </Box>
      {showChat ? <Box sx={{ flex: '1 1 auto', minWidth: 0, display: 'flex', overflow: 'hidden' }}><ChatPanel conversationID={activeID} peer={peer} conversation={active} onBack={() => setParams({})} /></Box>
        : <Box sx={{ flexGrow: 1, display: { xs: 'none', md: 'grid' }, placeItems: 'center', bgcolor: 'background.default' }}><Box sx={{ textAlign: 'center' }}><Typography variant="h5" style={{ fontWeight: 700 }}>选择会话开始聊天</Typography><Typography color="text.secondary" sx={{ mt: 1 }}>支持单聊、群聊、图片与文件消息</Typography></Box></Box>}
      <Dialog open={newOpen} onClose={() => setNewOpen(false)} fullWidth maxWidth="xs">
        <DialogTitle>发起新会话</DialogTitle>
        <DialogContent><TextField autoFocus fullWidth label="对方用户 ID" value={newPeer} onChange={(e) => setNewPeer(e.target.value)} sx={{ mt: 1 }} error={Boolean(newError)} helperText={newError || '输入已注册 AIM 用户 ID'} /></DialogContent>
        <DialogActions><Button onClick={() => setNewOpen(false)}>取消</Button><Button variant="contained" onClick={startChat}>开始聊天</Button></DialogActions>
      </Dialog>
    </Box>
  );
}

function previewOf(contentType?: number, content?: string): string {
  if (!contentType) return '';
  if (contentType === ContentType.TEXT) return normalizeTextPayload(content ?? '');
  if (contentType === ContentType.AT_TEXT) {
    // @ 消息的 content 是 JSON，列表里只显示正文。
    const at = parseAtText(content ?? '');
    return at ? `[有人@我] ${at.text}` : '[有人@我]';
  }
  switch (contentType) {
    case ContentType.PICTURE: return '[图片]';
    case ContentType.VOICE: return '[语音]';
    case ContentType.VIDEO: return '[视频]';
    case ContentType.FILE:
    case 150: return '[文件]';
    case ContentType.CARD: return '[名片]';
    case ContentType.LOCATION: return '[位置]';
    case ContentType.MERGER: return '[聊天记录]';
    case ContentType.CUSTOM: return '[自定义消息]';
    // 会话通知类（好友通过/被拒/申请、群创建、成员变更等）不是普通消息，给可读标签
    case 1201: return '[好友已通过]';
    case 1202: return '[好友申请被拒]';
    case 1203: return '[好友申请]';
    case 1501: return '[群聊已创建]';
    case 1502: return '[群成员退出]';
    case 1503: return '[群成员被移除]';
    case 1504: return '[群资料变更]';
    case 1505: return '[群成员已加入]';
    case 1507: return '[群已解散]';
    case 1509: return '[群成员变更]';
    case 1510: return '[群主变更]';
    default: {
      // 未知类型也可能带着正文（SDK 新加的通知/自定义类型），有正文就用正文
      const text = normalizeTextPayload(content ?? '');
      return text.trim() ? text : '[消息]';
    }
  }
}

