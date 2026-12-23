import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Avatar, Box, Chip, CircularProgress, Dialog, DialogContent, DialogTitle, IconButton, List, ListItemButton, ListItemAvatar, ListItemText, TextField, Typography, InputAdornment } from '@mui/material';
import { Search, Close } from '@mui/icons-material';
import { useNavigate } from 'react-router-dom';
import { aimClient } from '../../services/aim/client';
import { useAuthStore } from '../../stores/auth';
import { conversationPreview } from '../../utils/messagePreview';
import { ContentType, decodeTextContent } from '../../utils/messageContent';
import { directConversationID, groupConversationID } from '../../utils/conversation';
import type { Conversation, Friend, GroupInfo, SearchMessageHit } from '../../types/aim';

/** 搜索结果来自 SDK 本地库，文本类内容的 content 是 base64，需要先解码再展示 */
function hitMessagePreview(message: SearchMessageHit['message']): string {
  if (message.contentType === ContentType.TEXT || message.contentType === ContentType.ADVANCED_TEXT
    || message.contentType === ContentType.MARKDOWN_TEXT || message.contentType === ContentType.COMMON) {
    const text = decodeTextContent(message.content).trim();
    return text || '[消息]';
  }
  return conversationPreview(message.contentType, message.content);
}

export function GlobalSearchDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const me = useAuthStore((s) => s.user)!;
  const navigate = useNavigate();
  const [keyword, setKeyword] = useState('');
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [friends, setFriends] = useState<Friend[]>([]);
  const [groups, setGroups] = useState<GroupInfo[]>([]);
  const [hits, setHits] = useState<SearchMessageHit[]>([]);
  const [loading, setLoading] = useState(false);
  const [msgLoading, setMsgLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setKeyword(''); setHits([]); setError('');
    setLoading(true);
    Promise.all([
      aimClient.getConversations().catch(() => [] as Conversation[]),
      aimClient.getFriends().catch(() => [] as Friend[]),
      aimClient.getJoinedGroups().catch(() => [] as GroupInfo[]),
    ]).then(([c, f, g]) => { setConversations(c); setFriends(f); setGroups(g); })
      .catch((e) => setError(e instanceof Error ? e.message : '加载失败'))
      .finally(() => setLoading(false));
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const q = keyword.trim();
    if (!q) { setHits([]); setMsgLoading(false); return undefined; }
    let cancelled = false;
    setMsgLoading(true); setError('');
    const timer = window.setTimeout(async () => {
      try {
        const result = await aimClient.searchMessages({ keywordList: [q], count: 20 });
        // 防止旧请求晚于新请求返回，覆盖最新搜索结果
        if (!cancelled) setHits(result);
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : '消息搜索失败');
      } finally { if (!cancelled) setMsgLoading(false); }
    }, 320);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [keyword, open]);

  const q = keyword.trim().toLowerCase();
  const matchedConversations = useMemo(() => conversations.filter((c) => !q || (c.displayName || c.conversationID).toLowerCase().includes(q)), [conversations, q]);
  const matchedFriends = useMemo(() => friends.filter((f) => !q || `${f.remark || ''} ${f.friendNickname || ''} ${f.friendUserID}`.toLowerCase().includes(q)), [friends, q]);
  const matchedGroups = useMemo(() => groups.filter((g) => !q || `${g.groupName || ''} ${g.groupID}`.toLowerCase().includes(q)), [groups, q]);

  const goMessage = (hit: SearchMessageHit) => {
    const m = hit.message;
    let cid = hit.conversationID;
    let peer = '';
    if (m.groupID) { cid = cid || groupConversationID(m.groupID); }
    else {
      const other = m.sendID === me.userID ? (m.recvID || '') : m.sendID;
      peer = other;
      cid = cid || directConversationID(me.userID, other);
    }
    onClose();
    navigate(`/app/conversations?c=${encodeURIComponent(cid)}${peer ? `&peer=${encodeURIComponent(peer)}` : ''}&m=${encodeURIComponent(m.clientMsgID)}`);
  };

  const goConversation = (c: Conversation) => {
    onClose();
    navigate(`/app/conversations?c=${encodeURIComponent(c.conversationID)}${c.conversationID.startsWith('si_') ? `&peer=${encodeURIComponent((c.msgInfo?.sendID === me.userID ? c.msgInfo?.recvID : c.msgInfo?.sendID) || '')}` : ''}`);
  };

  const totalMatches = matchedConversations.length + matchedFriends.length + matchedGroups.length;
  const noResult = !loading && Boolean(q) && totalMatches === 0 && !msgLoading && hits.length === 0;

  const renderList = (title: string, children: ReactNode, count: number) => count > 0 && (
    <Box sx={{ mb: 2 }}>
      <Typography variant="overline" color="text.secondary" sx={{ px: 1 }}>{title}（{count}）</Typography>
      {children}
    </Box>
  );

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm" slotProps={{ paper: { sx: { borderRadius: 3, maxHeight: '78vh' } } }}>
      <DialogTitle sx={{ pb: 1, display: 'flex', alignItems: 'center', gap: 1 }}>
        <TextField autoFocus fullWidth size="small" placeholder="全局搜索：好友 / 群组 / 会话 / 消息内容（Ctrl/Cmd + K）" value={keyword} onChange={(e) => setKeyword(e.target.value)}
          slotProps={{ input: {
            startAdornment: <InputAdornment position="start"><Search fontSize="small" /></InputAdornment>,
            endAdornment: keyword ? <InputAdornment position="end"><IconButton size="small" aria-label="清空搜索" onClick={() => setKeyword('')}><Close sx={{ fontSize: 16 }} /></IconButton></InputAdornment> : undefined,
          } }} />
        <IconButton size="small" aria-label="关闭全局搜索" onClick={onClose}><Close fontSize="small" /></IconButton>
      </DialogTitle>
      <DialogContent dividers>
        {error && <Typography color="error" variant="body2" sx={{ mb: 1 }}>{error}</Typography>}
        {loading && <Box sx={{ py: 4, textAlign: 'center' }}><CircularProgress size={24} /></Box>}
        {!loading && renderList('会话', (
          <List dense disablePadding>
            {matchedConversations.slice(0, 8).map((c) => (
              <ListItemButton key={c.conversationID} onClick={() => goConversation(c)} sx={{ borderRadius: 2 }}>
                <ListItemAvatar><Avatar src={c.faceURL} sx={{ width: 34, height: 34 }}>{(c.displayName || '?').slice(0, 1)}</Avatar></ListItemAvatar>
                <ListItemText
                  primary={<HighlightText text={c.displayName || c.conversationID} keyword={keyword} />}
                  secondary={<HighlightText text={conversationPreview(c.msgInfo?.contentType, c.msgInfo?.content, me.userID) || '暂无消息'} keyword={keyword} />} />
              </ListItemButton>
            ))}
          </List>
        ), matchedConversations.length)}
        {!loading && renderList('好友', (
          <List dense disablePadding>
            {matchedFriends.slice(0, 8).map((f) => (
              <ListItemButton key={f.friendUserID} onClick={() => { onClose(); navigate(`/app/contacts?friend=${encodeURIComponent(f.friendUserID)}`); }} sx={{ borderRadius: 2 }}>
                <ListItemAvatar><Avatar src={f.friendFaceURL} sx={{ width: 34, height: 34 }}>{(f.remark || f.friendNickname || f.friendUserID).slice(0, 1)}</Avatar></ListItemAvatar>
                <ListItemText primary={<HighlightText text={f.remark || f.friendNickname || f.friendUserID} keyword={keyword} />} secondary={f.friendUserID} />
              </ListItemButton>
            ))}
          </List>
        ), matchedFriends.length)}
        {!loading && renderList('群组', (
          <List dense disablePadding>
            {matchedGroups.slice(0, 8).map((g) => (
              <ListItemButton key={g.groupID} onClick={() => { onClose(); navigate(`/app/conversations?c=${encodeURIComponent(groupConversationID(g.groupID))}`); }} sx={{ borderRadius: 2 }}>
                <ListItemAvatar><Avatar src={g.faceURL} sx={{ width: 34, height: 34 }}>{(g.groupName || '?').slice(0, 1)}</Avatar></ListItemAvatar>
                <ListItemText primary={<HighlightText text={g.groupName || g.groupID} keyword={keyword} />} secondary={`${g.groupID} · ${g.memberCount || 0} 人`} />
              </ListItemButton>
            ))}
          </List>
        ), matchedGroups.length)}
        <Box>
          <Typography variant="overline" color="text.secondary" sx={{ px: 1 }}>消息内容{msgLoading ? '（搜索中…）' : hits.length ? `（${hits.length}）` : ''}</Typography>
          {!q && <Typography variant="body2" color="text.secondary" sx={{ px: 1, py: 1 }}>输入关键词搜索本地消息内容</Typography>}
          <List dense disablePadding>
            {hits.slice(0, 20).map((hit) => (
              <ListItemButton key={`${hit.conversationID}-${hit.message.clientMsgID}`} onClick={() => goMessage(hit)} sx={{ borderRadius: 2 }}>
                <ListItemAvatar><Avatar sx={{ width: 34, height: 34, fontSize: 13 }}>{(hit.message.senderNickname || hit.message.sendID || '?').slice(0, 1)}</Avatar></ListItemAvatar>
                <ListItemText primary={<HighlightText text={hitMessagePreview(hit.message) || '[消息]'} keyword={keyword} />} secondary={`${hit.message.senderNickname || hit.message.sendID} · ${new Date(hit.message.sendTime).toLocaleString()}`} />
                <Chip size="small" label={hit.message.groupID ? '群聊' : '单聊'} variant="outlined" />
              </ListItemButton>
            ))}
          </List>
          {q && !msgLoading && hits.length === 0 && <Typography variant="body2" color="text.secondary" sx={{ px: 1, py: 1 }}>没有匹配的本地消息</Typography>}
          {noResult && <Typography variant="body2" color="text.secondary" sx={{ px: 1, py: 2, textAlign: 'center' }}>没有找到与“{keyword.trim()}”相关的会话、好友、群组或消息</Typography>}
        </Box>
      </DialogContent>
    </Dialog>
  );
}

function HighlightText({ text, keyword }: { text: string; keyword: string }) {
  const q = keyword.trim();
  if (!q) return <>{text}</>;
  const idx = text.toLowerCase().indexOf(q.toLowerCase());
  if (idx < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, idx)}
      <Box component="mark" sx={{ bgcolor: 'rgba(255,193,7,.38)', color: 'inherit', px: 0.1, borderRadius: 0.5 }}>{text.slice(idx, idx + q.length)}</Box>
      {text.slice(idx + q.length)}
    </>
  );
}



