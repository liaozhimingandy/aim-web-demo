import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert, Avatar, Box, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, List, ListItem,
  ListItemAvatar, ListItemButton, ListItemText, Stack, Tab, Tabs, TextField, Typography,
} from '@mui/material';
import { PersonAdd, Search, ChatBubbleOutlined, Check, Close } from '@mui/icons-material';
import { useNavigate } from 'react-router-dom';
import { aimClient } from '../../services/aim/client';
import { useAuthStore } from '../../stores/auth';
import { directConversationID } from '../../utils/conversation';
import type { AIMUser } from '../../types/aim';

export function ContactsPage() {
  const me = useAuthStore((s) => s.user)!;
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [tab, setTab] = useState(0);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchID, setSearchID] = useState('');
  const [searchResult, setSearchResult] = useState<AIMUser | null>(null);
  const [searchError, setSearchError] = useState('');
  const [busy, setBusy] = useState(false);
  const friends = useQuery({ queryKey: ['friends'], queryFn: () => aimClient.getFriends() });
  const requests = useQuery({ queryKey: ['friend-requests'], queryFn: () => aimClient.getFriendRequests() });
  // 服务端会把已处理的申请一起返回，这里只保留待处理的，避免“角标有 1 条但列表里没有按钮”
  const pendingRequests = (requests.data ?? []).filter((r) => (r.handleResult ?? 0) === 0);

  const doSearch = async () => {
    setBusy(true); setSearchError(''); setSearchResult(null);
    try { const users = await aimClient.getUsersInfo([searchID.trim()]); if (users[0]) setSearchResult(users[0]); else setSearchError('未找到该用户'); }
    catch (e) { setSearchError(e instanceof Error ? e.message : '查询失败'); } finally { setBusy(false); }
  };
  const add = async () => {
    if (!searchResult) return; setBusy(true);
    try { await aimClient.addFriend(searchResult.userID); qc.invalidateQueries({ queryKey: ['friend-requests'] }); setSearchOpen(false); setSearchResult(null); setSearchID(''); }
    catch (e) { setSearchError(e instanceof Error ? e.message : '好友申请失败'); } finally { setBusy(false); }
  };
  const respond = async (fromUserID: string, accept: boolean) => {
    await aimClient.acceptFriendRequest(fromUserID, accept ? 1 : -1); qc.invalidateQueries({ queryKey: ['friend-requests'] }); qc.invalidateQueries({ queryKey: ['friends'] });
  };
  const startChat = (id: string) => navigate(`/app/conversations?c=${directConversationID(me.userID, id)}&peer=${id}`);

  return (
    <Box sx={{ height: '100vh', display: 'flex', flexDirection: 'column' }}>
      <Box sx={{ p: 2, borderBottom: '1px solid', borderColor: 'divider', display: 'flex', alignItems: 'center', gap: 1 }}>
        <Typography variant="h6" style={{ fontWeight: 700 }} sx={{ flexGrow: 1 }}>好友与通讯录</Typography>
        <Button variant="contained" startIcon={<PersonAdd />} onClick={() => setSearchOpen(true)}>添加好友</Button>
      </Box>
      <Tabs value={tab} onChange={(_, v) => setTab(v)} sx={{ px: 2, borderBottom: '1px solid', borderColor: 'divider' }}>
        <Tab label={`好友 ${friends.data?.length ?? 0}`} /><Tab label={`好友申请 ${pendingRequests.length}`} />
      </Tabs>
      {friends.isError && <Alert severity="error" sx={{ m: 2 }}>{friends.error instanceof Error ? friends.error.message : '好友加载失败'}</Alert>}
      <Box sx={{ flexGrow: 1, overflowY: 'auto' }}>
        {tab === 0 && (friends.isLoading ? <Box sx={{ p: 4, textAlign: 'center' }}><CircularProgress /></Box> : (
          <List sx={{ maxWidth: 760, mx: 'auto', p: 1 }}>
            {(friends.data ?? []).map((f) => (
              <ListItemButton key={f.friendUserID} sx={{ borderRadius: 2, mb: 0.5 }} onClick={() => startChat(f.friendUserID)}>
                <ListItemAvatar><Avatar src={f.friendFaceURL}>{f.friendNickname?.slice(0, 1)}</Avatar></ListItemAvatar>
                <ListItemText primary={f.remark || f.friendNickname || f.friendUserID} secondary={f.friendUserID} />
                <ChatBubbleOutlined fontSize="small" color="action" />
              </ListItemButton>
            ))}
            {!friends.isLoading && (friends.data ?? []).length === 0 && <Typography color="text.secondary" align="center" sx={{ py: 10 }}>还没有好友，点击右上角添加</Typography>}
          </List>
        ))}
        {tab === 1 && (requests.isLoading ? <Box sx={{ p: 4, textAlign: 'center' }}><CircularProgress /></Box> : (
          <List sx={{ maxWidth: 760, mx: 'auto', p: 1 }}>
            {(requests.data ?? []).filter((r) => (r.handleResult ?? 1) === 0).map((r, idx) => (
              // 申请条目本身不需要点击，按钮不能嵌在 ListItemButton 里（会点击无效）
              <ListItem key={`${r.fromUserID}-${idx}`} sx={{ borderRadius: 2, gap: 1, border: '1px solid', borderColor: 'divider', mb: 0.5 }}>
                <ListItemAvatar><Avatar>{r.fromUserID.slice(0, 1)}</Avatar></ListItemAvatar>
                <ListItemText primary={`${r.fromUserID} 请求添加好友`} secondary={r.reqMsg || '无附言'} />
                {/* 服务端未处理时不返回 handleResult 字段，缺省即待处理 */}
                {(r.handleResult ?? 0) === 0 && (
                  <Stack direction="row" spacing={1}>
                    <Button size="small" variant="contained" startIcon={<Check />} onClick={() => respond(r.fromUserID, true)}>接受</Button>
                    <Button size="small" color="inherit" startIcon={<Close />} onClick={() => respond(r.fromUserID, false)}>拒绝</Button>
                  </Stack>
                )}
              </ListItem>
            ))}
            {!requests.isLoading && pendingRequests.length === 0 && <Typography color="text.secondary" align="center" sx={{ py: 10 }}>暂无待处理的好友申请</Typography>}
          </List>
        ))}
      </Box>
      <Dialog open={searchOpen} onClose={() => setSearchOpen(false)} fullWidth maxWidth="xs">
        <DialogTitle>添加好友</DialogTitle>
        <DialogContent>
          <Stack direction="row" spacing={1} sx={{ mt: 1 }}>
            <TextField fullWidth size="small" label="用户 ID" value={searchID} onChange={(e) => setSearchID(e.target.value)} />
            <Button variant="outlined" onClick={doSearch} disabled={busy || !searchID.trim()} startIcon={<Search />}>查询</Button>
          </Stack>
          {searchError && <Alert severity="error" sx={{ mt: 2 }}>{searchError}</Alert>}
          {searchResult && <Box sx={{ mt: 2, p: 2, border: '1px solid', borderColor: 'divider', borderRadius: 2, display: 'flex', gap: 1.5, alignItems: 'center' }}><Avatar src={searchResult.faceURL}>{searchResult.nickname.slice(0, 1)}</Avatar><Box><Typography style={{ fontWeight: 600 }}>{searchResult.nickname}</Typography><Typography variant="caption" color="text.secondary">{searchResult.userID}</Typography></Box></Box>}
        </DialogContent>
        <DialogActions><Button onClick={() => setSearchOpen(false)}>取消</Button><Button variant="contained" disabled={!searchResult || busy} onClick={add}>发送好友申请</Button></DialogActions>
      </Dialog>
    </Box>
  );
}
