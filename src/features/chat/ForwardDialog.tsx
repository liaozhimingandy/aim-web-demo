import { useEffect, useMemo, useState } from 'react';
import {
  Alert, Avatar, Box, Button, Checkbox, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle,
  FormControlLabel, InputAdornment, List, ListItemAvatar, ListItemButton, ListItemText, Stack, TextField, Typography,
} from '@mui/material';
import { Search } from '@mui/icons-material';
import { useQuery } from '@tanstack/react-query';
import { aimClient } from '../../services/aim/client';
import { useAuthStore } from '../../stores/auth';
import { conversationPeer } from '../../utils/conversation';
import type { MessageData } from '../../types/aim';

export interface ForwardTarget {
  conversationID: string;
  name: string;
  faceURL?: string;
  isGroup: boolean;
  recvID?: string;
  groupID?: string;
}

interface Props {
  open: boolean;
  messages: MessageData[];
  onClose: () => void;
  onDone: (target: ForwardTarget, count: number) => void;
}

export function ForwardDialog({ open, messages, onClose, onDone }: Props) {
  const me = useAuthStore((s) => s.user)!;
  const [keyword, setKeyword] = useState('');
  const [selectedID, setSelectedID] = useState('');
  const [merged, setMerged] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const conversations = useQuery({
    queryKey: ['conversations'],
    queryFn: () => aimClient.getConversations(),
    enabled: open,
  });

  useEffect(() => {
    if (!open) return;
    setKeyword(''); setSelectedID(''); setMerged(true); setError(''); setBusy(false);
  }, [open]);

  const targets = useMemo<ForwardTarget[]>(() => {
    const list = conversations.data ?? [];
    const seen = new Set<string>();
    const result: ForwardTarget[] = [];
    for (const c of list) {
      if (!c.conversationID || seen.has(c.conversationID)) continue;
      const isGroup = c.conversationID.startsWith('sg_');
      const groupID = isGroup ? c.conversationID.slice(3) : undefined;
      const recvID = isGroup ? undefined : (conversationPeer(c.conversationID, me.userID) || undefined);
      if (!isGroup && !recvID) continue;
      seen.add(c.conversationID);
      result.push({
        conversationID: c.conversationID,
        name: c.displayName || (isGroup ? groupID : recvID) || c.conversationID,
        faceURL: c.faceURL,
        isGroup,
        recvID,
        groupID,
      });
    }
    return result.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
  }, [conversations.data, me.userID]);

  const filtered = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    if (!q) return targets;
    return targets.filter((t) => `${t.name} ${t.conversationID}`.toLowerCase().includes(q));
  }, [targets, keyword]);

  const selected = targets.find((t) => t.conversationID === selectedID) ?? null;

  const submit = async () => {
    if (!selected || busy || messages.length === 0) return;
    setBusy(true); setError('');
    try {
      if (messages.length > 1) {
        await aimClient.forwardMessages(messages, { recvID: selected.recvID, groupID: selected.groupID }, merged);
      } else {
        await aimClient.forwardMessage(messages[0], { recvID: selected.recvID, groupID: selected.groupID });
      }
      onDone(selected, messages.length);
    } catch (e) {
      setError(e instanceof Error ? e.message : '转发失败');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onClose={() => { if (!busy) onClose(); }} fullWidth maxWidth="xs" data-testid="forward-dialog">
      <DialogTitle>转发消息</DialogTitle>
      <DialogContent dividers>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
          已选择 {messages.length} 条消息，选择要转发到的会话
        </Typography>
        {messages.length > 1 && (
          <FormControlLabel
            sx={{ mb: 0.5 }}
            control={<Checkbox size="small" checked={merged} onChange={(e) => setMerged(e.target.checked)} />}
            label={<Typography variant="body2">合并为一条聊天记录</Typography>}
          />
        )}
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1 }}>
          {messages.length > 1 && !merged ? '将按所选顺序逐条转发为独立消息。' : '转发后会以你的身份发送到目标会话。'}
        </Typography>
        <TextField
          size="small" fullWidth placeholder="搜索会话名称或 ID" value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
          slotProps={{ input: { startAdornment: <InputAdornment position="start"><Search fontSize="small" /></InputAdornment> } }}
        />
        {error && <Alert severity="error" sx={{ mt: 1.5 }}>{error}</Alert>}
        {conversations.isLoading && <Box sx={{ py: 4, textAlign: 'center' }}><CircularProgress size={22} /></Box>}
        {conversations.isError && <Alert severity="error" sx={{ mt: 1.5 }}>会话列表加载失败，请稍后重试</Alert>}
        {!conversations.isLoading && filtered.length === 0 && (
          <Typography variant="body2" color="text.secondary" align="center" sx={{ py: 4 }}>
            {keyword ? '没有匹配的会话' : '暂无可转发的会话'}
          </Typography>
        )}
        <List dense sx={{ maxHeight: 300, overflowY: 'auto', mt: 1, p: 0 }}>
          {filtered.map((target) => (
            <ListItemButton
              key={target.conversationID}
              data-testid={`forward-target-${target.conversationID}`}
              selected={selectedID === target.conversationID}
              onClick={() => setSelectedID(target.conversationID)}
              sx={{ borderRadius: 1.5 }}
            >
              <ListItemAvatar>
                <Avatar src={target.faceURL} sx={{ width: 34, height: 34, fontSize: 13 }}>{target.name.slice(0, 1)}</Avatar>
              </ListItemAvatar>
              <ListItemText
                primary={target.name}
                secondary={target.isGroup ? `群聊 · ${target.groupID}` : `单聊 · ${target.recvID}`}
                slotProps={{ primary: { noWrap: true }, secondary: { noWrap: true } }}
              />
              {target.isGroup ? <Typography variant="caption" color="text.secondary">群</Typography> : null}
            </ListItemButton>
          ))}
        </List>
      </DialogContent>
      <DialogActions>
        <Stack direction="row" spacing={1} sx={{ flexGrow: 1, alignItems: 'center' }}>
          <Button onClick={onClose} disabled={busy}>取消</Button>
          <Box sx={{ flexGrow: 1 }} />
          <Button
            variant="contained"
            disabled={!selected || busy || messages.length === 0}
            onClick={() => void submit()}
            startIcon={busy ? <CircularProgress size={14} color="inherit" /> : undefined}
          >
            {selected ? `转发给 ${selected.name}` : '选择目标会话'}
          </Button>
        </Stack>
      </DialogActions>
    </Dialog>
  );
}