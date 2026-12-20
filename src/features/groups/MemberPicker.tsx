import { useMemo, useState } from 'react';
import {
  Avatar, Box, Button, Checkbox, Chip, CircularProgress, List, ListItem, ListItemAvatar, ListItemButton, ListItemText, Paper, Stack, TextField, Typography,
} from '@mui/material';
import { PersonSearchOutlined } from '@mui/icons-material';
import { aimClient } from '../../services/aim/client';
import type { Friend } from '../../types/aim';

export interface PickerUser {
  userID: string;
  nickname: string;
  faceURL: string;
}

interface MemberPickerProps {
  friends: Friend[];
  loading?: boolean;
  loadError?: string;
  selected: PickerUser[];
  onChange: (next: PickerUser[]) => void;
  /** 已在群中 / 无需再展示的成员 ID */
  excludeIDs?: string[];
  selfID?: string;
  inputLabel?: string;
  emptyHint?: string;
}

function friendDisplayName(friend: { friendUserID: string; friendNickname?: string; remark?: string }) {
  return friend.remark?.trim() || friend.friendNickname?.trim() || friend.friendUserID;
}

function toPickerUser(friend: Friend): PickerUser {
  return {
    userID: friend.friendUserID,
    nickname: friendDisplayName(friend),
    faceURL: friend.friendFaceURL || '',
  };
}

/**
 * 微信风格的成员选择器：
 * - 好友列表多选，支持按昵称/备注/用户 ID 本地筛选
 * - 支持按用户 ID 搜索全站用户并加入选择（覆盖非好友邀请）
 */
export function MemberPicker({
  friends, loading, loadError, selected, onChange, excludeIDs = [], selfID, inputLabel = '搜索好友或输入用户 ID', emptyHint,
}: MemberPickerProps) {
  const [filter, setFilter] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchResult, setSearchResult] = useState<PickerUser | null>(null);
  const [searchError, setSearchError] = useState('');

  const selectedIDs = useMemo(() => new Set(selected.map((u) => u.userID)), [selected]);
  const excludeSet = useMemo(() => new Set(excludeIDs), [excludeIDs]);

  const friendUsers = useMemo(() => friends
    .map(toPickerUser)
    .filter((u) => u.userID && !excludeSet.has(u.userID))
    .sort((a, b) => friendDisplayName({ friendUserID: a.userID, friendNickname: a.nickname }).localeCompare(
      friendDisplayName({ friendUserID: b.userID, friendNickname: b.nickname }), 'zh-CN',
    )), [friends, excludeSet]);

  const q = filter.trim().toLowerCase();
  const filteredFriends = useMemo(() => friendUsers.filter((u) => {
    if (!q) return true;
    const friend = friends.find((f) => f.friendUserID === u.userID);
    const haystack = `${u.nickname} ${u.userID} ${friend?.remark || ''} ${friend?.friendNickname || ''}`.toLowerCase();
    return haystack.includes(q);
  }), [friendUsers, friends, q]);

  const toggle = (user: PickerUser) => {
    if (selectedIDs.has(user.userID)) onChange(selected.filter((u) => u.userID !== user.userID));
    else onChange([...selected, user]);
  };

  const searchByUserID = async () => {
    const userID = filter.trim();
    if (!userID) return;
    setSearching(true); setSearchError(''); setSearchResult(null);
    try {
      const users = await aimClient.getUsersInfo([userID]);
      const found = users.find((u) => u.userID === userID) || users[0];
      if (found?.userID) {
        setSearchResult({ userID: found.userID, nickname: found.nickname || found.userID, faceURL: found.faceURL || '' });
      } else {
        setSearchError('未找到该用户，请检查用户 ID 是否正确');
      }
    } catch (e) {
      setSearchError(e instanceof Error ? e.message : '用户搜索失败');
    } finally {
      setSearching(false);
    }
  };

  const resetSearchResult = () => {
    setSearchResult(null); setSearchError(''); setSearching(false);
  };

  const resultSelf = searchResult?.userID === selfID;
  const resultExcluded = Boolean(searchResult && excludeSet.has(searchResult.userID));
  const resultDisabled = resultSelf || resultExcluded;

  return (
    <Stack spacing={1.5} data-testid="member-picker">
      <TextField
        size="small"
        fullWidth
        autoFocus
        label={inputLabel}
        value={filter}
        onChange={(e) => { setFilter(e.target.value); resetSearchResult(); }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') { e.preventDefault(); void searchByUserID(); }
        }}
        placeholder="输入昵称、备注或用户 ID"
        helperText="好友列表实时筛选；如需邀请非好友，可输入完整用户 ID 后按回车搜索"
        slotProps={{ input: { startAdornment: <PersonSearchOutlined fontSize="small" sx={{ mr: 1, color: 'text.secondary' }} /> } }}
      />

      {selected.length > 0 && (
        <Box>
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 0.75 }}>
            已选择 {selected.length} 人
          </Typography>
          <Stack direction="row" spacing={0.75} useFlexGap sx={{ flexWrap: 'wrap' }}>
            {selected.map((user) => (
              <Chip
                key={user.userID}
                data-user-id={user.userID}
                data-testid="selected-member"
                size="small"
                avatar={<Avatar src={user.faceURL}>{user.nickname.slice(0, 1)}</Avatar>}
                label={user.nickname || user.userID}
                onDelete={() => toggle(user)}
              />
            ))}
          </Stack>
        </Box>
      )}

      {q && (
        <Stack direction="row" spacing={1} useFlexGap sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
          <Button
            size="small"
            variant="outlined"
            startIcon={searching ? <CircularProgress size={14} /> : <PersonSearchOutlined />}
            disabled={searching}
            onClick={() => void searchByUserID()}
          >
            {searching ? '搜索中…' : `按用户 ID 搜索“${filter.trim()}”`}
          </Button>
          {searchError && <Typography variant="caption" color="error">{searchError}</Typography>}
        </Stack>
      )}

      {searchResult && (
        <Paper variant="outlined" sx={{ borderRadius: 1.5, overflow: 'hidden' }} data-testid="user-search-result">
          <ListItem disablePadding data-user-id={searchResult.userID}>
            <ListItemButton
              dense
              disabled={resultDisabled}
              aria-checked={selectedIDs.has(searchResult.userID)}
              aria-label={`${selectedIDs.has(searchResult.userID) ? '取消选择' : '选择'} ${searchResult.nickname}`}
              role="checkbox"
              onClick={() => toggle(searchResult)}
              sx={{ py: 0.75 }}
            >
              <Checkbox
                checked={selectedIDs.has(searchResult.userID)}
                disabled={resultDisabled}
                tabIndex={-1}
                sx={{ p: 0.5, mr: 0.5, pointerEvents: 'none' }}
              />
              <ListItemAvatar sx={{ minWidth: 44 }}>
                <Avatar src={searchResult.faceURL} sx={{ width: 34, height: 34, fontSize: 14 }}>{searchResult.nickname.slice(0, 1)}</Avatar>
              </ListItemAvatar>
              <ListItemText
                primary={searchResult.nickname}
                secondary={`${searchResult.userID} · ${resultSelf ? '这是你自己' : resultExcluded ? '已在群中' : selectedIDs.has(searchResult.userID) ? '已选择' : '用户 ID 搜索结果'}`}
                slotProps={{ primary: { noWrap: true }, secondary: { noWrap: true } }}
              />
            </ListItemButton>
          </ListItem>
        </Paper>
      )}

      <Box sx={{ border: '1px solid', borderColor: 'divider', borderRadius: 1.5, maxHeight: 300, overflowY: 'auto' }}>
        {loading && <Box sx={{ p: 3, textAlign: 'center' }}><CircularProgress size={22} /></Box>}
        {!loading && loadError && <Typography variant="body2" color="error" sx={{ p: 2 }}>{loadError}</Typography>}
        {!loading && !loadError && filteredFriends.length === 0 && (
          <Typography variant="body2" color="text.secondary" sx={{ p: 3, textAlign: 'center' }}>
            {q ? '没有匹配的好友，可点击上方按钮按用户 ID 搜索' : (emptyHint || '暂无好友，可输入用户 ID 搜索邀请')}
          </Typography>
        )}
        {!loading && !loadError && filteredFriends.length > 0 && (
          <List dense disablePadding>
            {filteredFriends.map((user) => {
              const checked = selectedIDs.has(user.userID);
              return (
                <ListItem key={user.userID} disablePadding data-user-id={user.userID} data-testid="friend-option">
                  <ListItemButton
                    dense
                    role="checkbox"
                    aria-checked={checked}
                    aria-label={`${checked ? '取消选择' : '选择'} ${user.nickname}`}
                    onClick={() => toggle(user)}
                    sx={{ py: 0.65, px: 1.25 }}
                  >
                    <Checkbox
                      checked={checked}
                      tabIndex={-1}
                      sx={{ p: 0.5, mr: 0.5, pointerEvents: 'none' }}
                    />
                    <ListItemAvatar sx={{ minWidth: 44 }}>
                      <Avatar src={user.faceURL} sx={{ width: 34, height: 34, fontSize: 14 }}>{user.nickname.slice(0, 1)}</Avatar>
                    </ListItemAvatar>
                    <ListItemText
                      primary={user.nickname}
                      secondary={user.userID}
                      slotProps={{ primary: { noWrap: true, sx: { fontWeight: checked ? 600 : 400 } }, secondary: { noWrap: true } }}
                    />
                  </ListItemButton>
                </ListItem>
              );
            })}
          </List>
        )}
      </Box>
    </Stack>
  );
}