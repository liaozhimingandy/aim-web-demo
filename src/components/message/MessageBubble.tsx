import { Box, CircularProgress, IconButton, Link, Paper, Tooltip, Typography } from '@mui/material';
import { ErrorOutlined, Replay } from '@mui/icons-material';
import type { MessageData } from '../../types/aim';
import { decodeMessageText } from '../../services/aim-client/protocol';
import { formatTime } from '../../utils/format';
import {
  ContentType, decodeTextContent, parseAtText, parseCard, parseFile, parseJsonObject, parseLocation, parsePicture, parseSticker,
  parseVideo, parseVoice,
} from '../../utils/messageContent';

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
  switch (message.contentType) {
    case ContentType.TEXT:
      return <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>{decodeTextContent(message.content)}</Typography>;

    case ContentType.AT_TEXT: {
      // 106 是结构化 @ 消息，正文在 JSON 的 text 字段；历史上也有纯文本形态，一并兼容。
      const at = parseAtText(message.content);
      if (!at) return <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>{decodeTextContent(message.content)}</Typography>;
      const atAll = at.atUserList?.includes('AtAllTag');
      const others = (at.atUserList ?? []).filter((id) => id !== 'AtAllTag');
      return (
        <Box sx={{ minWidth: 0 }}>
          <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>{at.text}</Typography>
          {(atAll || others.length > 0) && (
            <Typography variant="caption" sx={{ display: 'block', opacity: 0.75, mt: 0.25 }}>
              {atAll ? '@所有人' : `@ ${others.join('、')}`}
            </Typography>
          )}
        </Box>
      );
    }

    case ContentType.PICTURE: {
      const picture = parsePicture(message.content);
      const src = picture?.sourcePicture?.url || picture?.url;
      return src
        ? <Box component="img" src={src} alt={picture?.fileName || '图片'} sx={{ maxWidth: 280, maxHeight: 260, borderRadius: 1, display: 'block' }} />
        : <Typography variant="body2">[图片]</Typography>;
    }

    case ContentType.VOICE: {
      const voice = parseVoice(message.content);
      const src = voice?.url || voice?.sourceUrl;
      return src ? (
        <Box sx={{ minWidth: 160 }}>
          <Box component="audio" src={src} controls sx={{ height: 32, maxWidth: 240 }} />
          {voice?.duration ? <Typography variant="caption" sx={{ opacity: 0.75, display: 'block' }}>{Math.round(voice.duration / 1000)} 秒</Typography> : null}
        </Box>
      ) : <Typography variant="body2">[语音]</Typography>;
    }

    case ContentType.VIDEO: {
      const video = parseVideo(message.content);
      const src = video?.videoUrl || video?.url;
      return src
        ? <Box component="video" src={src} controls poster={video?.snapshotUrl} sx={{ maxWidth: 280, borderRadius: 1, display: 'block' }} />
        : <Typography variant="body2">[视频]</Typography>;
    }

    // 150 只用于兼容历史脏数据，新消息统一使用 105。
    case ContentType.FILE:
    case 150: {
      const file = parseFile(message.content);
      const src = file?.url || file?.fileUrl || file?.sourceUrl;
      return (
        <Box sx={{ minWidth: 180 }}>
          <Typography variant="body2" style={{ fontWeight: 600 }} noWrap>{file?.fileName || '文件'}</Typography>
          {file?.fileSize ? <Typography variant="caption" sx={{ opacity: 0.75 }}>{formatSize(file.fileSize)}</Typography> : null}
          {src ? <Link href={src} target="_blank" rel="noreferrer" underline="hover" sx={{ display: 'block', mt: 0.5, color: 'inherit', fontSize: 13 }}>下载文件</Link> : null}
        </Box>
      );
    }

    case ContentType.CARD: {
      const card = parseCard(message.content);
      return (
        <Box sx={{ minWidth: 160 }}>
          <Typography variant="body2" style={{ fontWeight: 600 }}>{card?.nickname || card?.userID || '名片'}</Typography>
          {card?.userID ? <Typography variant="caption" sx={{ opacity: 0.75 }}>{card.userID}</Typography> : null}
        </Box>
      );
    }

    case ContentType.LOCATION: {
      const location = parseLocation(message.content);
      const lat = Number(location?.latitude);
      const lng = Number(location?.longitude);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return <Typography variant="body2">[位置]</Typography>;
      return (
        <Box sx={{ minWidth: 160 }}>
          <Typography variant="body2" style={{ fontWeight: 600 }}>{location?.description || '位置'}</Typography>
          <Link href={`https://uri.amap.com/marker?position=${lng},${lat}`} target="_blank" rel="noreferrer" underline="hover" sx={{ display: 'block', mt: 0.5, color: 'inherit', fontSize: 13 }}>
            {lat.toFixed(5)}, {lng.toFixed(5)}
          </Link>
        </Box>
      );
    }

    case ContentType.MERGER:
      return <Typography variant="body2">[聊天记录]</Typography>;

    case ContentType.CUSTOM: {
      const sticker = parseSticker(message.content);
      if (sticker) {
        return <Box component="img" src={sticker.url} alt={sticker.stickerID || '表情'} sx={{ width: sticker.width || 120, height: sticker.height || 'auto', maxWidth: 180, display: 'block' }} />;
      }
      const custom = parseJsonObject(message.content);
      const label = typeof custom?.customType === 'string' ? custom.customType : '';
      return <Typography variant="body2">{label ? `[自定义消息: ${label}]` : '[自定义消息]'}</Typography>;
    }

    default:
      return <Typography variant="body2">[消息类型 {message.contentType}]</Typography>;
  }
}

function formatSize(bytes: number): string { if (bytes < 1024) return `${bytes} B`; if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`; return `${(bytes / 1024 ** 2).toFixed(1)} MB`; }