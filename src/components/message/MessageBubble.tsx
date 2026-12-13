import { Box, CircularProgress, IconButton, Link, Paper, Tooltip, Typography } from '@mui/material';
import { ErrorOutlined, Replay } from '@mui/icons-material';
import type { MessageData } from '../../types/aim';
import { decodeMessageText } from '../../services/aim-client/protocol';
import { formatTime } from '../../utils/format';

interface ParsedFile { url?: string; fileName?: string; fileSize?: number }

function parseMedia(content: string): ParsedFile {
  try { return JSON.parse(decodeMessageText(content)) as ParsedFile; } catch { return {}; }
}

export function MessageBubble({ message, mine, onRetry }: { message: MessageData; mine: boolean; onRetry?: (m: MessageData) => void }) {
  if (message.sessionType === 4 || message.contentType === 210) {
    return <Box sx={{ textAlign: 'center', my: 1 }}><Typography variant="caption" color="text.secondary">{decodeMessageText(message.content)}</Typography></Box>;
  }
  return (
    <Box sx={{ display: 'flex', justifyContent: mine ? 'flex-end' : 'flex-start', mb: 1.25, px: 2 }}>
      {!mine && <Box sx={{ width: 28, flexShrink: 0 }} />}
      <Box sx={{ maxWidth: '72%', minWidth: 0 }}>
        {!mine && <Typography variant="caption" color="text.secondary" sx={{ ml: 0.5, mb: 0.25, display: 'block' }}>{message.senderNickname || message.sendID}</Typography>}
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, flexDirection: mine ? 'row-reverse' : 'row' }}>
          <Paper elevation={0} sx={{ px: 1.25, py: 0.9, borderRadius: mine ? '14px 4px 14px 14px' : '4px 14px 14px 14px', bgcolor: mine ? 'primary.main' : 'background.paper', color: mine ? 'primary.contrastText' : 'text.primary', border: mine ? 'none' : '1px solid', borderColor: 'divider', overflowWrap: 'anywhere' }}>
            {renderContent(message)}
            <Typography variant="caption" sx={{ display: 'block', textAlign: 'right', opacity: 0.65, mt: 0.25 }}>{formatTime(message.sendTime)}</Typography>
          </Paper>
          {mine && message.status === 'sending' && <CircularProgress size={14} />}
          {mine && message.status === 'failed' && <Tooltip title={message.error || '发送失败，点击重试'}><IconButton size="small" color="error" onClick={() => onRetry?.(message)}><Replay fontSize="small" /></IconButton></Tooltip>}
        </Box>
        {mine && message.status === 'failed' && <Typography variant="caption" color="error" sx={{ display: 'flex', alignItems: 'center', gap: 0.4, justifyContent: 'flex-end', mt: 0.3 }}><ErrorOutlined fontSize="inherit" />{message.error || '发送失败'}</Typography>}
      </Box>
    </Box>
  );
}

function renderContent(message: MessageData) {
  if (message.contentType === 101) return <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>{decodeMessageText(message.content)}</Typography>;
  if (message.contentType === 102) {
    const media = parseMedia(message.content);
    return media.url ? <Box component="img" src={media.url} alt={media.fileName || '图片'} sx={{ maxWidth: 280, maxHeight: 260, borderRadius: 1, display: 'block' }} /> : <Typography variant="body2">[图片]</Typography>;
  }
  if (message.contentType === 150) {
    const media = parseMedia(message.content);
    return (
      <Box sx={{ minWidth: 180 }}>
        <Typography variant="body2" style={{ fontWeight: 600 }} noWrap>{media.fileName || '文件'}</Typography>
        {media.fileSize ? <Typography variant="caption" sx={{ opacity: 0.75 }}>{formatSize(media.fileSize)}</Typography> : null}
        {media.url ? <Link href={media.url} target="_blank" rel="noreferrer" underline="hover" sx={{ display: 'block', mt: 0.5, color: 'inherit', fontSize: 13 }}>下载文件</Link> : null}
      </Box>
    );
  }
  if (message.contentType === 109) {
    const media = parseMedia(message.content);
    return <Typography variant="body2">[视频] {media.fileName || ''}</Typography>;
  }
  return <Typography variant="body2">[消息类型 {message.contentType}]</Typography>;
}
function formatSize(bytes: number): string { if (bytes < 1024) return `${bytes} B`; if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`; return `${(bytes / 1024 ** 2).toFixed(1)} MB`; }
