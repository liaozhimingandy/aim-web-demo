import { useEffect, useMemo, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert, Avatar, Badge, Box, Button, Chip, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, Divider,
  FormControl, IconButton, InputAdornment, InputLabel, List, ListItem, ListItemAvatar, ListItemButton, ListItemIcon, ListItemText,
  MenuItem, Select, Stack, TextField, Tooltip, Typography, useMediaQuery, useTheme,
} from '@mui/material';
import {
  ChatBubbleOutlined, Check, ChevronRight, Close, GroupAdd, GroupOutlined, PersonAdd, PersonOutlined, PushPin, Search,
  Star, StarBorder,
} from '@mui/icons-material';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { aimClient } from '../../services/aim/client';
import { useAuthStore } from '../../stores/auth';
import { directConversationID, groupConversationID } from '../../utils/conversation';
import { loadFriendMeta, saveFriendMeta, type FriendMeta } from '../../utils/friendMeta';
import { MemberPicker, type PickerUser } from '../groups/MemberPicker';
import { ContactDetail, type ContactSelection } from './ContactDetail';
import type { AIMUser, Friend } from '../../types/aim';

const INITIALS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'J', 'K', 'L', 'M', 'N', 'O', 'P', 'Q', 'R', 'S', 'T', 'W', 'X', 'Y', 'Z'];
const BOUNDARY = ['阿', '八', '嚓', '哒', '妸', '发', '旮', '哈', '讥', '咔', '垃', '妈', '拿', '哦', '啪', '期', '然', '撒', '塌', '挖', '昔', '压', '匝'];
const collator = new Intl.Collator('zh-CN');
const LIST_WIDTH = 320;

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

/** 会话列表同款选中高亮：主题色底 + 反色文字 */
const itemSx = (active: boolean) => ({
  borderRadius: 2, mb: 0.5, py: 0.9, pr: 0.5,
  ...(active ? {
    bgcolor: 'primary.main',
    color: 'primary.contrastText',
    '&:hover': { bgcolor: 'primary.main' },
    '&.Mui-selected': { bgcolor: 'primary.main', color: 'primary.contrastText' },
    '&.Mui-selected:hover': { bgcolor: 'primary.main', color: 'primary.contrastText' },
  } : {}),
});

/** 与服务端一致的用户名格式（仅用于判断输入该走用户名搜索还是用户 ID 搜索）。 */
const USERNAME_INPUT = /^[A-Za-z][A-Za-z0-9_]{2,31}$/;

export function ContactsPage() {
  const me = useAuthStore((s) => s.user)!;
  const navigate = useNavigate();
  const qc = useQueryClient();
  const theme = useTheme();
  const compact = useMediaQuery(theme.breakpoints.down('md'));
  const [params, setParams] = useSearchParams();
  const [filter, setFilter] = useState('');
  const [groupFilter, setGroupFilter] = useState('all');
  const [groupsOpen, setGroupsOpen] = useState(false);
  const [friendsOpen, setFriendsOpen] = useState(true);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [requestsOpen, setRequestsOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchID, setSearchID] = useState('');
  const [searchResult, setSearchResult] = useState<AIMUser | null>(null);
  const [searchError, setSearchError] = useState('');
  const [searchOk, setSearchOk] = useState('');
  const [busy, setBusy] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [createName, setCreateName] = useState('');
  const [createSelected, setCreateSelected] = useState<PickerUser[]>([]);
  const [createError, setCreateError] = useState('');
  const [metaMap, setMetaMap] = useState<Record<string, FriendMeta>>(() => loadFriendMeta(me.userID));

  const friends = useQuery({ queryKey: ['friends'], queryFn: () => aimClient.getFriends() });
  const requests = useQuery({ queryKey: ['friend-requests'], queryFn: () => aimClient.getFriendRequests() });
  const groups = useQuery({ queryKey: ['groups'], queryFn: () => aimClient.getJoinedGroups() });
  const pickerFriends = useQuery({ queryKey: ['friends'], queryFn: () => aimClient.getFriends(), enabled: createOpen });
  const pendingRequests = (requests.data ?? []).filter((r) => (r.handleResult ?? 0) === 0);

  const selection: ContactSelection | null = (() => {
    const groupID = params.get('group');
    if (groupID) return { type: 'group', id: groupID };
    const friendID = params.get('friend');
    if (friendID) return { type: 'friend', id: friendID };
    if (params.get('self') === '1') return { type: 'self' };
    return null;
  })();

  const select = (next: ContactSelection) => {
    const search = new URLSearchParams();
    if (next.type === 'self') search.set('self', '1');
    else search.set(next.type, next.id);
    setParams(search, { replace: true });
  };
  const clearSelection = () => setParams(new URLSearchParams(), { replace: true });

  // 好友申请 / 好友资料 / 群组变更全部由 SDK 事件回调驱动刷新
  useEffect(() => {
    let timer: number | null = null;
    const schedule = (fn: () => void) => {
      if (timer) window.clearTimeout(timer);
      timer = window.setTimeout(() => { timer = null; fn(); }, 150);
    };
    const offFriend = aimClient.subscribeEvents('friend', (event) => {
      const isRequest = event.type.startsWith('request');
      const isBlack = event.type.startsWith('black');
      schedule(() => {
        if (isRequest) void qc.invalidateQueries({ queryKey: ['friend-requests'] });
        void qc.invalidateQueries({ queryKey: ['friends'] });
        if (!isBlack) void qc.invalidateQueries({ queryKey: ['conversations'] });
      });
    });
    const offGroup = aimClient.subscribeEvents('group', () => schedule(() => {
      void qc.invalidateQueries({ queryKey: ['groups'] });
      void qc.invalidateQueries({ queryKey: ['conversations'] });
    }));
    const offSync = aimClient.subscribeEvents('syncFinished', () => schedule(() => {
      void qc.invalidateQueries({ queryKey: ['friends'] });
      void qc.invalidateQueries({ queryKey: ['friend-requests'] });
      void qc.invalidateQueries({ queryKey: ['groups'] });
    }));
    return () => {
      offFriend(); offGroup(); offSync();
      if (timer) window.clearTimeout(timer);
    };
  }, [qc]);

  // 从会话/搜索结果进入群资料时自动展开群组分组
  const selectedGroupID = selection?.type === 'group' ? selection.id : '';
  useEffect(() => {
    if (selectedGroupID) setGroupsOpen(true);
  }, [selectedGroupID]);

  const updateMeta = (friendUserID: string, patch: FriendMeta) => setMetaMap(saveFriendMeta(me.userID, friendUserID, patch));
  const toggleStar = (f: Friend, e?: ReactMouseEvent) => {
    e?.stopPropagation();
    updateMeta(f.friendUserID, { starred: !metaMap[f.friendUserID]?.starred });
  };
  const toggleSection = (letter: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(letter)) next.delete(letter); else next.add(letter);
      return next;
    });
  };
  /** 右侧字母索引跳转：展开好友分组并滚动到对应字母 */
  const jumpTo = (letter: string) => {
    setFriendsOpen(true);
    setCollapsed((prev) => {
      const next = new Set(prev);
      next.delete(letter);
      return next;
    });
    window.requestAnimationFrame(() => {
      document.getElementById(`contact-letter-${letter}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    });
  };
  const openChat = (target: { type: 'friend' | 'group'; id: string }) => {
    if (target.type === 'group') navigate(`/app/conversations?c=${groupConversationID(target.id)}`);
    else navigate(`/app/conversations?c=${directConversationID(me.userID, target.id)}&peer=${target.id}`);
  };

  const allFriends = friends.data ?? [];
  const allGroups = groups.data ?? [];
  const keyword = filter.trim().toLowerCase();
  const filteredGroups = allGroups.filter((g) => !keyword || `${g.groupName || ''} ${g.groupID}`.toLowerCase().includes(keyword));
  const localGroups = Array.from(new Set(allFriends.map((f) => metaMap[f.friendUserID]?.group).filter(Boolean))) as string[];
  const filteredFriends = allFriends.filter((f) => {
    if (groupFilter === 'star' && !metaMap[f.friendUserID]?.starred) return false;
    if (groupFilter === 'pinned' && !f.isPinned) return false;
    if (groupFilter !== 'all' && groupFilter !== 'star' && groupFilter !== 'pinned' && metaMap[f.friendUserID]?.group !== groupFilter) return false;
    return true;
  });
  const sections = useMemo(() => groupFriends(filteredFriends, filter, metaMap), [filteredFriends, filter, metaMap]);
  const matchedFriends = sections.reduce((n, s) => n + s.items.length, 0);

  const doSearch = async () => {
    setBusy(true); setSearchError(''); setSearchOk(''); setSearchResult(null);
    const keyword = searchID.trim();
    try {
      // 先按用户名精确搜索（不区分大小写）；不像用户名时再按用户 ID 查
      if (USERNAME_INPUT.test(keyword) && !keyword.includes('-')) {
        const byName = await aimClient.searchByUserName(keyword);
        if (byName) { setSearchResult(byName); return; }
      }
      const users = await aimClient.getUsersInfo([keyword]);
      if (users[0]) setSearchResult(users[0]); else setSearchError('未找到该用户名或用户 ID 对应的用户');
    } catch (e) { setSearchError(e instanceof Error ? e.message : '查询失败'); } finally { setBusy(false); }
  };
  const addFriend = async () => {
    if (!searchResult) return;
    setBusy(true); setSearchError('');
    try {
      await aimClient.addFriend(searchResult.userID);
      setSearchOk(`已向 ${searchResult.nickname || searchResult.userID} 发送好友申请`);
      setSearchResult(null); setSearchID('');
      void qc.invalidateQueries({ queryKey: ['friend-requests'] });
    } catch (e) { setSearchError(e instanceof Error ? e.message : '好友申请失败'); } finally { setBusy(false); }
  };
  const respond = async (fromUserID: string, accept: boolean) => {
    try {
      await aimClient.acceptFriendRequest(fromUserID, accept ? 1 : -1);
    } finally {
      void qc.invalidateQueries({ queryKey: ['friend-requests'] });
      void qc.invalidateQueries({ queryKey: ['friends'] });
    }
  };

  const autoGroupName = useMemo(() => createSelected.slice(0, 3).map((u) => u.nickname || u.userID).join('、'), [createSelected]);
  const openCreate = () => { setCreateName(''); setCreateSelected([]); setCreateError(''); setCreateOpen(true); };
  const createGroup = async () => {
    if (createSelected.length === 0) { setCreateError('请至少选择 1 位成员'); return; }
    setBusy(true); setCreateError('');
    const groupName = createName.trim() || autoGroupName || '群聊';
    try {
      const group = await aimClient.createGroup(groupName, createSelected.map((u) => u.userID));
      setCreateOpen(false); setCreateName(''); setCreateSelected([]);
      await qc.invalidateQueries({ queryKey: ['groups'] });
      await qc.invalidateQueries({ queryKey: ['conversations'] });
      setGroupsOpen(true);
      if (group.groupID) select({ type: 'group', id: group.groupID });
    } catch (e) { setCreateError(e instanceof Error ? e.message : '创建群组失败'); } finally { setBusy(false); }
  };

  const listColumn = (
    <Box
      data-testid="contacts-list"
      sx={{
        position: 'relative',
        width: compact ? '100%' : LIST_WIDTH, flexShrink: 0, borderRight: compact ? 0 : '1px solid', borderColor: 'divider',
        display: compact && selection ? 'none' : 'flex', flexDirection: 'column', minHeight: 0, bgcolor: 'background.paper',
      }}
    >
      <Box sx={{ px: 1.75, pt: 1.5, pb: 1.25, borderBottom: '1px solid', borderColor: 'divider' }}>
        <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center', mb: 1.25 }}>
          <Typography variant="h6" sx={{ fontWeight: 700, flexGrow: 1 }}>通讯录</Typography>
          <Tooltip title="发起群聊"><IconButton size="small" aria-label="发起群聊" onClick={openCreate}><GroupAdd fontSize="small" /></IconButton></Tooltip>
          <Tooltip title="添加朋友"><IconButton size="small" aria-label="添加朋友" onClick={() => { setSearchOpen(true); setSearchOk(''); setSearchError(''); }}><PersonAdd fontSize="small" /></IconButton></Tooltip>
        </Stack>
        <TextField
          size="small" fullWidth placeholder="搜索好友 / 群组 / 用户名 / 用户ID" value={filter} onChange={(e) => setFilter(e.target.value)}
          slotProps={{ input: { startAdornment: <InputAdornment position="start"><Search fontSize="small" /></InputAdornment> } }}
        />
        <FormControl size="small" fullWidth sx={{ mt: 1 }}>
          <InputLabel>好友筛选</InputLabel>
          <Select label="好友筛选" value={groupFilter} onChange={(e) => setGroupFilter(e.target.value)}>
            <MenuItem value="all">全部好友</MenuItem>
            <MenuItem value="pinned">📌 置顶好友（服务端）</MenuItem>
            <MenuItem value="star">⭐ 特别关注</MenuItem>
            {localGroups.map((g) => <MenuItem key={g} value={g}>{g}</MenuItem>)}
          </Select>
        </FormControl>
      </Box>

      {requests.isError && <Alert severity="warning" sx={{ m: 1 }}>好友申请加载失败</Alert>}
      <List dense={false} sx={{ overflowY: 'auto', flexGrow: 1, p: 0.75, pt: 0.75 }}>
        <ListItemButton data-testid="contacts-entry-requests" onClick={() => setRequestsOpen(true)} sx={itemSx(false)}>
          <ListItemAvatar sx={{ minWidth: 44 }}>
            <Badge badgeContent={pendingRequests.length} color="error" max={99} overlap="circular">
              <Avatar sx={{ width: 36, height: 36, bgcolor: '#f5a623' }}><PersonAdd fontSize="small" /></Avatar>
            </Badge>
          </ListItemAvatar>
          <ListItemText primary="新的朋友" secondary={pendingRequests.length > 0 ? `${pendingRequests.length} 条待处理申请` : '查看好友申请'} />
          <ChevronRight sx={{ fontSize: 18, color: 'text.disabled' }} />
        </ListItemButton>

        <Divider sx={{ my: 0.5 }} />

        <ListItemButton data-testid="contacts-section-groups" aria-expanded={groupsOpen} onClick={() => setGroupsOpen((v) => !v)} sx={{ ...itemSx(false), bgcolor: 'action.hover' }}>
          <ListItemIcon sx={{ minWidth: 30 }}>
            <ChevronRight sx={{ fontSize: 18, transition: 'transform .15s', transform: groupsOpen ? 'rotate(90deg)' : 'none' }} />
          </ListItemIcon>
          <ListItemIcon sx={{ minWidth: 34 }}><GroupOutlined fontSize="small" /></ListItemIcon>
          <ListItemText primary={<Typography variant="body2" sx={{ fontWeight: 650 }}>群组</Typography>} secondary={groups.isLoading ? '加载中…' : `${allGroups.length} 个群聊`} />
        </ListItemButton>
        {groupsOpen && (
          <Box data-testid="contacts-group-items" sx={{ pl: 0.5 }}>
            {groups.isLoading && <Box sx={{ py: 2, textAlign: 'center' }}><CircularProgress size={20} /></Box>}
            {!groups.isLoading && filteredGroups.length === 0 && (
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block', px: 2, py: 1.5 }}>
                {keyword ? '没有匹配的群组' : '还没有群聊，点击右上角发起群聊'}
              </Typography>
            )}
            {filteredGroups.map((g) => {
              const active = selection?.type === 'group' && selection.id === g.groupID;
              return (
                <ListItemButton key={g.groupID} selected={active} data-group-id={g.groupID} data-active={active ? 'true' : 'false'} onClick={() => select({ type: 'group', id: g.groupID })} sx={itemSx(active)}>
                  <ListItemAvatar sx={{ minWidth: 46 }}>
                    <Avatar src={g.faceURL} sx={{ width: 38, height: 38, ...(active ? { bgcolor: 'primary.contrastText', color: 'primary.main' } : {}) }}>{g.groupName?.slice(0, 1) || 'G'}</Avatar>
                  </ListItemAvatar>
                  <ListItemText
                    primary={
                      <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center' }}>
                        <Typography variant="body2" sx={{ fontWeight: 600, flexGrow: 1, minWidth: 0 }} noWrap>{g.groupName || g.groupID}</Typography>
                        {g.ownerUserID === me.userID && <Chip size="small" label="群主" sx={{ height: 17, fontSize: 10, ...(active ? { color: 'inherit', borderColor: 'currentColor' } : {}) }} variant="outlined" />}
                      </Stack>
                    }
                    secondary={<Typography variant="caption" component="span" color={active ? 'inherit' : 'text.secondary'} sx={{ opacity: active ? 0.85 : 1 }} noWrap>{g.memberCount || 0} 位成员</Typography>}
                  />
                </ListItemButton>
              );
            })}
          </Box>
        )}

        <Divider sx={{ my: 0.5 }} />

        <ListItemButton data-testid="contacts-section-friends" aria-expanded={friendsOpen} onClick={() => setFriendsOpen((v) => !v)} sx={{ ...itemSx(false), bgcolor: 'action.hover' }}>
          <ListItemIcon sx={{ minWidth: 30 }}>
            <ChevronRight sx={{ fontSize: 18, transition: 'transform .15s', transform: friendsOpen ? 'rotate(90deg)' : 'none' }} />
          </ListItemIcon>
          <ListItemIcon sx={{ minWidth: 34 }}><PersonOutlined fontSize="small" /></ListItemIcon>
          <ListItemText primary={<Typography variant="body2" sx={{ fontWeight: 650 }}>好友</Typography>} secondary={`${matchedFriends} 位联系人`} />
        </ListItemButton>
        {friendsOpen && (
          <Box data-testid="contacts-friend-items" sx={{ pl: 0.5 }}>
            {friends.isError && <Alert severity="error" sx={{ m: 1 }} action={<Button size="small" onClick={() => friends.refetch()}>重试</Button>}>{friends.error instanceof Error ? friends.error.message : '好友加载失败'}</Alert>}
            {friends.isLoading && <Box sx={{ py: 2, textAlign: 'center' }}><CircularProgress size={20} /></Box>}
            {!friends.isLoading && sections.length === 0 && (
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block', px: 2, py: 1.5 }}>
                {keyword ? '没有匹配的联系人' : groupFilter === 'pinned' ? '还没有置顶好友' : groupFilter === 'star' ? '还没有特别关注的好友' : groupFilter !== 'all' ? '该分组暂无好友' : '还没有好友，点击右上角“添加朋友”'}
              </Typography>
            )}
            {sections.map((section) => (
              <Box key={section.letter} id={`contact-letter-${section.letter}`}>
                <Box
                  component="button"
                  type="button"
                  aria-expanded={!collapsed.has(section.letter)}
                  onClick={() => toggleSection(section.letter)}
                  sx={{ width: '100%', border: 0, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 0.5, px: 1, py: 0.35, bgcolor: 'transparent', color: 'text.secondary', textAlign: 'left' }}
                >
                  <ChevronRight sx={{ fontSize: 13, transition: 'transform .15s', transform: collapsed.has(section.letter) ? 'rotate(0deg)' : 'rotate(90deg)' }} />
                  <Typography variant="caption" sx={{ fontWeight: 750, fontSize: 11.5 }}>{section.letter}（{section.items.length}）</Typography>
                </Box>
                {!collapsed.has(section.letter) && section.items.map((f) => {
                  const display = f.remark || f.friendNickname || f.friendUserID;
                  const meta = metaMap[f.friendUserID] ?? {};
                  const active = selection?.type === 'friend' && selection.id === f.friendUserID;
                  return (
                    <ListItemButton key={f.friendUserID} selected={active} data-friend-id={f.friendUserID} data-active={active ? 'true' : 'false'} onClick={() => select({ type: 'friend', id: f.friendUserID })} sx={itemSx(active)}>
                      <ListItemAvatar sx={{ minWidth: 46 }}>
                        <Avatar src={f.friendFaceURL} sx={{ width: 38, height: 38, ...(active ? { bgcolor: 'primary.contrastText', color: 'primary.main' } : {}) }}>{display.slice(0, 1)}</Avatar>
                      </ListItemAvatar>
                      <ListItemText
                        primary={
                          <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center' }}>
                            <Typography variant="body2" sx={{ fontWeight: 600, flexGrow: 1, minWidth: 0 }} noWrap>{display}</Typography>
                            {f.isPinned && <PushPin sx={{ fontSize: 13, color: active ? 'inherit' : 'primary.main', opacity: active ? 0.85 : 1 }} />}
                            {meta.starred && <Star sx={{ fontSize: 14, color: active ? 'inherit' : '#f5a623', opacity: active ? 0.9 : 1 }} />}
                          </Stack>
                        }
                        secondary={<Typography variant="caption" component="span" color={active ? 'inherit' : 'text.secondary'} sx={{ opacity: active ? 0.85 : 1 }} noWrap>{meta.group ? `${meta.group} · ` : ''}{f.friendUserID}</Typography>}
                      />
                      <Tooltip title={meta.starred ? '取消特别关注' : '特别关注'}>
                        <IconButton size="small" aria-label={meta.starred ? '取消特别关注' : '特别关注'} sx={{ color: active ? 'inherit' : undefined, p: 0.35 }} onClick={(e) => toggleStar(f, e)}>
                          {meta.starred ? <Star fontSize="small" sx={{ color: active ? 'inherit' : '#f5a623' }} /> : <StarBorder fontSize="small" />}
                        </IconButton>
                      </Tooltip>
                      <Tooltip title="发消息">
                        <IconButton size="small" aria-label="发消息" sx={{ color: active ? 'inherit' : undefined, p: 0.35 }} onClick={(e) => { e.stopPropagation(); openChat({ type: 'friend', id: f.friendUserID }); }}>
                          <ChatBubbleOutlined fontSize="small" />
                        </IconButton>
                      </Tooltip>
                    </ListItemButton>
                  );
                })}
              </Box>
            ))}
          </Box>
        )}

        <Divider sx={{ my: 0.5 }} />
        <ListItemButton data-testid="contacts-entry-self" selected={selection?.type === 'self'} onClick={() => select({ type: 'self' })} sx={itemSx(selection?.type === 'self')}>
          <ListItemAvatar sx={{ minWidth: 44 }}>
            <Avatar src={me.faceURL} sx={{ width: 36, height: 36, ...(selection?.type === 'self' ? { bgcolor: 'primary.contrastText', color: 'primary.main' } : {}) }}>{me.nickname?.slice(0, 1) || <PersonOutlined fontSize="small" />}</Avatar>
          </ListItemAvatar>
          <ListItemText primary="我" secondary={me.nickname || me.userID} />
          <ChevronRight sx={{ fontSize: 18, color: selection?.type === 'self' ? 'inherit' : 'text.disabled' }} />
        </ListItemButton>
      </List>

      {friendsOpen && !keyword && sections.filter((s) => s.letter !== '置顶').length >= 4 && (
        <Box
          data-testid="contacts-index"
          sx={{ position: 'absolute', right: 2, top: 212, bottom: 76, display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 0.05, userSelect: 'none' }}
        >
          {sections.map((s) => s.letter).filter((l) => l !== '置顶').map((letter) => (
            <Box
              key={letter}
              component="button"
              type="button"
              aria-label={`跳到字母 ${letter}`}
              onClick={() => jumpTo(letter)}
              sx={{ border: 0, bgcolor: 'transparent', cursor: 'pointer', fontSize: 9.5, lineHeight: 1.3, px: 0.45, color: 'text.disabled', '&:hover': { color: 'primary.main', fontWeight: 700 } }}
            >
              {letter}
            </Box>
          ))}
        </Box>
      )}
    </Box>
  );

  return (
    <Box sx={{ height: { xs: 'calc(100dvh - 56px)', md: '100vh' }, display: 'flex', minHeight: 0 }}>
      {listColumn}
      <Box
        data-testid="contacts-detail"
        sx={{
          flex: '1 1 auto', minWidth: 0, minHeight: 0, display: compact && !selection ? 'none' : 'flex', flexDirection: 'column',
          bgcolor: 'background.default',
        }}
      >
        {selection ? (
          <ContactDetail
            key={selection.type === 'self' ? 'self' : `${selection.type}-${selection.id}`}
            selection={selection}
            compact={compact}
            onBack={clearSelection}
            onOpenChat={openChat}
            onOpenProfile={() => navigate('/app/profile')}
            onDeleted={clearSelection}
          />
        ) : (
          <Box sx={{ flexGrow: 1, display: 'grid', placeItems: 'center' }}>
            <Box sx={{ textAlign: 'center', px: 2 }}>
              <Typography variant="h6" sx={{ fontWeight: 700 }}>选择好友或群组查看资料</Typography>
              <Typography color="text.secondary" sx={{ mt: 1 }}>左侧选择联系人，可查看资料、发消息、通话，或管理群成员</Typography>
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

      <Dialog open={searchOpen} onClose={() => setSearchOpen(false)} fullWidth maxWidth="xs">
        <DialogTitle>添加朋友</DialogTitle>
        <DialogContent>
          <Stack direction="row" spacing={1} sx={{ mt: 1 }}>
            <TextField fullWidth size="small" label="用户名或用户 ID" value={searchID} onChange={(e) => { setSearchID(e.target.value); setSearchError(''); setSearchOk(''); }} onKeyDown={(e) => { if (e.key === 'Enter' && searchID.trim()) void doSearch(); }} />
            <Button variant="outlined" onClick={() => void doSearch()} disabled={busy || !searchID.trim()} startIcon={<Search />}>查询</Button>
          </Stack>
          {searchError && <Alert severity="error" sx={{ mt: 2 }}>{searchError}</Alert>}
          {searchOk && <Alert severity="success" sx={{ mt: 2 }}>{searchOk}</Alert>}
          {searchResult && (
            <Box sx={{ mt: 2, p: 2, border: '1px solid', borderColor: 'divider', borderRadius: 2, display: 'flex', gap: 1.5, alignItems: 'center' }}>
              <Avatar src={searchResult.faceURL}>{searchResult.nickname.slice(0, 1)}</Avatar>
              <Box>
                <Typography sx={{ fontWeight: 600 }}>{searchResult.nickname}</Typography>
                <Typography variant="caption" color="text.secondary">
                  {searchResult.userName ? `@${searchResult.userName}` : '未设置用户名'}
                </Typography>
              </Box>
            </Box>
          )}
        </DialogContent>
        <DialogActions><Button onClick={() => setSearchOpen(false)}>取消</Button><Button variant="contained" disabled={!searchResult || busy} onClick={() => void addFriend()}>发送好友申请</Button></DialogActions>
      </Dialog>

      <Dialog open={createOpen} onClose={() => { if (!busy) setCreateOpen(false); }} fullWidth maxWidth="sm"
        slotProps={{ paper: { sx: compact ? { maxHeight: '92vh' } : { maxHeight: '88vh' } } }}
      >
        <DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          发起群聊
          {createSelected.length > 0 && <Chip size="small" color="primary" label={`已选 ${createSelected.length} 人`} />}
          <Box sx={{ flexGrow: 1 }} />
          <IconButton size="small" aria-label="关闭发起群聊" disabled={busy} onClick={() => setCreateOpen(false)}><Close fontSize="small" /></IconButton>
        </DialogTitle>
        <DialogContent dividers>
          <Stack spacing={2}>
            <Typography variant="body2" color="text.secondary">勾选好友即可多选建群；也可以输入完整用户 ID 搜索并邀请非好友。</Typography>
            <MemberPicker
              friends={pickerFriends.data ?? []}
              loading={pickerFriends.isLoading}
              loadError={pickerFriends.isError ? (pickerFriends.error instanceof Error ? pickerFriends.error.message : '好友列表加载失败') : ''}
              selected={createSelected}
              onChange={setCreateSelected}
              selfID={me.userID}
              inputLabel="搜索好友或输入用户 ID"
              emptyHint="暂无好友，可输入用户 ID 搜索邀请"
            />
            <TextField size="small" label="群名称（可选）" value={createName} onChange={(e) => setCreateName(e.target.value)}
              placeholder={autoGroupName ? `默认：${autoGroupName}` : '留空将自动使用成员昵称'}
              helperText={createSelected.length > 0 ? `留空将自动使用“${autoGroupName || '群聊'}”作为群名称` : '留空将自动使用所选成员昵称作为群名称'} />
            {createError && <Alert severity="error" onClose={() => setCreateError('')}>{createError}</Alert>}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setCreateOpen(false)} disabled={busy}>取消</Button>
          <Button variant="contained" disabled={busy || createSelected.length === 0} onClick={() => void createGroup()}>
            {busy ? <CircularProgress size={18} color="inherit" /> : `创建群聊${createSelected.length > 0 ? `（${createSelected.length}）` : ''}`}
          </Button>
        </DialogActions>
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
