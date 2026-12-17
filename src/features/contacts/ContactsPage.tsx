import { useEffect, useMemo, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert, Avatar, Badge, Box, Button, Chip, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, Divider,
  FormControl, IconButton, InputAdornment, InputLabel, List, ListItem, ListItemAvatar, ListItemButton, ListItemText,
  MenuItem, Select, Stack, TextField, Tooltip, Typography,
} from '@mui/material';
import { PersonAdd, Search, ChatBubbleOutlined, Check, Close, GroupOutlined, PersonOutlined, ChevronRight, Star, StarBorder, PhoneOutlined, VideocamOutlined, DeleteOutlined, EditOutlined, PushPin, PushPinOutlined } from '@mui/icons-material';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { aimClient } from '../../services/aim/client';
import { useAuthStore } from '../../stores/auth';
import { useCall } from '../calls/CallProvider';
import { CallType } from '../../services/rtc/client';
import { directConversationID } from '../../utils/conversation';
import { loadFriendMeta, saveFriendMeta, type FriendMeta } from '../../utils/friendMeta';
import type { AIMUser, Friend } from '../../types/aim';

const INITIALS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'J', 'K', 'L', 'M', 'N', 'O', 'P', 'Q', 'R', 'S', 'T', 'W', 'X', 'Y', 'Z'];
const BOUNDARY = ['阿', '八', '嚓', '哒', '妸', '发', '旮', '哈', '讥', '咔', '垃', '妈', '拿', '哦', '啪', '期', '然', '撒', '塌', '挖', '昔', '压', '匝'];
const collator = new Intl.Collator('zh-CN');

function initialOf(name: string): string {
  const ch = (name || '').trim().charAt(0);
  if (!ch) return '#';
  if (/[A-Za-z]/.test(ch)) return ch.toUpperCase();
  if (ch.charCodeAt(0) < 128) return '#';
  for (let i = BOUNDARY.length - 1; i >= 0; i -= 1) {
    if (collator.compare(ch, BOUNDARY[i]) >= 0) return INITIALS[i];
  }
  return '#';
}

export function ContactsPage() {
  const me = useAuthStore((s) => s.user)!;
  const navigate = useNavigate();
  const qc = useQueryClient();
  const callApi = useCall();
  const [searchParams, setSearchParams] = useSearchParams();
  const [filter, setFilter] = useState('');
  const [groupFilter, setGroupFilter] = useState('all');
  const [searchOpen, setSearchOpen] = useState(false);
  const [requestsOpen, setRequestsOpen] = useState(false);
  const [searchID, setSearchID] = useState('');
  const [searchResult, setSearchResult] = useState<AIMUser | null>(null);
  const [searchError, setSearchError] = useState('');
  const [searchOk, setSearchOk] = useState('');
  const [busy, setBusy] = useState(false);
  const [selectedFriend, setSelectedFriend] = useState<Friend | null>(null);
  const [remarkDraft, setRemarkDraft] = useState('');
  const [groupDraft, setGroupDraft] = useState('');
  const [tagsDraft, setTagsDraft] = useState('');
  const [noteDraft, setNoteDraft] = useState('');
  const [detailError, setDetailError] = useState('');
  const [detailOk, setDetailOk] = useState('');
  const [deleteConfirm, setDeleteConfirm] = useState(false);
  const [detailBusy, setDetailBusy] = useState(false);
  const [metaMap, setMetaMap] = useState<Record<string, FriendMeta>>(() => loadFriendMeta(me.userID));
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const toggleSection = (letter: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(letter)) next.delete(letter); else next.add(letter);
      return next;
    });
  };

  const friends = useQuery({ queryKey: ['friends'], queryFn: () => aimClient.getFriends() });
  const requests = useQuery({ queryKey: ['friend-requests'], queryFn: () => aimClient.getFriendRequests() });
  const pendingRequests = (requests.data ?? []).filter((r) => (r.handleResult ?? 0) === 0);

  const openFriend = (f: Friend) => {
    const meta = metaMap[f.friendUserID] ?? {};
    setSelectedFriend(f); setRemarkDraft(f.remark || ''); setGroupDraft(meta.group || '');
    setTagsDraft((meta.tags || []).join(', ')); setNoteDraft(meta.note || '');
    setDetailError(''); setDetailOk(''); setDeleteConfirm(false);
  };

  useEffect(() => {
    const id = searchParams.get('friend');
    if (!id || !friends.data) return;
    const target = friends.data.find((f) => f.friendUserID === id);
    if (target && selectedFriend?.friendUserID !== id) openFriend(target);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, friends.data]);

  const closeFriend = () => {
    setSelectedFriend(null);
    if (searchParams.has('friend')) {
      const next = new URLSearchParams(searchParams);
      next.delete('friend');
      setSearchParams(next, { replace: true });
    }
  };

  const updateMeta = (friendUserID: string, patch: FriendMeta) => {
    setMetaMap(saveFriendMeta(me.userID, friendUserID, patch));
  };

  const toggleStar = (f: Friend, event?: ReactMouseEvent) => {
    event?.stopPropagation();
    updateMeta(f.friendUserID, { starred: !(metaMap[f.friendUserID]?.starred) });
  };

  const saveRemark = async (clear = false) => {
    if (!selectedFriend) return;
    const nextRemark = clear ? '' : remarkDraft.trim();
    if (nextRemark.length > 32) { setDetailError('备注名最多 32 个字符'); return; }
    setDetailBusy(true); setDetailError(''); setDetailOk('');
    try {
      await aimClient.updateFriendRemark(selectedFriend.friendUserID, nextRemark);
      setRemarkDraft(nextRemark);
      setDetailOk(clear || !nextRemark ? '已清空备注' : '备注已保存');
      await qc.invalidateQueries({ queryKey: ['friends'] });
      await qc.invalidateQueries({ queryKey: ['conversations'] });
    } catch (e) { setDetailError(e instanceof Error ? e.message : '备注保存失败'); }
    finally { setDetailBusy(false); }
  };

  const togglePin = async (f: Friend) => {
    const next = !f.isPinned;
    setDetailBusy(true); setDetailError(''); setDetailOk('');
    try {
      await aimClient.updateFriendProfile(f.friendUserID, { isPinned: next });
      setSelectedFriend((prev) => prev && prev.friendUserID === f.friendUserID ? { ...prev, isPinned: next } : prev);
      setDetailOk(next ? '已置顶好友（服务端已保存）' : '已取消置顶');
      await qc.invalidateQueries({ queryKey: ['friends'] });
    } catch (e) { setDetailError(e instanceof Error ? e.message : '置顶保存失败'); }
    finally { setDetailBusy(false); }
  };

  const saveLocalMeta = () => {
    if (!selectedFriend) return;
    updateMeta(selectedFriend.friendUserID, {
      group: groupDraft.trim() || undefined,
      tags: tagsDraft.split(/[,，]/).map((t) => t.trim()).filter(Boolean).slice(0, 8),
      note: noteDraft.trim() || undefined,
    });
    setDetailOk('本地分组、标签和说明已保存（仅当前浏览器生效）');
  };

  const deleteFriend = async () => {
    if (!selectedFriend) return;
    setDetailBusy(true); setDetailError('');
    try {
      await aimClient.deleteFriend(selectedFriend.friendUserID);
      setDeleteConfirm(false); closeFriend();
      await qc.invalidateQueries({ queryKey: ['friends'] });
      await qc.invalidateQueries({ queryKey: ['conversations'] });
    } catch (e) { setDetailError(e instanceof Error ? e.message : '删除好友失败'); }
    finally { setDetailBusy(false); }
  };

  const doSearch = async () => {
    setBusy(true); setSearchError(''); setSearchOk(''); setSearchResult(null);
    try {
      const users = await aimClient.getUsersInfo([searchID.trim()]);
      if (users[0]) setSearchResult(users[0]); else setSearchError('未找到该用户');
    } catch (e) { setSearchError(e instanceof Error ? e.message : '查询失败'); } finally { setBusy(false); }
  };
  const add = async () => {
    if (!searchResult) return; setBusy(true); setSearchError('');
    try {
      await aimClient.addFriend(searchResult.userID);
      qc.invalidateQueries({ queryKey: ['friend-requests'] });
      setSearchOk(`已向 ${searchResult.nickname || searchResult.userID} 发送好友申请`);
      setSearchResult(null); setSearchID('');
    } catch (e) { setSearchError(e instanceof Error ? e.message : '好友申请失败'); } finally { setBusy(false); }
  };
  const respond = async (fromUserID: string, accept: boolean) => {
    try {
      await aimClient.acceptFriendRequest(fromUserID, accept ? 1 : -1);
      qc.invalidateQueries({ queryKey: ['friend-requests'] });
      qc.invalidateQueries({ queryKey: ['friends'] });
    } catch { qc.invalidateQueries({ queryKey: ['friend-requests'] }); }
  };
  const startChat = (id: string) => navigate(`/app/conversations?c=${directConversationID(me.userID, id)}&peer=${id}`);

  const allFriends = friends.data ?? [];
  const localGroups = Array.from(new Set(allFriends.map((f) => metaMap[f.friendUserID]?.group).filter(Boolean))) as string[];
  const filteredFriends = allFriends.filter((f) => {
    if (groupFilter === 'star' && !metaMap[f.friendUserID]?.starred) return false;
    if (groupFilter === 'pinned' && !f.isPinned) return false;
    if (groupFilter !== 'all' && groupFilter !== 'star' && groupFilter !== 'pinned' && metaMap[f.friendUserID]?.group !== groupFilter) return false;
    return true;
  });
  const sections = useMemo(() => groupFriends(filteredFriends, filter, metaMap), [filteredFriends, filter, metaMap]);
  const letters = sections.map((s) => s.letter);

  const jumpTo = (letter: string) => {
    document.getElementById(`contact-letter-${letter}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <Box sx={{ height: { xs: 'calc(100dvh - 56px)', md: '100vh' }, display: 'flex', flexDirection: 'column', bgcolor: 'background.default' }}>
      <Box sx={{ px: 2, py: 1.5, borderBottom: '1px solid', borderColor: 'divider', display: 'flex', alignItems: 'center', gap: 1, bgcolor: 'background.paper' }}>
        <Typography variant="h6" style={{ fontWeight: 700 }} sx={{ flexGrow: 1 }}>通讯录</Typography>
        <Button variant="contained" size="small" startIcon={<PersonAdd />} onClick={() => { setSearchOpen(true); setSearchOk(''); setSearchError(''); }}>添加朋友</Button>
      </Box>

      <Box sx={{ flexGrow: 1, overflowY: 'auto', position: 'relative' }}>
        <Box sx={{ maxWidth: 760, mx: 'auto', px: { xs: 1.5, sm: 2 }, py: 1.5, pb: 8, position: 'relative' }}>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ mb: 1.5 }}>
            <TextField size="small" fullWidth placeholder="搜索联系人（昵称 / 备注 / 用户ID）" value={filter} onChange={(e) => setFilter(e.target.value)}
              slotProps={{ input: { startAdornment: <InputAdornment position="start"><Search fontSize="small" /></InputAdornment> } }}
              sx={{ '& .MuiOutlinedInput-root': { borderRadius: 2.5, bgcolor: 'background.paper' } }} />
            <FormControl size="small" sx={{ minWidth: 148, bgcolor: 'background.paper', borderRadius: 2.5 }}>
              <InputLabel>本地分组</InputLabel>
              <Select label="本地分组" value={groupFilter} onChange={(e) => setGroupFilter(e.target.value)}>
                <MenuItem value="all">全部好友</MenuItem>
                <MenuItem value="pinned">📌 置顶好友（服务端）</MenuItem>
                <MenuItem value="star">⭐ 特别关注</MenuItem>
                {localGroups.map((g) => <MenuItem key={g} value={g}>{g}</MenuItem>)}
              </Select>
            </FormControl>
          </Stack>

          <List sx={{ p: 0, mb: 1.5, bgcolor: 'background.paper', borderRadius: 2.5, border: '1px solid', borderColor: 'divider', overflow: 'hidden' }}>
            <ListItemButton onClick={() => setRequestsOpen(true)} sx={{ py: 1.1 }}>
              <ListItemAvatar><Badge badgeContent={pendingRequests.length} color="error" max={99} overlap="circular"><Avatar sx={{ bgcolor: '#f5a623', width: 40, height: 40 }}><PersonAdd fontSize="small" /></Avatar></Badge></ListItemAvatar>
              <ListItemText primary="新的朋友" secondary={pendingRequests.length > 0 ? `${pendingRequests.length} 条待处理的好友申请` : '查看好友申请'} />
              <ChevronRight color="action" />
            </ListItemButton>
            <Divider component="li" />
            <ListItemButton onClick={() => navigate('/app/groups')} sx={{ py: 1.1 }}>
              <ListItemAvatar><Avatar sx={{ bgcolor: '#07c160', width: 40, height: 40 }}><GroupOutlined fontSize="small" /></Avatar></ListItemAvatar>
              <ListItemText primary="群聊" secondary="查看我加入的群聊" /><ChevronRight color="action" />
            </ListItemButton>
            <Divider component="li" />
            <ListItemButton onClick={() => { setSearchOpen(true); setSearchOk(''); setSearchError(''); }} sx={{ py: 1.1 }}>
              <ListItemAvatar><Avatar sx={{ bgcolor: 'primary.main', width: 40, height: 40 }}><PersonAdd fontSize="small" /></Avatar></ListItemAvatar>
              <ListItemText primary="添加朋友" secondary="通过用户 ID 查找并申请添加" /><ChevronRight color="action" />
            </ListItemButton>
          </List>

          <Typography variant="caption" color="text.secondary" sx={{ px: 1, mb: 0.5, display: 'block', fontWeight: 600 }}>我</Typography>
          <Box sx={{ mb: 1.5, bgcolor: 'background.paper', borderRadius: 2.5, border: '1px solid', borderColor: 'divider', overflow: 'hidden' }}>
            <ListItemButton onClick={() => navigate('/app/profile')} sx={{ py: 1.1 }}>
              <ListItemAvatar><Badge overlap="circular" anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }} variant="dot" sx={{ '& .MuiBadge-badge': { bgcolor: '#07c160', boxShadow: '0 0 0 2px #fff' } }}><Avatar src={me.faceURL} sx={{ width: 44, height: 44, bgcolor: 'primary.main' }}>{me.nickname?.slice(0, 1) || <PersonOutlined />}</Avatar></Badge></ListItemAvatar>
              <ListItemText primary={<Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}><Typography variant="body2" style={{ fontWeight: 650 }} noWrap>{me.nickname || me.userID}</Typography><Chip size="small" label="我" color="primary" variant="outlined" sx={{ height: 20, fontSize: 11 }} /></Box>} secondary={`用户 ID：${me.userID}`} />
              <ChevronRight color="action" />
            </ListItemButton>
          </Box>

          {friends.isError && <Alert severity="error" sx={{ mb: 1.5 }} action={<Button size="small" onClick={() => friends.refetch()}>重试</Button>}>{friends.error instanceof Error ? friends.error.message : '好友加载失败'}</Alert>}

          {friends.isLoading ? <Box sx={{ p: 4, textAlign: 'center' }}><CircularProgress /></Box> : (
            <>
              <Box sx={{ display: 'flex', alignItems: 'center', px: 1, mb: 0.5 }}>
                <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 600, flexGrow: 1 }}>联系人</Typography>
                <Typography variant="caption" color="text.secondary">{filter || groupFilter !== 'all' ? `匹配 ${sections.reduce((n, s) => n + s.items.length, 0)} 人` : `${allFriends.length} 位好友`}</Typography>
              </Box>
              {sections.length === 0 && <Box sx={{ py: 6, textAlign: 'center', color: 'text.secondary' }}><Typography>{filter ? '没有匹配的联系人' : groupFilter === 'pinned' ? '还没有置顶好友' : groupFilter === 'star' ? '还没有特别关注的好友' : groupFilter !== 'all' ? '该分组暂无好友' : '还没有好友，点击右上角“添加朋友”'}</Typography></Box>}
              {sections.map((section) => (
                <Box key={section.letter} id={`contact-letter-${section.letter}`} sx={{ scrollMarginTop: 8 }}>
                  <Box
                    component="button"
                    type="button"
                    aria-expanded={!collapsed.has(section.letter)}
                    onClick={() => toggleSection(section.letter)}
                    sx={{ width: '100%', border: 0, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 0.5, position: 'sticky', top: 0, zIndex: 3, px: 1, py: 0.45, bgcolor: 'background.default', color: 'text.secondary', textAlign: 'left' }}
                  >
                    <ChevronRight sx={{ fontSize: 14, transition: 'transform .15s', transform: collapsed.has(section.letter) ? 'rotate(0deg)' : 'rotate(90deg)' }} />
                    <Typography variant="caption" sx={{ fontWeight: 750, color: 'text.secondary', fontSize: 12 }}>{section.letter}（{section.items.length}）</Typography>
                  </Box>
                  {!collapsed.has(section.letter) && (
                  <List sx={{ p: 0, mb: 1, bgcolor: 'background.paper', borderRadius: 2.5, border: '1px solid', borderColor: 'divider', overflow: 'hidden' }}>
                    {section.items.map((f, idx) => {
                      const display = f.remark || f.friendNickname || f.friendUserID;
                      const meta = metaMap[f.friendUserID] ?? {};
                      return (
                        <Box key={f.friendUserID}>
                          {idx > 0 && <Divider component="li" sx={{ ml: 9 }} />}
                          <ListItemButton onClick={() => openFriend(f)} sx={{ py: 1 }}>
                            <ListItemAvatar><Avatar src={f.friendFaceURL} sx={{ width: 42, height: 42 }}>{display.slice(0, 1)}</Avatar></ListItemAvatar>
                            <ListItemText
                              primary={<Stack direction="row" spacing={0.75} sx={{ alignItems: 'center' }}><Typography variant="body2" style={{ fontWeight: 600 }} noWrap>{display}</Typography>{f.isPinned && <PushPin sx={{ fontSize: 14, color: 'primary.main' }} />}{meta.starred && <Star sx={{ fontSize: 15, color: '#f5a623' }} />}{meta.group && <Chip size="small" label={meta.group} sx={{ height: 18, fontSize: 10 }} />}</Stack>}
                              secondary={f.remark && f.friendNickname ? `${f.friendNickname} · ${f.friendUserID}` : `ID：${f.friendUserID}`}
                            />
                            <Tooltip title={meta.starred ? '取消特别关注' : '特别关注'}><IconButton size="small" aria-label={meta.starred ? '取消特别关注' : '特别关注'} onClick={(e) => toggleStar(f, e)}>{meta.starred ? <Star fontSize="small" sx={{ color: '#f5a623' }} /> : <StarBorder fontSize="small" />}</IconButton></Tooltip>
                            <Tooltip title="发消息"><IconButton size="small" aria-label="发消息" onClick={(e) => { e.stopPropagation(); startChat(f.friendUserID); }}><ChatBubbleOutlined fontSize="small" /></IconButton></Tooltip>
                          </ListItemButton>
                        </Box>
                      );
                    })}
                  </List>
                  )}
                </Box>
              ))}
            </>
          )}
        </Box>

        {letters.length > 0 && (
          <Box sx={{ position: 'sticky', bottom: 16, height: 0, zIndex: 4 }}>
            <Box sx={{ position: 'absolute', right: 4, bottom: 8, display: { xs: 'none', sm: 'flex' }, flexDirection: 'column', alignItems: 'center', py: 0.75, px: 0.25, borderRadius: 99, bgcolor: 'action.hover' }}>
              {letters.map((letter) => (
                <Box key={letter} component="button" onClick={() => jumpTo(letter)} sx={{ border: 0, background: 'none', cursor: 'pointer', width: 20, height: 17, fontSize: 10.5, fontWeight: 700, color: 'text.secondary', p: 0, lineHeight: 1, '&:hover': { color: 'primary.main' } }}>{letter}</Box>
              ))}
            </Box>
          </Box>
        )}
      </Box>

      <Dialog open={requestsOpen} onClose={() => setRequestsOpen(false)} fullWidth maxWidth="xs">
        <DialogTitle>新的朋友</DialogTitle>
        <DialogContent dividers sx={{ p: 0 }}>
          {requests.isLoading ? <Box sx={{ p: 4, textAlign: 'center' }}><CircularProgress /></Box> : (
            <List sx={{ p: 0 }}>
              {pendingRequests.map((r, idx) => (
                <ListItem key={`${r.fromUserID}-${idx}`} sx={{ gap: 1 }}>
                  <ListItemAvatar><Avatar>{r.fromUserID.slice(0, 1)}</Avatar></ListItemAvatar>
                  <ListItemText primary={`${r.fromUserID} 请求添加你为好友`} secondary={r.reqMsg || '无附言'} />
                  <Stack direction="row" spacing={1}>
                    <Button size="small" variant="contained" startIcon={<Check />} onClick={() => void respond(r.fromUserID, true)}>接受</Button>
                    <Button size="small" color="inherit" startIcon={<Close />} onClick={() => void respond(r.fromUserID, false)}>拒绝</Button>
                  </Stack>
                </ListItem>
              ))}
              {pendingRequests.length === 0 && <Typography color="text.secondary" align="center" sx={{ py: 6 }}>暂无待处理的好友申请</Typography>}
            </List>
          )}
        </DialogContent>
        <DialogActions><Button onClick={() => setRequestsOpen(false)}>关闭</Button></DialogActions>
      </Dialog>

      <Dialog open={Boolean(selectedFriend)} onClose={closeFriend} fullWidth maxWidth="sm">
        {selectedFriend && (() => {
          const friend = selectedFriend;
          const display = friend.remark || friend.friendNickname || friend.friendUserID;
          const meta = metaMap[friend.friendUserID] ?? {};
          return (
            <>
              <DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                好友资料
                <Box sx={{ flexGrow: 1 }} />
                <Tooltip title={friend.isPinned ? '取消置顶（服务端）' : '置顶好友（服务端同步）'}><span><IconButton size="small" aria-label={friend.isPinned ? '取消置顶' : '置顶好友'} disabled={detailBusy} onClick={() => void togglePin(friend)}>{friend.isPinned ? <PushPin color="primary" /> : <PushPinOutlined />}</IconButton></span></Tooltip>
                <Tooltip title={meta.starred ? '取消特别关注' : '特别关注'}><IconButton size="small" onClick={() => toggleStar(friend)}>{meta.starred ? <Star sx={{ color: '#f5a623' }} /> : <StarBorder />}</IconButton></Tooltip>
                <IconButton size="small" onClick={closeFriend}><Close fontSize="small" /></IconButton>
              </DialogTitle>
              <DialogContent dividers>
                <Stack direction="row" spacing={2} sx={{ alignItems: 'center',  mb: 2 }} >
                  <Avatar src={friend.friendFaceURL} sx={{ width: 64, height: 64, fontSize: 24 }}>{display.slice(0, 1)}</Avatar>
                  <Box sx={{ minWidth: 0 }}>
                    <Typography style={{ fontWeight: 700 }} noWrap>{display}</Typography>
                    <Typography variant="body2" color="text.secondary" noWrap>原始昵称：{friend.friendNickname || '(未设置)'}</Typography>
                    <Typography variant="caption" color="text.secondary" noWrap>AIM ID：{friend.friendUserID}</Typography>
                  </Box>
                </Stack>
                {detailError && <Alert severity="error" sx={{ mb: 1.5 }}>{detailError}</Alert>}
                {detailOk && <Alert severity="success" sx={{ mb: 1.5 }}>{detailOk}</Alert>}
                <Stack direction="row" spacing={1} sx={{ mb: 2, flexWrap: 'wrap', gap: 1 }}>
                  <Button variant="contained" startIcon={<ChatBubbleOutlined />} onClick={() => { closeFriend(); startChat(friend.friendUserID); }}>发消息</Button>
                  <Button variant="outlined" startIcon={<PhoneOutlined />} disabled={Boolean(callApi.call)} onClick={() => { closeFriend(); void callApi.startCall(friend.friendUserID, CallType.Audio); }}>语音通话</Button>
                  <Button variant="outlined" startIcon={<VideocamOutlined />} disabled={Boolean(callApi.call)} onClick={() => { closeFriend(); void callApi.startCall(friend.friendUserID, CallType.Video); }}>视频通话</Button>
                  <Button variant="outlined" color="error" startIcon={<DeleteOutlined />} onClick={() => setDeleteConfirm(true)}>删除好友</Button>
                </Stack>
                <Typography variant="subtitle2" sx={{ mb: 1 }}>好友备注（服务端保存，仅自己可见，最多 32 字符，支持 Emoji）</Typography>
                <Stack direction="row" spacing={1}>
                  <TextField size="small" fullWidth value={remarkDraft} onChange={(e) => setRemarkDraft(e.target.value)} placeholder="设置备注名" helperText={`${remarkDraft.trim().length}/32`} error={remarkDraft.trim().length > 32} />
                  <Button variant="contained" startIcon={<EditOutlined />} disabled={detailBusy || remarkDraft.trim().length > 32} onClick={() => void saveRemark(false)}>保存</Button>
                  <Button color="inherit" disabled={detailBusy || !friend.remark} onClick={() => void saveRemark(true)}>清空</Button>
                </Stack>
                <Box sx={{ mt: 1.25 }}>
                  <Button size="small" variant="outlined" startIcon={friend.isPinned ? <PushPin /> : <PushPinOutlined />} disabled={detailBusy} onClick={() => void togglePin(friend)}>
                    {friend.isPinned ? '取消置顶' : '置顶好友（服务端同步）'}
                  </Button>
                </Box>
                <Divider sx={{ my: 2 }} />
                <Typography variant="subtitle2" sx={{ mb: 0.5 }}>本地分组 / 标签 / 说明 <Chip size="small" label="仅当前浏览器本地保存" variant="outlined" sx={{ ml: 0.5 }} /></Typography>
                <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1 }}>当前 AIM 服务端未提供好友分组/标签字段，以下数据不会同步到其它设备，也不会展示给对方。</Typography>
                <Stack spacing={1}>
                  <TextField size="small" label="本地分组" value={groupDraft} onChange={(e) => setGroupDraft(e.target.value)} placeholder="例如：同事、家人" />
                  <TextField size="small" label="标签（逗号分隔）" value={tagsDraft} onChange={(e) => setTagsDraft(e.target.value)} placeholder="例如：项目组, 羽毛球" />
                  <TextField size="small" label="备注说明" value={noteDraft} onChange={(e) => setNoteDraft(e.target.value)} multiline maxRows={3} />
                  <Box><Button variant="outlined" size="small" onClick={saveLocalMeta}>保存本地资料</Button></Box>
                </Stack>
              </DialogContent>
              <DialogActions><Button onClick={closeFriend}>关闭</Button></DialogActions>
              <Dialog open={deleteConfirm} onClose={() => setDeleteConfirm(false)} maxWidth="xs" fullWidth>
                <DialogTitle>删除好友？</DialogTitle>
                <DialogContent><Typography variant="body2">将删除与 {display} 的好友关系（不会自动清空历史消息，也不会通知对方）。</Typography></DialogContent>
                <DialogActions><Button onClick={() => setDeleteConfirm(false)}>取消</Button><Button color="error" variant="contained" disabled={detailBusy} onClick={() => void deleteFriend()}>确认删除</Button></DialogActions>
              </Dialog>
            </>
          );
        })()}
      </Dialog>

      <Dialog open={searchOpen} onClose={() => setSearchOpen(false)} fullWidth maxWidth="xs">
        <DialogTitle>添加朋友</DialogTitle>
        <DialogContent>
          <Stack direction="row" spacing={1} sx={{ mt: 1 }}>
            <TextField fullWidth size="small" label="用户 ID" value={searchID} onChange={(e) => { setSearchID(e.target.value); setSearchError(''); setSearchOk(''); }} onKeyDown={(e) => { if (e.key === 'Enter' && searchID.trim()) void doSearch(); }} />
            <Button variant="outlined" onClick={() => void doSearch()} disabled={busy || !searchID.trim()} startIcon={<Search />}>查询</Button>
          </Stack>
          {searchError && <Alert severity="error" sx={{ mt: 2 }}>{searchError}</Alert>}
          {searchOk && <Alert severity="success" sx={{ mt: 2 }}>{searchOk}</Alert>}
          {searchResult && (
            <Box sx={{ mt: 2, p: 2, border: '1px solid', borderColor: 'divider', borderRadius: 2, display: 'flex', gap: 1.5, alignItems: 'center' }}>
              <Avatar src={searchResult.faceURL}>{searchResult.nickname.slice(0, 1)}</Avatar>
              <Box><Typography style={{ fontWeight: 600 }}>{searchResult.nickname}</Typography><Typography variant="caption" color="text.secondary">{searchResult.userID}</Typography></Box>
            </Box>
          )}
        </DialogContent>
        <DialogActions><Button onClick={() => setSearchOpen(false)}>取消</Button><Button variant="contained" disabled={!searchResult || busy} onClick={() => void add()}>发送好友申请</Button></DialogActions>
      </Dialog>
    </Box>
  );
}

interface ContactSection { letter: string; items: Friend[] }

function groupFriends(friends: Friend[], filter: string, metaMap: Record<string, FriendMeta>): ContactSection[] {
  const keyword = filter.trim().toLowerCase();
  const filtered = keyword
    ? friends.filter((f) => `${f.remark || ''} ${f.friendNickname || ''} ${f.friendUserID || ''} ${(metaMap[f.friendUserID]?.tags || []).join(' ')} ${metaMap[f.friendUserID]?.note || ''}`.toLowerCase().includes(keyword))
    : friends;
  const pinned = filtered.filter((f) => f.isPinned);
  const normal = filtered.filter((f) => !f.isPinned);
  const sections: ContactSection[] = pinned.length > 0 ? [{
    letter: '置顶',
    items: [...pinned].sort((x, y) => collator.compare(x.remark || x.friendNickname || x.friendUserID, y.remark || y.friendNickname || y.friendUserID)),
  }] : [];
  const buckets = new Map<string, Friend[]>();
  for (const f of normal) {
    const name = f.remark || f.friendNickname || f.friendUserID || '';
    const letter = initialOf(name);
    const list = buckets.get(letter) ?? [];
    list.push(f);
    buckets.set(letter, list);
  }
  const order = [...INITIALS, '#'];
  return sections.concat([...buckets.entries()]
    .sort(([a], [b]) => order.indexOf(a) - order.indexOf(b))
    .map(([letter, items]) => ({
      letter,
      items: [...items].sort((x, y) => collator.compare(x.remark || x.friendNickname || x.friendUserID, y.remark || y.friendNickname || y.friendUserID)),
    })));
}



