import { useEffect, useRef, useState } from 'react';
import {
  Alert, Avatar, Box, Button, CircularProgress, Divider, IconButton, LinearProgress, Paper, TextField, Tooltip, Typography,
} from '@mui/material';
import { AttachFile, ImageOutlined, Send, ArrowBack, PhoneOutlined, VideocamOutlined } from '@mui/icons-material';
import { useQueryClient } from '@tanstack/react-query';
import type { Conversation, MessageData, UploadResult } from '../../types/aim';
import { CallType } from '../../services/rtc/client';
import { useCall } from '../calls/CallProvider';
import { aimClient } from '../../services/aim/client';
import { useAuthStore } from '../../stores/auth';
import { MessageBubble } from '../../components/message/MessageBubble';
import { conversationPeer, directConversationID, groupConversationID } from '../../utils/conversation';
import { ContentType, buildPictureContent, buildFileContent } from '../../utils/messageContent';

interface Props { conversationID: string; peer?: string; conversation?: Conversation; groupName?: string; onBack?: () => void; }

export function ChatPanel({ conversationID, peer, conversation, groupName, onBack }: Props) {
  const me = useAuthStore((s) => s.user)!;
  const callApi = useCall();
  const queryClient = useQueryClient();
  const isGroup = conversationID.startsWith('sg_');
  const groupID = isGroup ? conversationID.slice(3) : '';
  const otherID = peer || conversationPeer(conversationID, me.userID);
  const [messages, setMessages] = useState<MessageData[]>([]);
  const [loading, setLoading] = useState(false);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(true);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [uploading, setUploading] = useState(0);
  const [error, setError] = useState('');
  const scrollRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const imageRef = useRef<HTMLInputElement>(null);

  const displayName = isGroup ? (groupName || conversation?.displayName || groupID) : (conversation?.displayName || otherID || '新会话');
  const faceURL = conversation?.faceURL;

  useEffect(() => {
    setMessages([]); setPage(1); setHasMore(true); setError('');
    if (!conversationID) return;
    setLoading(true);
    aimClient.getHistoryMessages(conversationID, 1, 30).then((list) => { setMessages(sortMessages(list)); setHasMore(list.length >= 30); })
      .catch((e) => setError(e instanceof Error ? e.message : '历史消息加载失败')).finally(() => setLoading(false));
    const off = aimClient.subscribeEvents('message', (message) => {
      const incomingConversation = message.groupID ? groupConversationID(message.groupID) : directConversationID(message.sendID, message.recvID || me.userID);
      if (incomingConversation !== conversationID) return;
      setMessages((prev) => mergeMessage(prev, { ...message, status: 'received' }));
      queryClient.invalidateQueries({ queryKey: ['conversations'] });
    });
    return off;
  }, [conversationID, me.userID, queryClient]);

  useEffect(() => { scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' }); }, [messages.length]);

  const loadMore = async () => {
    setLoading(true);
    try {
      const next = page + 1;
      const list = await aimClient.getHistoryMessages(conversationID, next, 30);
      setMessages((prev) => sortMessages([...prev, ...list]));
      setPage(next); setHasMore(list.length >= 30);
    } catch (e) { setError(e instanceof Error ? e.message : '加载更多失败'); } finally { setLoading(false); }
  };

  const send = async (contentType = 101, content?: string) => {
    if (!isGroup && !otherID) {
      setError(`无法从会话 ID ${conversationID} 解析出对端用户：当前登录账号（${me.userID}）不是该会话的一方，或链接里的会话 ID 不正确。请从会话列表打开，或带上 peer 参数。`);
      return;
    }
    const payloadText = content ?? text;
    if (contentType === 101 && !payloadText.trim()) return;
    setSending(true); setError('');
    const clientMsgID = `c${Date.now()}${Math.random().toString(36).slice(2, 6)}`;
    const temp: MessageData = {
      clientMsgID, sendID: me.userID, recvID: isGroup ? undefined : otherID, groupID: isGroup ? groupID : undefined,
      senderNickname: me.nickname, senderFaceURL: me.faceURL, sessionType: isGroup ? 3 : 1, contentType,
      content: btoa(unescape(encodeURIComponent(payloadText))), sendTime: Date.now(), status: 'sending',
    };
    setMessages((prev) => mergeMessage(prev, temp));
    if (contentType === 101) setText('');
    try {
      const sent = await aimClient.sendMessage({ recvID: isGroup ? undefined : otherID, groupID: isGroup ? groupID : undefined, contentType, content: payloadText, clientMsgID });
      setMessages((prev) => prev.map((m) => m.clientMsgID === clientMsgID ? { ...sent, status: 'sent' } : m));
      queryClient.invalidateQueries({ queryKey: ['conversations'] });
    } catch (e) {
      const msg = e instanceof Error ? e.message : '发送失败';
      setMessages((prev) => prev.map((m) => m.clientMsgID === clientMsgID ? { ...m, status: 'failed', error: msg } : m));
      setError(msg);
    } finally { setSending(false); }
  };

  const retry = (m: MessageData) => {
    setMessages((prev) => prev.filter((x) => x.clientMsgID !== m.clientMsgID));
    send(m.contentType, decodeBase64Text(m.content));
  };

  const upload = async (file: File) => {
    setError(''); setUploading(1);
    try {
      const result: UploadResult = await aimClient.uploadFile(file, setUploading);
      const isImage = file.type.startsWith('image/');
      const contentType = isImage ? ContentType.PICTURE : ContentType.FILE;
      const payload = isImage ? await buildPictureContent(file, result) : buildFileContent(result);
      await send(contentType, payload);
    } catch (e) { setError(e instanceof Error ? e.message : '文件上传失败'); }
    finally { setUploading(0); if (fileRef.current) fileRef.current.value = ''; if (imageRef.current) imageRef.current.value = ''; }
  };

  return (
    // flex:1 + width:100% 让聊天区吃掉会话列表右侧的剩余宽度；
    // 只写 height:100% 时，flex 子项的宽度由内容决定，宽屏下右侧会留白。
    <Box sx={{ flex: 1, width: '100%', height: '100%', display: 'flex', flexDirection: 'column', minWidth: 0 }}>
      <Box sx={{ px: 2, py: 1.25, display: 'flex', alignItems: 'center', gap: 1.25, borderBottom: '1px solid', borderColor: 'divider', minHeight: 60 }}>
        {onBack && <IconButton onClick={onBack} sx={{ display: { md: 'none' } }}><ArrowBack /></IconButton>}
        <Avatar src={faceURL} sx={{ width: 36, height: 36 }}>{displayName.slice(0, 1)}</Avatar>
        <Box sx={{ minWidth: 0, flexGrow: 1 }}><Typography style={{ fontWeight: 650 }} noWrap>{displayName}</Typography><Typography variant="caption" color="text.secondary">{isGroup ? `群会话 · ${groupID}` : `用户 · ${otherID}`}</Typography></Box>
        {!isGroup && otherID && (
          <>
            <Tooltip title="语音通话"><IconButton size="small" onClick={() => void callApi.startCall(otherID, CallType.Audio)}><PhoneOutlined fontSize="small" /></IconButton></Tooltip>
            <Tooltip title="视频通话"><IconButton size="small" onClick={() => void callApi.startCall(otherID, CallType.Video)}><VideocamOutlined fontSize="small" /></IconButton></Tooltip>
          </>
        )}
      </Box>
      <Box ref={scrollRef} sx={{ flexGrow: 1, overflowY: 'auto', py: 2, bgcolor: 'background.default' }}>
        {loading && <LinearProgress />}
        {hasMore && messages.length > 0 && <Box sx={{ textAlign: 'center', mb: 1 }}><Button size="small" onClick={loadMore} disabled={loading}>加载更早消息</Button></Box>}
        {error && <Alert severity="error" sx={{ mx: 2, mb: 1 }} onClose={() => setError('')}>{error}</Alert>}
        {!loading && messages.length === 0 && <Typography color="text.secondary" align="center" sx={{ mt: 8 }}>还没有消息，发送第一条开始聊天</Typography>}
        {messages.map((m) => <MessageBubble key={m.clientMsgID || `${m.seq}-${m.sendTime}`} message={m} mine={m.sendID === me.userID} onRetry={retry} />)}
      </Box>
      {uploading > 0 && <Box sx={{ px: 2, py: 0.75 }}><LinearProgress variant="determinate" value={uploading} /><Typography variant="caption" color="text.secondary">上传中 {uploading}%</Typography></Box>}
      <Divider />
      <Box sx={{ p: 1.25, pb: 1.5 }}>
        <Paper elevation={0} sx={{ border: '1px solid', borderColor: 'divider', borderRadius: 2.5, p: 1 }}>
          <TextField multiline fullWidth maxRows={5} placeholder={`发送消息给 ${displayName}`} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send(); } }} variant="standard" slotProps={{ input: { disableUnderline: true } }} sx={{ px: 1 }} />
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.25, mt: 0.5 }}>
            <input ref={fileRef} type="hidden" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
            <input ref={imageRef} type="hidden" accept="image/*" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
            <Tooltip title="发送图片"><IconButton size="small" onClick={() => imageRef.current?.click()} disabled={uploading > 0}><ImageOutlined /></IconButton></Tooltip>
            <Tooltip title="发送文件"><IconButton size="small" onClick={() => fileRef.current?.click()} disabled={uploading > 0}><AttachFile /></IconButton></Tooltip>
            <Box sx={{ flexGrow: 1 }} />
            <Typography variant="caption" color="text.secondary" sx={{ mr: 1 }}>Enter 发送 · Shift+Enter 换行</Typography>
            <Button variant="contained" endIcon={sending ? <CircularProgress size={16} color="inherit" /> : <Send />} disabled={sending || !text.trim()} onClick={() => send()}>发送</Button>
          </Box>
        </Paper>
      </Box>
    </Box>
  );
}

function sortMessages(list: MessageData[]): MessageData[] {
  return [...list].sort((a, b) => (a.seq ?? a.sendTime) - (b.seq ?? b.sendTime));
}
function mergeMessage(list: MessageData[], incoming: MessageData): MessageData[] {
  const idx = list.findIndex((m) => m.clientMsgID === incoming.clientMsgID);
  if (idx >= 0) { const next = [...list]; next[idx] = { ...next[idx], ...incoming }; return next; }
  return [...list, incoming];
}
function decodeBase64Text(content: string): string {
  try { return decodeURIComponent(escape(atob(content))); } catch { return content; }
}
