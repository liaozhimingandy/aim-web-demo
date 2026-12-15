import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert, Avatar, Box, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, Divider, List, ListItem,
  ListItemAvatar, ListItemButton, ListItemText, Stack, TextField, Typography,
} from '@mui/material';
import { GroupAdd, Logout } from '@mui/icons-material';
import { useNavigate } from 'react-router-dom';
import { aimClient } from '../../services/aim-client/AIMClient';
import { groupConversationID } from '../../utils/conversation';
import type { GroupInfo } from '../../types/aim';

export function GroupsPage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({ name: '', members: '' });
  const [detail, setDetail] = useState<GroupInfo | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const groups = useQuery({ queryKey: ['groups'], queryFn: () => aimClient.getJoinedGroups() });
  const members = useQuery({ queryKey: ['group-members', detail?.groupID], queryFn: () => detail ? aimClient.getGroupMembers(detail.groupID) : Promise.resolve([]), enabled: Boolean(detail?.groupID) });

  const create = async () => {
    if (!form.name.trim()) return; setBusy(true); setError('');
    try {
      const ids = form.members.split(/[，,\s]+/).map((s) => s.trim()).filter(Boolean);
      const group = await aimClient.createGroup(form.name.trim(), ids);
      setCreateOpen(false); setForm({ name: '', members: '' }); qc.invalidateQueries({ queryKey: ['groups'] });
      if (group.groupID) openChat(group.groupID);
    } catch (e) { setError(e instanceof Error ? e.message : '创建群组失败'); } finally { setBusy(false); }
  };
  const openChat = (groupID: string) => navigate(`/app/conversations?c=${groupConversationID(groupID)}`);
  const quit = async () => { if (!detail) return; setBusy(true); try { await aimClient.quitGroup(detail.groupID); setDetail(null); qc.invalidateQueries({ queryKey: ['groups'] }); } catch (e) { setError(e instanceof Error ? e.message : '退出失败'); } finally { setBusy(false); } };

  return (
    <Box sx={{ minHeight: '100vh' }}>
      <Box sx={{ p: 2, borderBottom: '1px solid', borderColor: 'divider', display: 'flex', alignItems: 'center', gap: 1 }}>
        <Typography variant="h6" style={{ fontWeight: 700 }} sx={{ flexGrow: 1 }}>群组</Typography>
        <Button variant="contained" startIcon={<GroupAdd />} onClick={() => setCreateOpen(true)}>创建群组</Button>
      </Box>
      {groups.isError && <Alert severity="error" sx={{ m: 2 }}>{groups.error instanceof Error ? groups.error.message : '群组加载失败'}</Alert>}
      <Box sx={{ maxWidth: 820, mx: 'auto', p: 2 }}>
        {groups.isLoading ? <Box sx={{ textAlign: 'center', py: 6 }}><CircularProgress /></Box> : (
          <List>
            {(groups.data ?? []).map((g) => (
              // 按钮不能嵌在 ListItemButton 里（<button> 内嵌 <button> 点击会被拦截），拆成并列结构
              <ListItem key={g.groupID} disablePadding sx={{ borderRadius: 2, mb: 0.5, border: '1px solid', borderColor: 'divider', pr: 1 }}>
                <ListItemButton onClick={() => setDetail(g)} sx={{ borderRadius: 2 }}>
                  <ListItemAvatar><Avatar src={g.faceURL}>{g.groupName?.slice(0, 1) || 'G'}</Avatar></ListItemAvatar>
                  <ListItemText primary={g.groupName || g.groupID} secondary={`${g.groupID} · ${g.memberCount || 0} 位成员`} />
                </ListItemButton>
                <Button size="small" onClick={() => openChat(g.groupID)}>进入群聊</Button>
              </ListItem>
            ))}
            {!groups.isLoading && (groups.data ?? []).length === 0 && <Typography color="text.secondary" align="center" sx={{ py: 10 }}>还没有群组，点击右上角创建</Typography>}
          </List>
        )}
      </Box>
      <Dialog open={createOpen} onClose={() => setCreateOpen(false)} fullWidth maxWidth="sm">
        <DialogTitle>创建群组</DialogTitle>
        <DialogContent><Stack spacing={2} sx={{ mt: 1 }}><TextField label="群名称" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required /><TextField label="邀请成员 ID" value={form.members} onChange={(e) => setForm({ ...form, members: e.target.value })} helperText="多个用户 ID 用逗号或空格分隔，可留空" /></Stack>{error && <Alert severity="error" sx={{ mt: 2 }}>{error}</Alert>}</DialogContent>
        <DialogActions><Button onClick={() => setCreateOpen(false)}>取消</Button><Button variant="contained" disabled={busy || !form.name.trim()} onClick={create}>创建</Button></DialogActions>
      </Dialog>
      <Dialog open={Boolean(detail)} onClose={() => setDetail(null)} fullWidth maxWidth="sm">
        <DialogTitle>群组详情</DialogTitle>
        <DialogContent>
          {detail && <Stack spacing={1.5}>
            <Stack direction="row" spacing={2} sx={{ alignItems: 'center' }}><Avatar src={detail.faceURL} sx={{ width: 56, height: 56 }}>{detail.groupName?.slice(0, 1)}</Avatar><Box><Typography variant="h6">{detail.groupName}</Typography><Typography variant="caption" color="text.secondary">{detail.groupID} · 群主 {detail.ownerUserID}</Typography></Box></Stack>
            <Divider />
            <Typography style={{ fontWeight: 600 }}>群成员 {members.data?.length ?? detail.memberCount}</Typography>
            {(members.data ?? []).map((m) => <Stack key={m.userID} direction="row" spacing={1.5} sx={{ alignItems: 'center' }}><Avatar src={m.faceURL} sx={{ width: 30, height: 30 }}>{m.nickname?.slice(0, 1)}</Avatar><Typography variant="body2" sx={{ flexGrow: 1 }}>{m.nickname || m.userID}</Typography><Typography variant="caption" color="text.secondary">{m.roleLevel === 100 ? '群主' : m.roleLevel === 60 ? '管理员' : '成员'}</Typography></Stack>)}
            {error && <Alert severity="error">{error}</Alert>}
          </Stack>}
        </DialogContent>
        <DialogActions><Button color="error" startIcon={<Logout />} onClick={quit} disabled={busy}>退出群组</Button><Button onClick={() => setDetail(null)}>关闭</Button><Button variant="contained" onClick={() => detail && openChat(detail.groupID)}>进入群聊</Button></DialogActions>
      </Dialog>
    </Box>
  );
}
