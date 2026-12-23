import { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert, Avatar, Box, Button, Chip, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, Divider,
  IconButton, InputAdornment, Stack, TextField, Tooltip, Typography,
} from '@mui/material';
import {
  ArrowBack, BlockOutlined, ChatBubbleOutlined, Close, DeleteForeverOutlined, DeleteOutlined, EditOutlined, Logout,
  PersonAddOutlined, PersonRemoveOutlined, PhoneOutlined, PushPin, PushPinOutlined, Search, ShieldOutlined,
  Star, StarBorder, SwapHorizOutlined, VideocamOutlined,
} from '@mui/icons-material';
import { aimClient } from '../../services/aim/client';
import { useAuthStore } from '../../stores/auth';
import { useCall } from '../calls/CallProvider';
import { CallType } from '../../services/rtc/client';
import { loadFriendMeta, saveFriendMeta, type FriendMeta } from '../../utils/friendMeta';
import { MemberPicker, type PickerUser } from '../groups/MemberPicker';
import type { Friend, GroupMember } from '../../types/aim';

export type ContactSelection =
  | { type: 'friend'; id: string }
  | { type: 'group'; id: string }
  | { type: 'self' };

interface Props {
  selection: ContactSelection;
  /** 移动端显示返回按钮，桌面端显示关闭按钮 */
  compact?: boolean;
  onBack: () => void;
  onOpenChat: (target: { type: 'friend' | 'group'; id: string }) => void;
  onOpenProfile: () => void;
  onDeleted: () => void;
}

export function ContactDetail({ selection, compact, onBack, onOpenChat, onOpenProfile, onDeleted }: Props) {
  if (selection.type === 'self') {
    return <SelfDetail compact={compact} onBack={onBack} onOpenProfile={onOpenProfile} />;
  }
  if (selection.type === 'group') {
    return <GroupDetail groupID={selection.id} compact={compact} onBack={onBack} onOpenChat={onOpenChat} onDeleted={onDeleted} />;
  }
  return <FriendDetail friendUserID={selection.id} compact={compact} onBack={onBack} onOpenChat={onOpenChat} onDeleted={onDeleted} />;
}

function DetailHeader({ title, compact, onBack, children }: { title: string; compact?: boolean; onBack: () => void; children?: React.ReactNode }) {
  return (
    <Stack direction="row" spacing={1} sx={{ alignItems: 'center', px: 2, py: 1.25, borderBottom: '1px solid', borderColor: 'divider', flexShrink: 0 }}>
      {compact
        ? <IconButton size="small" aria-label="返回通讯录" onClick={onBack}><ArrowBack fontSize="small" /></IconButton>
        : <Typography sx={{ fontWeight: 700, flexGrow: 1 }} noWrap>{title}</Typography>}
      {compact && <Typography sx={{ fontWeight: 700, flexGrow: 1 }} noWrap>{title}</Typography>}
      {children}
      {!compact && <IconButton size="small" aria-label="关闭资料" onClick={onBack}><Close fontSize="small" /></IconButton>}
    </Stack>
  );
}

function SelfDetail({ compact, onBack, onOpenProfile }: { compact?: boolean; onBack: () => void; onOpenProfile: () => void }) {
  const me = useAuthStore((s) => s.user)!;
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      <DetailHeader title="我的资料" compact={compact} onBack={onBack} />
      <Box sx={{ flexGrow: 1, overflowY: 'auto' }}>
        <Box sx={{ p: { xs: 2, md: 2.5 }, maxWidth: 860 }}>
        <Stack direction="row" spacing={2} sx={{ alignItems: 'center' }}>
          <Avatar src={me.faceURL} sx={{ width: 72, height: 72, fontSize: 26 }}>{me.nickname?.slice(0, 1)}</Avatar>
          <Box sx={{ minWidth: 0 }}>
            <Typography variant="h6" noWrap>{me.nickname || me.userID}</Typography>
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>AIM ID：{me.userID}</Typography>
          </Box>
        </Stack>
        <Divider sx={{ my: 2.5 }} />
        <Typography variant="body2" color="text.secondary">这里展示的是你自己的通讯录身份。修改昵称、头像等资料请前往个人资料页。</Typography>
        <Button sx={{ mt: 2 }} variant="contained" startIcon={<EditOutlined />} onClick={onOpenProfile}>编辑个人资料</Button>
        </Box>
      </Box>
    </Box>
  );
}

function FriendDetail({ friendUserID, compact, onBack, onOpenChat, onDeleted }: {
  friendUserID: string;
  compact?: boolean;
  onBack: () => void;
  onOpenChat: (target: { type: 'friend' | 'group'; id: string }) => void;
  onDeleted: () => void;
}) {
  const me = useAuthStore((s) => s.user)!;
  const qc = useQueryClient();
  const callApi = useCall();
  const friends = useQuery({ queryKey: ['friends'], queryFn: () => aimClient.getFriends() });
  const friend: Friend | undefined = (friends.data ?? []).find((f) => f.friendUserID === friendUserID);
  const [metaMap, setMetaMap] = useState<Record<string, FriendMeta>>(() => loadFriendMeta(me.userID));
  const meta = metaMap[friendUserID] ?? {};
  const [remarkDraft, setRemarkDraft] = useState('');
  const [groupDraft, setGroupDraft] = useState('');
  const [tagsDraft, setTagsDraft] = useState('');
  const [noteDraft, setNoteDraft] = useState('');
  const [error, setError] = useState('');
  const [ok, setOk] = useState('');
  const [busy, setBusy] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState(false);
  const [blockConfirm, setBlockConfirm] = useState(false);

  useEffect(() => {
    setRemarkDraft(friend?.remark || '');
    const local = loadFriendMeta(me.userID)[friendUserID] ?? {};
    setMetaMap(loadFriendMeta(me.userID));
    setGroupDraft(local.group || '');
    setTagsDraft((local.tags || []).join(', '));
    setNoteDraft(local.note || '');
    setError(''); setOk(''); setDeleteConfirm(false); setBlockConfirm(false);
  }, [friendUserID, friend?.remark, me.userID]);

  // 好友资料变化由事件回调刷新，详情页保持与列表一致
  useEffect(() => {
    const off = aimClient.subscribeEvents('friend', (event) => {
      if (event.type === 'friendInfoChanged' || event.type === 'friendDeleted' || event.type === 'friendAdded') {
        void qc.invalidateQueries({ queryKey: ['friends'] });
      }
    });
    return () => { off(); };
  }, [qc]);

  const display = friend?.remark || friend?.friendNickname || friendUserID;
  const updateMeta = (patch: FriendMeta) => setMetaMap(saveFriendMeta(me.userID, friendUserID, patch));

  const run = async (fn: () => Promise<void>, done: string) => {
    setBusy(true); setError(''); setOk('');
    try { await fn(); setOk(done); }
    catch (e) { setError(e instanceof Error ? e.message : '操作失败'); }
    finally { setBusy(false); }
  };

  const saveRemark = async (clear = false) => {
    const next = clear ? '' : remarkDraft.trim();
    if (next.length > 32) { setError('备注名最多 32 个字符'); return; }
    await run(async () => {
      await aimClient.updateFriendRemark(friendUserID, next);
      setRemarkDraft(next);
      await qc.invalidateQueries({ queryKey: ['friends'] });
      await qc.invalidateQueries({ queryKey: ['conversations'] });
    }, clear || !next ? '已清空备注' : '备注已保存');
  };

  const togglePin = async () => {
    if (!friend) return;
    const next = !friend.isPinned;
    await run(async () => {
      await aimClient.updateFriendProfile(friendUserID, { isPinned: next });
      await qc.invalidateQueries({ queryKey: ['friends'] });
    }, next ? '已置顶好友（服务端已保存）' : '已取消置顶');
  };

  const saveLocalMeta = () => {
    updateMeta({
      group: groupDraft.trim() || undefined,
      tags: tagsDraft.split(/[,，]/).map((t) => t.trim()).filter(Boolean).slice(0, 8),
      note: noteDraft.trim() || undefined,
    });
    setOk('本地分组、标签和说明已保存（仅当前浏览器生效）');
  };

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }} data-testid="contact-detail-friend" data-contact-id={friendUserID}>
      <DetailHeader title="好友资料" compact={compact} onBack={onBack}>
        <Tooltip title={friend?.isPinned ? '取消置顶（服务端）' : '置顶好友（服务端同步）'}>
          <span><IconButton size="small" aria-label={friend?.isPinned ? '取消置顶' : '置顶好友'} disabled={busy || !friend} onClick={() => void togglePin()}>{friend?.isPinned ? <PushPin color="primary" /> : <PushPinOutlined />}</IconButton></span>
        </Tooltip>
        <Tooltip title={meta.starred ? '取消特别关注' : '特别关注'}>
          <IconButton size="small" aria-label="特别关注" onClick={() => updateMeta({ starred: !meta.starred })}>{meta.starred ? <Star sx={{ color: '#f5a623' }} /> : <StarBorder />}</IconButton>
        </Tooltip>
      </DetailHeader>
      <Box sx={{ flexGrow: 1, overflowY: 'auto' }}>
        <Box sx={{ p: { xs: 2, md: 2.5 }, maxWidth: 860 }}>
        {!friend && friends.isLoading && <Box sx={{ py: 6, textAlign: 'center' }}><CircularProgress size={24} /></Box>}
        {!friend && !friends.isLoading && <Alert severity="warning">该好友已不在通讯录中（可能已被删除）</Alert>}
        {friend && (
          <>
            <Stack direction="row" spacing={2} sx={{ alignItems: 'center', mb: 2 }}>
              <Avatar src={friend.friendFaceURL} sx={{ width: 64, height: 64, fontSize: 24 }}>{display.slice(0, 1)}</Avatar>
              <Box sx={{ minWidth: 0 }}>
                <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
                  <Typography sx={{ fontWeight: 700 }} noWrap>{display}</Typography>
                  {meta.starred && <Star sx={{ fontSize: 16, color: '#f5a623' }} />}
                  {meta.group && <Chip size="small" label={meta.group} sx={{ height: 18, fontSize: 10 }} />}
                </Stack>
                <Typography variant="body2" color="text.secondary" noWrap>原始昵称：{friend.friendNickname || '(未设置)'}</Typography>
                <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block' }}>AIM ID：{friend.friendUserID}</Typography>
              </Box>
            </Stack>
            {error && <Alert severity="error" sx={{ mb: 1.5 }} onClose={() => setError('')}>{error}</Alert>}
            {ok && <Alert severity="success" sx={{ mb: 1.5 }} onClose={() => setOk('')}>{ok}</Alert>}
            <Stack direction="row" spacing={1} sx={{ mb: 2, flexWrap: 'wrap', gap: 1 }}>
              <Button variant="contained" startIcon={<ChatBubbleOutlined />} onClick={() => onOpenChat({ type: 'friend', id: friend.friendUserID })}>发消息</Button>
              <Button variant="outlined" startIcon={<PhoneOutlined />} disabled={Boolean(callApi.call)} onClick={() => void callApi.startCall(friend.friendUserID, CallType.Audio)}>语音通话</Button>
              <Button variant="outlined" startIcon={<VideocamOutlined />} disabled={Boolean(callApi.call)} onClick={() => void callApi.startCall(friend.friendUserID, CallType.Video)}>视频通话</Button>
              <Button variant="outlined" color="error" startIcon={<BlockOutlined />} disabled={busy} onClick={() => setBlockConfirm(true)}>加入黑名单</Button>
              <Button variant="outlined" color="error" startIcon={<DeleteOutlined />} onClick={() => setDeleteConfirm(true)}>删除好友</Button>
            </Stack>
            <Typography variant="subtitle2" sx={{ mb: 1 }}>好友备注（服务端保存，仅自己可见，最多 32 字符，支持 Emoji）</Typography>
            <Stack direction="row" spacing={1}>
              <TextField size="small" fullWidth value={remarkDraft} onChange={(e) => setRemarkDraft(e.target.value)} placeholder="设置备注名" helperText={`${remarkDraft.trim().length}/32`} error={remarkDraft.trim().length > 32} />
              <Button variant="contained" startIcon={<EditOutlined />} sx={{ whiteSpace: 'nowrap', flexShrink: 0 }} disabled={busy || remarkDraft.trim().length > 32} onClick={() => void saveRemark(false)}>保存</Button>
              <Button color="inherit" disabled={busy || !friend.remark} onClick={() => void saveRemark(true)}>清空</Button>
            </Stack>
            <Divider sx={{ my: 2 }} />
            <Typography variant="subtitle2" sx={{ mb: 0.5 }}>本地分组 / 标签 / 说明 <Chip size="small" label="仅当前浏览器本地保存" variant="outlined" sx={{ ml: 0.5 }} /></Typography>
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1 }}>当前 AIM 服务端未提供好友分组/标签字段，以下数据不会同步到其它设备，也不会展示给对方。</Typography>
            <Stack spacing={1}>
              <TextField size="small" label="本地分组" slotProps={{ inputLabel: { shrink: true } }} value={groupDraft} onChange={(e) => setGroupDraft(e.target.value)} placeholder="例如：同事、家人" />
              <TextField size="small" label="标签（逗号分隔）" slotProps={{ inputLabel: { shrink: true } }} value={tagsDraft} onChange={(e) => setTagsDraft(e.target.value)} placeholder="例如：项目组, 羽毛球" />
              <TextField size="small" label="备注说明" slotProps={{ inputLabel: { shrink: true } }} value={noteDraft} onChange={(e) => setNoteDraft(e.target.value)} multiline maxRows={3} />
              <Box><Button variant="outlined" size="small" onClick={saveLocalMeta}>保存本地资料</Button></Box>
            </Stack>
          </>
        )}
        </Box>
      </Box>

      <Dialog open={blockConfirm} onClose={() => setBlockConfirm(false)} maxWidth="xs" fullWidth>
        <DialogTitle>加入黑名单？</DialogTitle>
        <DialogContent><Typography variant="body2">将 {display} 加入黑名单后，对方无法给你发消息或发起好友申请；可在「设置 → 隐私与安全 · 黑名单」中随时移出。</Typography></DialogContent>
        <DialogActions>
          <Button onClick={() => setBlockConfirm(false)}>取消</Button>
          <Button color="error" variant="contained" disabled={busy} onClick={() => { setBlockConfirm(false); void run(() => aimClient.addBlack(friendUserID), '已加入黑名单：对方无法再给你发消息或发起好友申请'); }}>确认拉黑</Button>
        </DialogActions>
      </Dialog>
      <Dialog open={deleteConfirm} onClose={() => setDeleteConfirm(false)} maxWidth="xs" fullWidth>
        <DialogTitle>删除好友？</DialogTitle>
        <DialogContent><Typography variant="body2">将删除与 {display} 的好友关系（不会自动清空历史消息，也不会通知对方）。</Typography></DialogContent>
        <DialogActions>
          <Button onClick={() => setDeleteConfirm(false)}>取消</Button>
          <Button color="error" variant="contained" disabled={busy} onClick={() => {
            setDeleteConfirm(false);
            void (async () => {
              setBusy(true); setError('');
              try {
                await aimClient.deleteFriend(friendUserID);
                await qc.invalidateQueries({ queryKey: ['friends'] });
                await qc.invalidateQueries({ queryKey: ['conversations'] });
                onDeleted();
              } catch (e) { setError(e instanceof Error ? e.message : '删除好友失败'); } finally { setBusy(false); }
            })();
          }}>确认删除</Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}

function GroupDetail({ groupID, compact, onBack, onOpenChat, onDeleted }: {
  groupID: string;
  compact?: boolean;
  onBack: () => void;
  onOpenChat: (target: { type: 'friend' | 'group'; id: string }) => void;
  onDeleted: () => void;
}) {
  const me = useAuthStore((s) => s.user)!;
  const qc = useQueryClient();
  const groups = useQuery({ queryKey: ['groups'], queryFn: () => aimClient.getJoinedGroups() });
  const summary = (groups.data ?? []).find((g) => g.groupID === groupID) ?? null;
  const detailQuery = useQuery({ queryKey: ['group-detail', groupID], queryFn: () => aimClient.getGroupsInfo([groupID]).then((r) => r[0] ?? null), enabled: Boolean(groupID) });
  const liveDetail = detailQuery.data ?? summary;
  const members = useQuery({ queryKey: ['group-members', groupID], queryFn: () => aimClient.getGroupMembers(groupID), enabled: Boolean(groupID) });

  const [edit, setEdit] = useState({ groupName: '', faceURL: '', notification: '', introduction: '' });
  const [error, setError] = useState('');
  const [ok, setOk] = useState('');
  const [busy, setBusy] = useState(false);
  const [memberFilter, setMemberFilter] = useState('');
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteSelected, setInviteSelected] = useState<PickerUser[]>([]);
  const [confirm, setConfirm] = useState<{ type: 'quit' | 'dismiss' | 'kick'; member?: GroupMember } | null>(null);
  const [transferTarget, setTransferTarget] = useState<GroupMember | null>(null);
  const friends = useQuery({ queryKey: ['friends'], queryFn: () => aimClient.getFriends(), enabled: inviteOpen });

  useEffect(() => {
    if (!liveDetail) return;
    setEdit({
      groupName: liveDetail.groupName || '',
      faceURL: liveDetail.faceURL || '',
      notification: liveDetail.notification || '',
      introduction: liveDetail.introduction || '',
    });
    setError(''); setOk(''); setMemberFilter('');
  }, [liveDetail?.groupID]);

  useEffect(() => {
    const off = aimClient.subscribeEvents('group', (event) => {
      if (event.groupID && event.groupID !== groupID) return;
      void qc.invalidateQueries({ queryKey: ['groups'] });
      void qc.invalidateQueries({ queryKey: ['group-detail', groupID] });
      void qc.invalidateQueries({ queryKey: ['group-members', groupID] });
    });
    return () => { off(); };
  }, [groupID, qc]);

  const myRole = (members.data ?? []).find((m) => m.userID === me.userID)?.roleLevel ?? (liveDetail?.ownerUserID === me.userID ? 100 : 0);
  const isOwner = myRole === 100 || liveDetail?.ownerUserID === me.userID;
  const canManage = isOwner || myRole === 60;
  const existingMemberIDs = useMemo(() => (members.data ?? []).map((m) => m.userID), [members.data]);
  const filteredMembers = useMemo(() => {
    const q = memberFilter.trim().toLowerCase();
    return (members.data ?? [])
      .filter((m) => !q || `${m.nickname || ''} ${m.userID}`.toLowerCase().includes(q))
      .sort((a, b) => (b.roleLevel ?? 0) - (a.roleLevel ?? 0));
  }, [members.data, memberFilter]);

  const invalidate = async () => {
    await qc.invalidateQueries({ queryKey: ['groups'] });
    await qc.invalidateQueries({ queryKey: ['group-detail', groupID] });
    await qc.invalidateQueries({ queryKey: ['group-members', groupID] });
  };
  const run = async (fn: () => Promise<void>, done: string, after?: () => Promise<void>) => {
    setBusy(true); setError(''); setOk('');
    try { await fn(); setOk(done); if (after) await after(); else await invalidate(); }
    catch (e) { setError(e instanceof Error ? e.message : '操作失败'); }
    finally { setBusy(false); }
  };

  const saveInfo = async () => {
    if (!edit.groupName.trim()) { setError('群名称不能为空'); return; }
    await run(async () => {
      await aimClient.updateGroup(groupID, {
        groupName: edit.groupName.trim(), faceURL: edit.faceURL.trim(), notification: edit.notification, introduction: edit.introduction,
      });
    }, '群资料已保存');
  };
  const invite = async () => {
    const ids = inviteSelected.map((u) => u.userID);
    if (ids.length === 0) { setError('请至少选择 1 位要邀请的用户'); return; }
    await run(async () => { await aimClient.inviteGroupMembers(groupID, ids); setInviteOpen(false); setInviteSelected([]); }, `已邀请 ${ids.length} 位成员`);
  };
  const quit = async () => {
    setBusy(true); setError('');
    try {
      await aimClient.quitGroup(groupID);
      await qc.invalidateQueries({ queryKey: ['groups'] });
      await qc.invalidateQueries({ queryKey: ['conversations'] });
      onDeleted();
    } catch (e) { setError(e instanceof Error ? e.message : '退出失败'); } finally { setBusy(false); }
  };
  const dismiss = async () => {
    setBusy(true); setError('');
    try {
      await aimClient.dismissGroup(groupID);
      await qc.invalidateQueries({ queryKey: ['groups'] });
      await qc.invalidateQueries({ queryKey: ['conversations'] });
      onDeleted();
    } catch (e) { setError(e instanceof Error ? e.message : '解散失败'); } finally { setBusy(false); }
  };
  const runConfirm = async () => {
    const action = confirm;
    setConfirm(null);
    if (!action) return;
    if (action.type === 'dismiss') await dismiss();
    else if (action.type === 'quit') await quit();
    else if (action.type === 'kick' && action.member) {
      await run(async () => { await aimClient.kickGroupMember(groupID, action.member!.userID); }, '成员已移出');
    }
  };
  const setRole = async (m: GroupMember, roleLevel: number) => {
    await run(async () => { await aimClient.setGroupMemberRole(groupID, m.userID, roleLevel); }, roleLevel === 60 ? '已设为管理员' : '已取消管理员');
  };
  const transferOwner = async () => {
    const target = transferTarget;
    setTransferTarget(null);
    if (!target) return;
    await run(async () => { await aimClient.transferGroupOwner(groupID, target.userID); }, `群主已转让给 ${target.nickname || target.userID}`, async () => {
      // 转让后服务端群信息缓存可能尚未过期：先同步本地缓存里的群主/角色，再重新拉取成员列表
      qc.setQueryData(['groups'], (prev: { groupID: string; ownerUserID: string }[] | undefined) => prev?.map((g) => (g.groupID === groupID ? { ...g, ownerUserID: target.userID } : g)));
      qc.setQueryData(['group-detail', groupID], (prev: { ownerUserID: string } | null | undefined) => (prev ? { ...prev, ownerUserID: target.userID } : prev));
      qc.setQueryData(['group-members', groupID], (prev: GroupMember[] | undefined) => prev?.map((m) => (
        m.userID === target.userID ? { ...m, roleLevel: 100 } : (m.userID === me.userID ? { ...m, roleLevel: 0 } : m)
      )));
      await qc.invalidateQueries({ queryKey: ['group-members', groupID] });
    });
  };

  const name = liveDetail?.groupName || groupID;

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }} data-testid="contact-detail-group" data-contact-id={groupID}>
      <DetailHeader title="群组资料" compact={compact} onBack={onBack}>
        {liveDetail && (
          <Button size="small" variant="contained" disabled={busy} onClick={() => onOpenChat({ type: 'group', id: groupID })}>进入群聊</Button>
        )}
      </DetailHeader>
      <Box sx={{ flexGrow: 1, overflowY: 'auto' }}>
        <Box sx={{ p: { xs: 2, md: 2.5 }, maxWidth: 860 }}>
        {!liveDetail && detailQuery.isLoading && <Box sx={{ py: 6, textAlign: 'center' }}><CircularProgress size={24} /></Box>}
        {!liveDetail && !detailQuery.isLoading && <Alert severity="warning">该群组已不在你的群列表（可能已解散或你已退出）</Alert>}
        {liveDetail && (
          <>
            <Stack direction="row" spacing={2} sx={{ alignItems: 'center', mb: 2 }}>
              <Avatar src={liveDetail.faceURL} sx={{ width: 64, height: 64, fontSize: 24 }}>{name.slice(0, 1) || 'G'}</Avatar>
              <Box sx={{ minWidth: 0 }}>
                <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
                  <Typography sx={{ fontWeight: 700 }} noWrap>{name}</Typography>
                  {isOwner && <Chip size="small" label="我是群主" color="primary" />}
                  {!isOwner && myRole === 60 && <Chip size="small" label="我是管理员" />}
                </Stack>
                <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>群号 {groupID}</Typography>
                <Typography variant="caption" color="text.secondary">群主 {liveDetail.ownerUserID === me.userID ? '（我）' : liveDetail.ownerUserID} · {members.data?.length ?? liveDetail.memberCount ?? 0} 人</Typography>
              </Box>
            </Stack>
            {error && <Alert severity="error" sx={{ mb: 1.5 }} onClose={() => setError('')}>{error}</Alert>}
            {ok && <Alert severity="success" sx={{ mb: 1.5 }} onClose={() => setOk('')}>{ok}</Alert>}

            {canManage ? (
              <Stack spacing={1.25} sx={{ mb: 2 }}>
                <Typography variant="subtitle2">编辑群资料（群主 / 管理员）</Typography>
                <TextField size="small" label="群名称" slotProps={{ inputLabel: { shrink: true } }} value={edit.groupName} onChange={(e) => setEdit({ ...edit, groupName: e.target.value })} />
                <TextField size="small" label="群头像 URL" slotProps={{ inputLabel: { shrink: true } }} value={edit.faceURL} onChange={(e) => setEdit({ ...edit, faceURL: e.target.value })} />
                <TextField size="small" label="群公告" slotProps={{ inputLabel: { shrink: true } }} value={edit.notification} onChange={(e) => setEdit({ ...edit, notification: e.target.value })} multiline minRows={2} maxRows={5} />
                <TextField size="small" label="群简介" slotProps={{ inputLabel: { shrink: true } }} value={edit.introduction} onChange={(e) => setEdit({ ...edit, introduction: e.target.value })} multiline minRows={2} maxRows={4} />
                <Box><Button variant="contained" disabled={busy} onClick={() => void saveInfo()}>保存群资料</Button></Box>
              </Stack>
            ) : (
              <Stack spacing={1} sx={{ mb: 2 }}>
                <Typography variant="subtitle2">群公告</Typography>
                <Typography variant="body2" color={liveDetail.notification ? 'text.primary' : 'text.secondary'} sx={{ whiteSpace: 'pre-wrap', p: 1.5, borderRadius: 1.5, bgcolor: 'action.hover' }}>{liveDetail.notification || '暂无群公告'}</Typography>
                <Typography variant="subtitle2">群简介</Typography>
                <Typography variant="body2" color={liveDetail.introduction ? 'text.primary' : 'text.secondary'} sx={{ whiteSpace: 'pre-wrap' }}>{liveDetail.introduction || '暂无群简介'}</Typography>
                <Typography variant="caption" color="text.disabled">仅群主和管理员可以修改群资料与成员。</Typography>
              </Stack>
            )}

            <Divider sx={{ mb: 1.5 }} />
            <Stack direction="row" spacing={1} sx={{ alignItems: 'center', mb: 1 }}>
              <Typography variant="subtitle2" sx={{ flexGrow: 1 }}>群成员 {members.data?.length ?? ''}</Typography>
              {canManage && <Button size="small" variant="outlined" startIcon={<PersonAddOutlined />} onClick={() => { setInviteSelected([]); setInviteOpen(true); }}>邀请成员</Button>}
            </Stack>
            <TextField size="small" fullWidth placeholder="搜索群成员" value={memberFilter} onChange={(e) => setMemberFilter(e.target.value)} sx={{ mb: 1 }}
              slotProps={{ input: { startAdornment: <InputAdornment position="start"><Search fontSize="small" /></InputAdornment> } }} />
            <Box sx={{ border: '1px solid', borderColor: 'divider', borderRadius: 1.5, maxHeight: 380, overflowY: 'auto' }}>
              {members.isLoading && <Box sx={{ p: 3, textAlign: 'center' }}><CircularProgress size={22} /></Box>}
              {!members.isLoading && filteredMembers.length === 0 && <Typography variant="body2" color="text.secondary" sx={{ p: 3, textAlign: 'center' }}>没有匹配的成员</Typography>}
              {filteredMembers.map((m) => {
                const isMe = m.userID === me.userID;
                const isMemberOwner = m.roleLevel === 100 || m.userID === liveDetail.ownerUserID;
                const isAdmin = m.roleLevel === 60;
                return (
                  <Stack key={m.userID} direction="row" spacing={1} sx={{ alignItems: 'center', px: 1.25, py: 0.85, borderBottom: '1px solid', borderColor: 'divider' }}>
                    <Avatar src={m.faceURL} sx={{ width: 32, height: 32, fontSize: 13 }}>{String(m.nickname || m.userID).slice(0, 1)}</Avatar>
                    <Box sx={{ minWidth: 0, flexGrow: 1 }}>
                      <Typography variant="body2" noWrap>{m.nickname || m.userID}{isMe ? '（我）' : ''}</Typography>
                      <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block' }}>{m.userID}</Typography>
                    </Box>
                    {isMemberOwner && <Chip size="small" label="群主" color="primary" variant="outlined" />}
                    {isAdmin && <Chip size="small" label="管理员" variant="outlined" />}
                    {isOwner && !isMemberOwner && !isMe && (
                      <Tooltip title="转让群主"><span><IconButton aria-label="转让群主" size="small" color="warning" disabled={busy} onClick={() => setTransferTarget(m)}><SwapHorizOutlined fontSize="small" /></IconButton></span></Tooltip>
                    )}
                    {isOwner && !isMemberOwner && (
                      <Tooltip title={isAdmin ? '取消管理员' : '设为管理员'}><span><IconButton size="small" aria-label={isAdmin ? '取消管理员' : '设为管理员'} disabled={busy} onClick={() => void setRole(m, isAdmin ? 20 : 60)}><ShieldOutlined fontSize="small" /></IconButton></span></Tooltip>
                    )}
                    {canManage && !isMemberOwner && !isMe && (
                      <Tooltip title="移出群聊"><span><IconButton aria-label="移出群聊" size="small" color="error" disabled={busy} onClick={() => setConfirm({ type: 'kick', member: m })}><PersonRemoveOutlined fontSize="small" /></IconButton></span></Tooltip>
                    )}
                  </Stack>
                );
              })}
            </Box>

            <Stack direction="row" spacing={1} sx={{ mt: 2 }}>
              {isOwner
                ? <Button color="error" startIcon={<DeleteForeverOutlined />} disabled={busy} onClick={() => setConfirm({ type: 'dismiss' })}>解散群聊</Button>
                : <Button color="error" startIcon={<Logout />} disabled={busy} onClick={() => setConfirm({ type: 'quit' })}>退出群组</Button>}
            </Stack>
          </>
        )}
        </Box>
      </Box>

      <Dialog open={inviteOpen} onClose={() => { if (!busy) setInviteOpen(false); }} fullWidth maxWidth="sm">
        <DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          邀请成员入群
          {inviteSelected.length > 0 && <Chip size="small" color="primary" label={`已选 ${inviteSelected.length} 人`} />}
          <Box sx={{ flexGrow: 1 }} />
          <IconButton size="small" aria-label="关闭邀请成员" disabled={busy} onClick={() => setInviteOpen(false)}><Close fontSize="small" /></IconButton>
        </DialogTitle>
        <DialogContent dividers>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>勾选好友或输入完整用户 ID 搜索，支持多选邀请入群。</Typography>
          <MemberPicker
            friends={friends.data ?? []}
            loading={friends.isLoading}
            loadError={friends.isError ? (friends.error instanceof Error ? friends.error.message : '好友列表加载失败') : ''}
            selected={inviteSelected}
            onChange={setInviteSelected}
            excludeIDs={existingMemberIDs}
            selfID={me.userID}
            inputLabel="搜索好友或输入用户 ID"
            emptyHint="暂无可邀请的好友，可输入用户 ID 搜索邀请"
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setInviteOpen(false)} disabled={busy}>取消</Button>
          <Button variant="contained" disabled={busy || inviteSelected.length === 0} onClick={() => void invite()}>
            {busy ? <CircularProgress size={18} color="inherit" /> : `发送邀请${inviteSelected.length > 0 ? `（${inviteSelected.length}）` : ''}`}
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog open={Boolean(transferTarget)} onClose={() => { if (!busy) setTransferTarget(null); }} fullWidth maxWidth="xs">
        <DialogTitle>转让群主</DialogTitle>
        <DialogContent dividers>
          <Typography variant="body2">确定将群主转让给 <strong>{transferTarget?.nickname || transferTarget?.userID}</strong>？</Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>转让后你将不再是群主，管理权限立即变更，此操作不可撤销。</Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setTransferTarget(null)} disabled={busy}>取消</Button>
          <Button variant="contained" color="warning" disabled={busy} onClick={() => void transferOwner()}>确认转让</Button>
        </DialogActions>
      </Dialog>

      <Dialog open={Boolean(confirm)} onClose={() => setConfirm(null)} fullWidth maxWidth="xs">
        <DialogTitle>{confirm?.type === 'dismiss' ? '解散群聊' : confirm?.type === 'quit' ? '退出群组' : '移出成员'}</DialogTitle>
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
