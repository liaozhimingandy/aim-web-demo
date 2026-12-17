import { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert, Avatar, Box, Button, Chip, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, Divider, IconButton, InputAdornment,
  List, ListItem, ListItemAvatar, ListItemButton, ListItemText, Stack, TextField, Tooltip, Typography,
} from '@mui/material';
import { GroupAdd, Logout, Search, DeleteForeverOutlined, PersonRemoveOutlined, PersonAddOutlined, ShieldOutlined, Close, SwapHorizOutlined } from '@mui/icons-material';
import { useNavigate } from 'react-router-dom';
import { aimClient } from '../../services/aim/client';
import { useAuthStore } from '../../stores/auth';
import { groupConversationID } from '../../utils/conversation';
import type { GroupInfo, GroupMember } from '../../types/aim';

export function GroupsPage() {
  const me = useAuthStore((s) => s.user)!;
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({ name: '', members: '' });
  const [detailID, setDetailID] = useState('');
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [actionOk, setActionOk] = useState('');
  const [busy, setBusy] = useState(false);
  const [memberFilter, setMemberFilter] = useState('');
  const [edit, setEdit] = useState({ groupName: '', faceURL: '', notification: '', introduction: '' });
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteIDs, setInviteIDs] = useState('');
  const [confirm, setConfirm] = useState<{ type: 'quit' | 'dismiss' | 'kick'; member?: GroupMember } | null>(null);
  const [transferTarget, setTransferTarget] = useState<GroupMember | null>(null);
  const groups = useQuery({ queryKey: ['groups'], queryFn: () => aimClient.getJoinedGroups() });
  const friends = useQuery({ queryKey: ['friends'], queryFn: () => aimClient.getFriends(), enabled: inviteOpen });
  const detail = (groups.data ?? []).find((g) => g.groupID === detailID) ?? null;
  const groupDetailQuery = useQuery({ queryKey: ['group-detail', detailID], queryFn: () => aimClient.getGroupsInfo([detailID]).then((r) => r[0]), enabled: Boolean(detailID) });
  const liveDetail = groupDetailQuery.data ?? detail;
  const members = useQuery({ queryKey: ['group-members', detailID], queryFn: () => detailID ? aimClient.getGroupMembers(detailID) : Promise.resolve([]), enabled: Boolean(detailID) });

  useEffect(() => {
    if (!liveDetail) return;
    setEdit({ groupName: liveDetail.groupName || '', faceURL: liveDetail.faceURL || '', notification: liveDetail.notification || '', introduction: liveDetail.introduction || '' });
    setActionError(''); setActionOk(''); setMemberFilter('');
  }, [liveDetail?.groupID]);

  const myRole = (members.data ?? []).find((m) => m.userID === me.userID)?.roleLevel ?? (liveDetail?.ownerUserID === me.userID ? 100 : 0);
  const isOwner = myRole === 100 || liveDetail?.ownerUserID === me.userID;
  const canManage = isOwner || myRole === 60;

  const invalidate = async () => {
    await qc.invalidateQueries({ queryKey: ['groups'] });
    await qc.invalidateQueries({ queryKey: ['group-detail', detailID] });
    await qc.invalidateQueries({ queryKey: ['group-members', detailID] });
  };

  const run = async (fn: () => Promise<void>, okMessage: string, afterSuccess?: () => Promise<void>) => {
    setBusy(true); setActionError(''); setActionOk('');
    try { await fn(); setActionOk(okMessage); if (afterSuccess) await afterSuccess(); else await invalidate(); }
    catch (e) { setActionError(e instanceof Error ? e.message : '操作失败'); }
    finally { setBusy(false); }
  };

  const create = async () => {
    if (!form.name.trim()) return; setBusy(true); setError('');
    try {
      const ids = form.members.split(/[，,\s]+/).map((s) => s.trim()).filter(Boolean);
      const group = await aimClient.createGroup(form.name.trim(), ids);
      setCreateOpen(false); setForm({ name: '', members: '' }); void qc.invalidateQueries({ queryKey: ['groups'] });
      if (group.groupID) openChat(group.groupID);
    } catch (e) { setError(e instanceof Error ? e.message : '创建群组失败'); } finally { setBusy(false); }
  };
  const openChat = (groupID: string) => navigate(`/app/conversations?c=${groupConversationID(groupID)}`);
  const quit = async () => {
    if (!detailID) return;
    setBusy(true);
    try { await aimClient.quitGroup(detailID); setDetailID(''); void qc.invalidateQueries({ queryKey: ['groups'] }); }
    catch (e) { setActionError(e instanceof Error ? e.message : '退出失败'); } finally { setBusy(false); }
  };
  const dismiss = async () => {
    if (!detailID) return;
    await run(async () => { await aimClient.dismissGroup(detailID); setDetailID(''); }, '群聊已解散');
  };
  const saveInfo = async () => {
    if (!detailID) return;
    if (!edit.groupName.trim()) { setActionError('群名称不能为空'); return; }
    await run(async () => {
      await aimClient.updateGroup(detailID, { groupName: edit.groupName.trim(), faceURL: edit.faceURL.trim(), notification: edit.notification, introduction: edit.introduction });
    }, '群资料已保存');
  };
  const invite = async () => {
    const ids = inviteIDs.split(/[，,\s]+/).map((s) => s.trim()).filter(Boolean);
    if (!detailID || ids.length === 0) { setActionError('请输入要邀请的用户 ID'); return; }
    await run(async () => { await aimClient.inviteGroupMembers(detailID, ids); setInviteOpen(false); setInviteIDs(''); }, `已邀请 ${ids.length} 位成员`);
  };
  const kick = async (m: GroupMember) => {
    if (!detailID) return;
    await run(async () => { await aimClient.kickGroupMember(detailID, m.userID); }, '成员已移出');
  };

  const runConfirm = async () => {
    const action = confirm;
    setConfirm(null);
    if (!action) return;
    if (action.type === 'dismiss') await dismiss();
    else if (action.type === 'quit') await quit();
    else if (action.type === 'kick' && action.member) await kick(action.member);
  };
  const setRole = async (m: GroupMember, roleLevel: number) => {
    if (!detailID) return;
    await run(async () => { await aimClient.setGroupMemberRole(detailID, m.userID, roleLevel); }, roleLevel === 60 ? '已设为管理员' : '已取消管理员');
  };
  const transferOwner = async () => {
    const target = transferTarget;
    setTransferTarget(null);
    if (!detailID || !target) return;
    await run(async () => {
      await aimClient.transferGroupOwner(detailID, target.userID);
    }, `群主已转让给 ${target.nickname || target.userID}`, async () => {
      // 转让后服务端群信息缓存可能尚未过期，直接同步本地缓存里的群主/角色，
      // 并只重新拉取成员列表（成员缓存会随转让即时失效），避免旧群信息把界面刷回“我是群主”。
      qc.setQueryData<GroupInfo[]>(['groups'], (prev) => prev?.map((g) => (
        g.groupID === detailID ? { ...g, ownerUserID: target.userID } : g
      )));
      qc.setQueryData<GroupInfo | undefined>(['group-detail', detailID], (prev) => (
        prev ? { ...prev, ownerUserID: target.userID } : prev
      ));
      qc.setQueryData<GroupMember[]>(['group-members', detailID], (prev) => prev?.map((m) => (
        m.userID === target.userID ? { ...m, roleLevel: 100 } : (m.userID === me.userID ? { ...m, roleLevel: 0 } : m)
      )));
      await qc.invalidateQueries({ queryKey: ['group-members', detailID] });
    });
  };

  const filteredMembers = useMemo(() => {
    const q = memberFilter.trim().toLowerCase();
    return (members.data ?? []).filter((m) => !q || `${m.nickname || ''} ${m.userID}`.toLowerCase().includes(q))
      .sort((a, b) => (b.roleLevel ?? 0) - (a.roleLevel ?? 0));
  }, [members.data, memberFilter]);

  return (
    <Box sx={{ minHeight: { xs: 'calc(100dvh - 56px)', md: '100vh' } }}>
      <Box sx={{ p: 2, borderBottom: '1px solid', borderColor: 'divider', display: 'flex', alignItems: 'center', gap: 1 }}>
        <Typography variant="h6" style={{ fontWeight: 700 }} sx={{ flexGrow: 1 }}>群组</Typography>
        <Button variant="contained" startIcon={<GroupAdd />} onClick={() => setCreateOpen(true)}>创建群组</Button>
      </Box>
      {groups.isError && <Alert severity="error" sx={{ m: 2 }}>{groups.error instanceof Error ? groups.error.message : '群组加载失败'}</Alert>}
      <Box sx={{ maxWidth: 820, mx: 'auto', p: 2 }}>
        {groups.isLoading ? <Box sx={{ textAlign: 'center', py: 6 }}><CircularProgress /></Box> : (
          <List>
            {(groups.data ?? []).map((g) => (
              <ListItem key={g.groupID} disablePadding sx={{ borderRadius: 2, mb: 0.5, border: '1px solid', borderColor: 'divider', pr: 1 }}>
                <ListItemButton onClick={() => setDetailID(g.groupID)} sx={{ borderRadius: 2 }}>
                  <ListItemAvatar><Avatar src={g.faceURL}>{g.groupName?.slice(0, 1) || 'G'}</Avatar></ListItemAvatar>
                  <ListItemText primary={g.groupName || g.groupID} secondary={`${g.groupID} · ${g.memberCount || 0} 位成员${g.ownerUserID === me.userID ? ' · 我是群主' : ''}`} />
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
        <DialogActions><Button onClick={() => setCreateOpen(false)}>取消</Button><Button variant="contained" disabled={busy || !form.name.trim()} onClick={() => void create()}>创建</Button></DialogActions>
      </Dialog>

      <Dialog open={Boolean(detailID)} onClose={() => setDetailID('')} fullWidth maxWidth="md" slotProps={{ paper: { sx: { maxHeight: '88vh' } } }}>
        <DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          群组详情
          {isOwner && <Chip size="small" label="我是群主" color="primary" />}
          {!isOwner && myRole === 60 && <Chip size="small" label="我是管理员" />}
          <Box sx={{ flexGrow: 1 }} />
          <IconButton size="small" onClick={() => setDetailID('')}><Close fontSize="small" /></IconButton>
        </DialogTitle>
        <DialogContent dividers>
          {liveDetail && (
            <Box sx={{ display: 'grid', gap: 2.5, gridTemplateColumns: { xs: '1fr', md: 'minmax(0, 1.05fr) minmax(0, 0.95fr)' } }}>
              <Stack spacing={1.5}>
                <Stack direction="row" spacing={2} sx={{ alignItems: 'center' }}>
                  <Avatar src={liveDetail.faceURL} sx={{ width: 60, height: 60, fontSize: 22 }}>{liveDetail.groupName?.slice(0, 1) || 'G'}</Avatar>
                  <Box sx={{ minWidth: 0 }}>
                    <Typography variant="h6" noWrap>{liveDetail.groupName || liveDetail.groupID}</Typography>
                    <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>{liveDetail.groupID}</Typography>
                    <Typography variant="caption" color="text.secondary">群主 {liveDetail.ownerUserID === me.userID ? '（我）' : liveDetail.ownerUserID} · {members.data?.length ?? liveDetail.memberCount ?? 0} 人</Typography>
                  </Box>
                </Stack>
                {actionError && <Alert severity="error" onClose={() => setActionError('')}>{actionError}</Alert>}
                {actionOk && <Alert severity="success" onClose={() => setActionOk('')}>{actionOk}</Alert>}
                <Divider />
                {canManage ? (
                  <>
                    <Typography variant="subtitle2">编辑群资料（群主 / 管理员）</Typography>
                    <TextField size="small" label="群名称" value={edit.groupName} onChange={(e) => setEdit({ ...edit, groupName: e.target.value })} />
                    <TextField size="small" label="群头像 URL" value={edit.faceURL} onChange={(e) => setEdit({ ...edit, faceURL: e.target.value })} />
                    <TextField size="small" label="群公告" value={edit.notification} onChange={(e) => setEdit({ ...edit, notification: e.target.value })} multiline minRows={2} maxRows={5} />
                    <TextField size="small" label="群简介" value={edit.introduction} onChange={(e) => setEdit({ ...edit, introduction: e.target.value })} multiline minRows={2} maxRows={4} />
                    <Box><Button variant="contained" disabled={busy} onClick={() => void saveInfo()}>保存群资料</Button></Box>
                  </>
                ) : (
                  <>
                    <Typography variant="subtitle2">群公告</Typography>
                    <Typography variant="body2" color={liveDetail.notification ? 'text.primary' : 'text.secondary'} sx={{ whiteSpace: 'pre-wrap', p: 1.5, borderRadius: 1.5, bgcolor: 'action.hover' }}>{liveDetail.notification || '暂无群公告'}</Typography>
                    <Typography variant="subtitle2">群简介</Typography>
                    <Typography variant="body2" color={liveDetail.introduction ? 'text.primary' : 'text.secondary'} sx={{ whiteSpace: 'pre-wrap' }}>{liveDetail.introduction || '暂无群简介'}</Typography>
                    <Typography variant="caption" color="text.disabled">仅群主和管理员可以修改群资料与成员。</Typography>
                  </>
                )}
              </Stack>
              <Stack spacing={1} sx={{ minHeight: 0 }}>
                <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                  <Typography variant="subtitle2" sx={{ flexGrow: 1 }}>群成员 {members.data?.length ?? ''}</Typography>
                  {canManage && <Button size="small" variant="outlined" startIcon={<PersonAddOutlined />} onClick={() => setInviteOpen(true)}>邀请成员</Button>}
                </Stack>
                <TextField size="small" placeholder="搜索群成员" value={memberFilter} onChange={(e) => setMemberFilter(e.target.value)}
                  slotProps={{ input: { startAdornment: <InputAdornment position="start"><Search fontSize="small" /></InputAdornment> } }} />
                <Box sx={{ overflowY: 'auto', border: '1px solid', borderColor: 'divider', borderRadius: 1.5, maxHeight: 460 }}>
                  {members.isLoading && <Box sx={{ p: 3, textAlign: 'center' }}><CircularProgress size={22} /></Box>}
                  {!members.isLoading && filteredMembers.length === 0 && <Typography variant="body2" color="text.secondary" sx={{ p: 3, textAlign: 'center' }}>没有匹配的成员</Typography>}
                  {filteredMembers.map((m) => {
                    const isMe = m.userID === me.userID;
                    const isMemberOwner = m.roleLevel === 100 || m.userID === liveDetail.ownerUserID;
                    const isAdmin = m.roleLevel === 60;
                    return (
                      <Stack key={m.userID} direction="row" spacing={1} sx={{ alignItems: 'center',  px: 1.25, py: 0.85, borderBottom: '1px solid', borderColor: 'divider' }} >
                        <Avatar src={m.faceURL} sx={{ width: 32, height: 32, fontSize: 13 }}>{String(m.nickname || m.userID).slice(0, 1)}</Avatar>
                        <Box sx={{ minWidth: 0, flexGrow: 1 }}>
                          <Typography variant="body2" noWrap>{m.nickname || m.userID}{isMe ? '（我）' : ''}</Typography>
                          <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block' }}>{m.userID}</Typography>
                        </Box>
                        {isMemberOwner && <Chip size="small" label="群主" color="primary" variant="outlined" />}
                        {isAdmin && <Chip size="small" label="管理员" variant="outlined" />}
                        {isOwner && !isMemberOwner && !isMe && (
                          <Tooltip title="转让群主">
                            <span><IconButton aria-label="转让群主" size="small" color="warning" disabled={busy} onClick={() => setTransferTarget(m)}><SwapHorizOutlined fontSize="small" /></IconButton></span>
                          </Tooltip>
                        )}
                        {isOwner && !isMemberOwner && (
                          <Tooltip title={isAdmin ? '取消管理员' : '设为管理员'}>
                            <span><IconButton size="small" disabled={busy} onClick={() => void setRole(m, isAdmin ? 20 : 60)}><ShieldOutlined fontSize="small" /></IconButton></span>
                          </Tooltip>
                        )}
                        {canManage && !isMemberOwner && !isMe && (
                          <Tooltip title="移出群聊"><span><IconButton aria-label="移出群聊" size="small" color="error" disabled={busy} onClick={() => setConfirm({ type: 'kick', member: m })}><PersonRemoveOutlined fontSize="small" /></IconButton></span></Tooltip>
                        )}
                      </Stack>
                    );
                  })}
                </Box>
              </Stack>
            </Box>
          )}
        </DialogContent>
        <DialogActions>
          {isOwner
            ? <Button color="error" startIcon={<DeleteForeverOutlined />} disabled={busy} onClick={() => setConfirm({ type: 'dismiss' })}>解散群聊</Button>
            : <Button color="error" startIcon={<Logout />} disabled={busy} onClick={() => setConfirm({ type: 'quit' })}>退出群组</Button>}
          <Box sx={{ flexGrow: 1 }} />
          <Button onClick={() => setDetailID('')}>关闭</Button>
          <Button variant="contained" onClick={() => { if (liveDetail) openChat(liveDetail.groupID); }}>进入群聊</Button>
        </DialogActions>
      </Dialog>

      <Dialog open={inviteOpen} onClose={() => setInviteOpen(false)} fullWidth maxWidth="xs">
        <DialogTitle>邀请成员入群</DialogTitle>
        <DialogContent>
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1 }}>可直接输入用户 ID（逗号或空格分隔），也可点击下方好友快速添加：</Typography>
          <TextField size="small" fullWidth label="用户 ID" value={inviteIDs} onChange={(e) => setInviteIDs(e.target.value)} placeholder="u_xxx, u_yyy" />
          {friends.isLoading && <Box sx={{ py: 2, textAlign: 'center' }}><CircularProgress size={20} /></Box>}
          <List dense sx={{ maxHeight: 240, overflowY: 'auto', mt: 1 }}>
            {(friends.data ?? []).filter((f) => !(members.data ?? []).some((m) => m.userID === f.friendUserID)).map((f) => {
              const name = f.remark || f.friendNickname || f.friendUserID;
              const selected = inviteIDs.split(/[，,\s]+/).includes(f.friendUserID);
              return (
                <ListItemButton key={f.friendUserID} selected={selected} sx={{ borderRadius: 1.5 }} onClick={() => {
                  const ids = inviteIDs.split(/[，,\s]+/).map((s) => s.trim()).filter(Boolean);
                  setInviteIDs(selected ? ids.filter((id) => id !== f.friendUserID).join(', ') : [...ids, f.friendUserID].join(', '));
                }}>
                  <ListItemAvatar><Avatar src={f.friendFaceURL} sx={{ width: 30, height: 30, fontSize: 12 }}>{name.slice(0, 1)}</Avatar></ListItemAvatar>
                  <ListItemText primary={name} secondary={f.friendUserID} />
                </ListItemButton>
              );
            })}
          </List>
        </DialogContent>
        <DialogActions><Button onClick={() => setInviteOpen(false)}>取消</Button><Button variant="contained" disabled={busy || !inviteIDs.trim()} onClick={() => void invite()}>发送邀请</Button></DialogActions>
      </Dialog>

      <Dialog open={Boolean(transferTarget)} onClose={() => { if (!busy) setTransferTarget(null); }} fullWidth maxWidth="xs">
        <DialogTitle>转让群主</DialogTitle>
        <DialogContent dividers>
          <Typography variant="body2">
            确定将群主转让给 <strong>{transferTarget?.nickname || transferTarget?.userID}</strong>？
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
            转让后你将不再是群主，管理权限立即变更，此操作不可撤销。
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setTransferTarget(null)} disabled={busy}>取消</Button>
          <Button variant="contained" color="warning" disabled={busy} onClick={() => void transferOwner()}>确认转让</Button>
        </DialogActions>
      </Dialog>

      <Dialog open={Boolean(confirm)} onClose={() => setConfirm(null)} fullWidth maxWidth="xs">
        <DialogTitle>
          {confirm?.type === 'dismiss' ? '解散群聊' : confirm?.type === 'quit' ? '退出群组' : '移出成员'}
        </DialogTitle>
        <DialogContent dividers>
          <Typography variant="body2">
            {confirm?.type === 'dismiss' ? '解散后所有成员将被移出群聊，且不可恢复。确定解散该群聊？'
              : confirm?.type === 'quit' ? '退出后将不再接收该群消息，需要重新被邀请才能加入。确定退出群组？'
                : `确定将 ${confirm?.member?.nickname || confirm?.member?.userID || '该成员'} 移出群聊？`}
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirm(null)}>取消</Button>
          <Button variant="contained" color="error" disabled={busy} onClick={() => void runConfirm()}>
            {confirm?.type === 'dismiss' ? '确认解散' : confirm?.type === 'quit' ? '确认退出' : '确认移出'}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}



