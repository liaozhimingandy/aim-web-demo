import { useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react';
import {
  Avatar, Box, Button, Checkbox, CircularProgress, Dialog, DialogContent, DialogTitle, IconButton, Link, Paper, Tooltip, Typography,
} from '@mui/material';
import {
  ArchiveOutlined, AudioFileOutlined, BrokenImageOutlined, CallOutlined, CodeOutlined, DescriptionOutlined, Download,
  Downloading, ErrorOutlined, InsertDriveFileOutlined, MoreHoriz, OpenInNew, Pause, PictureAsPdfOutlined, PlaceOutlined, PlayArrow,
  Replay, RotateRight, TableChartOutlined, VideoFileOutlined, VideocamOutlined, ZoomIn, ZoomOut,
} from '@mui/icons-material';
import type { MessageData } from '../../types/aim';
import { aimClient } from '../../services/aim/client';
import { decodeMessageText } from '../../services/aim-client/protocol';
import { formatFileSize, formatTime, formatVoiceSeconds } from '../../utils/format';
import { describeSendFailure } from '../../utils/sendFailure';
import {
  ContentType, NOTICE_LABELS, callRecordStatusText, decodeTextContent, formatCallRecordDuration, isCallRecordType,
  isNoticeType, parseAtText, parseCallRecord, parseCard, parseFile, parseJsonObject, parseLocation, parsePicture,
  parseSticker, parseVideo, parseVoice,
} from '../../utils/messageContent';
import StickerImage from './StickerImage';
import { BubbleTail } from './BubbleTail';
import { BRAND_COLOR } from '../../app/theme';
import { useTheme } from '@mui/material/styles';

export interface MessageBubbleProps {
  message: MessageData;
  mine: boolean;
  onRetry?: (m: MessageData) => void;
  /** 是否显示发送方头像（非自己的消息在群聊/连续消息首条显示） */
  showAvatar?: boolean;
  /** 是否显示发送方昵称（群聊里连续消息首条显示） */
  showName?: boolean;
  /** 与上一条消息同属一组（紧凑间距、隐藏头像/昵称） */
  groupedWithPrev?: boolean;
  /** 请求打开消息操作菜单（右键 / 悬停更多） */
  onRequestMenu?: (anchor: HTMLElement, message: MessageData) => void;
  selectMode?: boolean;
  selected?: boolean;
  onToggleSelect?: (message: MessageData) => void;
  highlighted?: boolean;
  /** 点击引用卡片定位原消息 */
  onLocateMessage?: (clientMsgID: string) => void;
  /** 移动端长按打开消息菜单 */
  onLongPress?: (anchor: HTMLElement, message: MessageData) => void;
  /** 是否在气泡/媒体下方显示发送时间 */
  showTime?: boolean;
  /** 收到的 @ 消息是否命中当前用户 */
  mentionMe?: boolean;
  /** 是否显示单聊已读回执（仅自己发送成功的消息） */
  showReadReceipt?: boolean;
}

export function MessageBubble({ message, mine, onRetry, showAvatar = true, showName = false, groupedWithPrev = false, onRequestMenu, selectMode = false, selected = false, onToggleSelect, highlighted = false, onLocateMessage, onLongPress, showTime = true, mentionMe = false, showReadReceipt = false }: MessageBubbleProps) {
  const longPressRef = useRef<number | null>(null);
  const longPressFiredRef = useRef(false);
  const clearLongPress = () => {
    if (longPressRef.current !== null) {
      window.clearTimeout(longPressRef.current);
      longPressRef.current = null;
    }
    longPressFiredRef.current = false;
  };
  useEffect(() => clearLongPress, []);
  // Hook 必须无条件调用：本组件在多处提前 return（系统消息 / 通话记录），
  // 因此 useTheme 放在所有提前返回之前。
  const theme = useTheme();
  // 系统消息（入群通知、撤回提示、会话类型 4 等）：居中灰字，不套气泡
  if (message.sessionType === 4 || message.contentType === 210 || isNoticeType(message.contentType)) {
    const text = isNoticeType(message.contentType)
      ? (NOTICE_LABELS[message.contentType] || decodeMessageText(message.content))
      : decodeMessageText(message.content);
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', my: 1, px: 2 }}>
        <Typography variant="caption" color="text.secondary" sx={{ bgcolor: 'action.hover', px: 1.25, py: 0.4, borderRadius: 99, textAlign: 'center' }}>{text}</Typography>
      </Box>
    );
  }
  // 通话记录（123 语音 / 124 视频）：居中记录条，参考 WhatsApp 的通话记录样式
  if (isCallRecordType(message.contentType)) {
    return <CallRecordLine message={message} />;
  }

  const sticker = message.contentType === ContentType.CUSTOM ? parseSticker(message.content) : undefined;
  const isMedia = message.contentType === ContentType.PICTURE || message.contentType === ContentType.VIDEO || Boolean(sticker);
  const senderName = message.senderNickname || message.sendID;
  const failed = mine && message.status === 'failed';
  const failure = failed ? describeSendFailure(message.error) : null;

  // 气泡配色：与 Android AimMessageBubble 一致 —— 自己固定品牌蓝 + 白字；
  // 对方白/深灰底 + 深色字；失败态灰底 + 虚线红框。
  const bubbleFill = failed
    ? theme.palette.action.hover
    : mine
      // 自己消息固定用品牌蓝（深浅主题同一个蓝、文字纯白），与 Android AimColor.ChatMine 一致
      ? BRAND_COLOR
      : mentionMe
        ? (theme.palette.mode === 'light' ? 'rgba(255,193,7,.12)' : 'rgba(255,193,7,.10)')
        : theme.palette.background.paper;
  const bubbleBorder = mine
    ? 'transparent'
    : failed
      ? theme.palette.error.main
      : mentionMe
        ? theme.palette.warning.main
        : theme.palette.divider;
  const bubbleColor = mine && !failed ? theme.palette.primary.contrastText : theme.palette.text.primary;

  return (
    <Box
      data-msgid={message.clientMsgID}
      onContextMenu={(e) => { if (onRequestMenu) { e.preventDefault(); onRequestMenu(e.currentTarget, message); } }}
      onTouchStart={(e) => {
        if (!onLongPress || selectMode || e.touches.length !== 1) return;
        clearLongPress();
        longPressRef.current = window.setTimeout(() => {
          longPressRef.current = null;
          longPressFiredRef.current = true;
        }, 550);
      }}
      onTouchMove={clearLongPress}
      onTouchEnd={(e) => {
        // 长按达标后在抬起时打开菜单，避免菜单刚弹出就被同一手势的点击/遮罩关闭
        if (longPressFiredRef.current && onLongPress) {
          e.preventDefault();
          clearLongPress();
          onLongPress(e.currentTarget as HTMLElement, message);
          return;
        }
        clearLongPress();
      }}
      onTouchCancel={clearLongPress}
      onClick={selectMode ? () => onToggleSelect?.(message) : undefined}
      sx={{
        display: 'flex', justifyContent: mine ? 'flex-end' : 'flex-start', alignItems: 'flex-start', gap: 1,
        mb: groupedWithPrev ? 0.35 : 1.1, px: 2, borderRadius: 2, transition: 'background-color .25s',
        bgcolor: highlighted ? 'rgba(2,122,255,.10)' : 'transparent',
        cursor: selectMode ? 'pointer' : undefined,
        '&:hover .msg-actions': { opacity: 1 },
      }}
    >
      {selectMode && <Checkbox size="small" checked={selected} onChange={() => onToggleSelect?.(message)} sx={{ p: 0.5, mt: 0.3 }} />}
      {!mine && (showAvatar
        ? <Avatar src={message.senderFaceURL} sx={{ width: 34, height: 34, fontSize: 14, flexShrink: 0, mt: 0.2 }}>{(senderName || '?').slice(0, 1)}</Avatar>
        : <Box sx={{ width: 34, flexShrink: 0 }} />)}
      <Box sx={{ maxWidth: '72%', minWidth: 0, display: 'flex', flexDirection: 'column', alignItems: mine ? 'flex-end' : 'flex-start' }}>
        {!mine && showName && (
          // 群聊昵称贴着气泡左上角：留 14px（尾巴 10 + 3 + 描边），与 Android 的昵称缩进一致
          <Typography variant="caption" color="text.secondary" sx={{ ml: '14px', mb: 0.35 }}>{senderName}</Typography>
        )}
        {mentionMe && !mine && (
          <Typography variant="caption" sx={{ ml: '14px', mb: 0.25, px: 0.75, borderRadius: 99, bgcolor: 'warning.main', color: 'warning.contrastText', fontWeight: 700 }}>@了你</Typography>
        )}
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, flexDirection: mine ? 'row-reverse' : 'row', maxWidth: '100%' }}>
          {isMedia ? (
            <Paper elevation={0} sx={{ p: 0, bgcolor: 'transparent', border: 'none', overflow: 'visible', maxWidth: '100%' }}>
              {renderContent(message, mine, selectMode ? undefined : onLocateMessage)}
            </Paper>
          ) : (
            // 气泡外壳：左侧/右侧留出 9.6px 给尖角（尾巴与主体重叠 0.4px，轮廓连续无缝）。
            // 外观规则对齐 Android AimMessageBubble：圆角 16、内边距 13/12/10、自己=品牌蓝白字、
            // 对方=白/深灰底深色字 + 1px 细描边。
            <Box sx={{ position: 'relative', maxWidth: '100%', pl: mine ? 0 : '9.6px', pr: mine ? '9.6px' : 0 }}>
              <Box
                sx={{
                  px: '13px', pt: '12px', pb: '10px', maxWidth: '100%',
                  borderRadius: '16px',
                  bgcolor: bubbleFill,
                  color: bubbleColor,
                  border: failed ? '1px dashed' : `1px solid ${bubbleBorder}`,
                  opacity: failed ? 0.92 : 1,
                  overflowWrap: 'anywhere',
                  '& a': { color: 'inherit' },
                }}
              >
                {renderContent(message, mine, selectMode ? undefined : onLocateMessage)}
                {showTime && (
                  <Typography variant="caption" component="span" sx={{ display: 'block', textAlign: 'right', opacity: 0.68, mt: 0.3, fontSize: 11, lineHeight: 1.2 }}>
                    {formatTime(message.sendTime)}
                  </Typography>
                )}
              </Box>
              <BubbleTail mine={mine} fill={bubbleFill} stroke={mine ? undefined : bubbleBorder} />
            </Box>
          )}
          {mine && message.status === 'sending' && <CircularProgress size={14} />}
          {failed && (
            <Tooltip title={`${failure?.reason ? `${failure.reason} · ` : ''}${failure?.label || '发送失败'}，点击重试`}>
              <IconButton size="small" color="error" aria-label="重试发送" onClick={() => onRetry?.(message)}><Replay fontSize="small" /></IconButton>
            </Tooltip>
          )}
          {onRequestMenu && !selectMode && (
            <IconButton className="msg-actions" size="small" aria-label="消息操作" onClick={(e) => { e.stopPropagation(); onRequestMenu(e.currentTarget, message); }}
              sx={{ opacity: { xs: 1, md: 0 }, transition: 'opacity .15s', p: 0.35 }}>
              <MoreHoriz fontSize="small" />
            </IconButton>
          )}
        </Box>
        {showTime && isMedia && (
          <Typography variant="caption" sx={{ mt: 0.3, mx: 0.5, opacity: 0.65 }}>{formatTime(message.sendTime)}</Typography>
        )}
        {mine && showReadReceipt && message.status === 'sent' && (
          <Typography
            data-testid="read-receipt"
            data-read={message.isRead ? 'true' : 'false'}
            variant="caption"
            color={message.isRead ? 'primary' : 'text.disabled'}
            sx={{ mt: 0.35, mx: 0.5, fontSize: 11, lineHeight: 1.2, fontWeight: message.isRead ? 600 : 400 }}
          >
            {message.isRead ? `已读${message.hasReadTime ? ` · ${formatTime(message.hasReadTime)}` : ''}` : '未读'}
          </Typography>
        )}
        {failed && (
          <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', mt: 0.4, maxWidth: 280 }}>
            <Typography variant="caption" color="error" sx={{ display: 'flex', alignItems: 'center', gap: 0.4, fontWeight: 600, textAlign: 'right' }}>
              <ErrorOutlined fontSize="inherit" />未送达 · {failure?.label || '发送失败'}
            </Typography>
            {failure?.reason && (
              <Typography variant="caption" color="text.secondary" sx={{ textAlign: 'right', lineHeight: 1.35 }}>{failure.reason}</Typography>
            )}
          </Box>
        )}
      </Box>
    </Box>
  );
}

function MergeBubble({ message }: { message: MessageData }) {
  const merge = parseJsonObject(message.content);
  const title = typeof merge?.title === 'string' && merge.title ? merge.title : '聊天记录';
  const abstracts = Array.isArray(merge?.abstractList) ? merge.abstractList.map((v) => String(v)).filter(Boolean) : [];
  const items = Array.isArray(merge?.multiMessage) ? (merge.multiMessage as Record<string, unknown>[]) : [];
  const [open, setOpen] = useState(false);
  return (
    <>
      <Box
        component="button"
        type="button"
        data-testid="merge-message"
        onClick={(e) => { e.stopPropagation(); setOpen(true); }}
        sx={{ display: 'block', width: '100%', minWidth: 185, maxWidth: 260, p: 0, border: 0, bgcolor: 'transparent', color: 'inherit', textAlign: 'left', cursor: 'pointer', font: 'inherit' }}
      >
        <Typography variant="body2" sx={{ fontWeight: 650, mb: 0.5 }} noWrap>{title}</Typography>
        {abstracts.slice(0, 3).map((line, i) => (
          <Typography key={i} variant="caption" sx={{ display: 'block', opacity: 0.82, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{line}</Typography>
        ))}
        {items.length > 3 && <Typography variant="caption" sx={{ display: 'block', opacity: 0.65 }}>还有 {items.length - 3} 条…</Typography>}
        <Typography variant="caption" sx={{ display: 'block', mt: 0.5, opacity: 0.72 }}>聊天记录 · 共 {items.length || abstracts.length} 条 · 点击查看</Typography>
      </Box>
      <Dialog open={open} onClose={() => setOpen(false)} fullWidth maxWidth="xs" onClick={(e) => e.stopPropagation()}>
        <DialogTitle>{title}</DialogTitle>
        <DialogContent dividers>
          {items.length > 0 ? items.map((item, idx) => {
            const content = typeof item.content === 'string' ? item.content : '';
            const type = Number(item.contentType ?? 101);
            const summary = type === 101 ? content : summarizeQuoted(item);
            const sender = String(item.senderNickname || item.sendID || '成员');
            return (
              <Box key={idx} sx={{ py: 0.75, borderBottom: idx < items.length - 1 ? '1px solid' : 0, borderColor: 'divider' }}>
                <Typography variant="caption" color="text.secondary">{sender}{item.sendTime ? ` · ${formatTime(Number(item.sendTime))}` : ''}</Typography>
                <Typography variant="body2" sx={{ mt: 0.25, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{summary || '[消息]'}</Typography>
              </Box>
            );
          }) : <Typography variant="body2" color="text.secondary">该聊天记录暂无明细</Typography>}
        </DialogContent>
        <Box sx={{ display: 'flex', justifyContent: 'flex-end', p: 1.5 }}><Button size="small" onClick={() => setOpen(false)}>关闭</Button></Box>
      </Dialog>
    </>
  );
}

function linkifyText(text: string): ReactNode {
  const parts = text.split(/(https?:\/\/[^\s<>"']+|www\.[^\s<>"']+)/g);
  if (parts.length === 1) return text;
  return parts.map((part, index) => {
    if (/^(https?:\/\/|www\.)/.test(part)) {
      const href = part.startsWith('http') ? part : `https://${part}`;
      return <Link key={index} href={href} target="_blank" rel="noreferrer" underline="always" sx={{ color: 'inherit', wordBreak: 'break-all' }}>{part}</Link>;
    }
    return <FragmentText key={index}>{part}</FragmentText>;
  });
}

function FragmentText({ children }: { children: ReactNode }) {
  return <>{children}</>;
}

/** 取被引用消息的摘要文本 */
function summarizeQuoted(quoted: Record<string, unknown>): string {
  const type = Number(quoted.contentType ?? 0);
  const tk = (elem: unknown, key: string) => {
    const obj = elem as Record<string, unknown> | undefined;
    return typeof obj?.[key] === 'string' ? String(obj[key]) : '';
  };
  switch (type) {
    case 101: {
      const text = tk(quoted.textElem, 'content') || String(quoted.content ?? '');
      return text;
    }
    case 102: return '[图片]';
    case 103: return '[语音]';
    case 104: return '[视频]';
    case 105: return `[文件] ${tk(quoted.fileElem, 'fileName')}`.trim();
    case 106: return tk(quoted.atTextElem, 'text') || String(quoted.content ?? '');
    case 114: return '[引用消息]';
    default: return String(quoted.content ?? '') || '[消息]';
  }
}

function renderContent(message: MessageData, mine: boolean, onLocateMessage?: (clientMsgID: string) => void) {
  switch (message.contentType) {
    case ContentType.TEXT:
      return <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word', lineHeight: 1.55 }}>{linkifyText(decodeTextContent(message.content))}</Typography>;

    case ContentType.AT_TEXT: {
      // 106 是结构化 @ 消息，正文在 JSON 的 text 字段；历史上也有纯文本形态，一并兼容。
      const at = parseAtText(message.content);
      if (!at) return <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>{decodeTextContent(message.content)}</Typography>;
      const atAll = at.atUserList?.includes('AtAllTag');
      const others = (at.atUserList ?? []).filter((id) => id !== 'AtAllTag');
      return (
        <Box sx={{ minWidth: 0 }}>
          <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', fontWeight: 500 }}>{at.text}</Typography>
          {(atAll || others.length > 0) && (
            <Typography variant="caption" sx={{ display: 'block', opacity: 0.78, mt: 0.25 }}>
              {atAll ? '@所有人' : `@ ${others.join('、')}`}
            </Typography>
          )}
        </Box>
      );
    }

    case ContentType.PICTURE: {
      const picture = parsePicture(message.content);
      const src = picture?.sourcePicture?.url || picture?.url;
      return <ImageBubble src={src} alt={picture?.fileName || '图片'} width={picture?.sourcePicture?.width || picture?.width} height={picture?.sourcePicture?.height || picture?.height} />;
    }

    case ContentType.VOICE: {
      const voice = parseVoice(message.content);
      const src = voice?.url || voice?.sourceUrl || (voice as { voiceUrl?: string } | undefined)?.voiceUrl;
      return <VoiceBubble src={src} duration={voice?.duration} mine={mine} />;
    }

    case ContentType.VIDEO: {
      const video = parseVideo(message.content);
      const src = video?.videoUrl || video?.url || (video as { sourceUrl?: string } | undefined)?.sourceUrl;
      return <VideoBubble src={src} poster={video?.snapshotUrl} duration={video?.duration} />;
    }

    // 150 只用于兼容历史脏数据，新消息统一使用 105。
    case ContentType.FILE:
    case 150: {
      const file = parseFile(message.content);
      const src = file?.url || file?.fileUrl || file?.sourceUrl || (file as { filePath?: string } | undefined)?.filePath;
      return <FileBubble name={file?.fileName} size={file?.fileSize} src={src} mine={mine} />;
    }

    case ContentType.CARD: {
      const card = parseCard(message.content);
      return (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, minWidth: 170 }}>
          <Avatar src={card?.faceURL} sx={{ width: 38, height: 38 }}>{(card?.nickname || card?.userID || '?').slice(0, 1)}</Avatar>
          <Box sx={{ minWidth: 0 }}>
            <Typography variant="caption" sx={{ opacity: 0.7, display: 'block' }}>个人名片</Typography>
            <Typography variant="body2" style={{ fontWeight: 600 }} noWrap>{card?.nickname || card?.userID || '名片'}</Typography>
            {card?.userID ? <Typography variant="caption" sx={{ opacity: 0.75 }}>ID: {card.userID}</Typography> : null}
          </Box>
        </Box>
      );
    }

    case ContentType.LOCATION: {
      const location = parseLocation(message.content);
      const lat = Number(location?.latitude);
      const lng = Number(location?.longitude);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return <Typography variant="body2">[位置]</Typography>;
      return (
        <Box sx={{ minWidth: 180 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
            <PlaceOutlined fontSize="small" />
            <Typography variant="body2" style={{ fontWeight: 600 }} noWrap>{location?.description || '位置'}</Typography>
          </Box>
          <Typography variant="caption" sx={{ opacity: 0.75, display: 'block', mt: 0.25 }}>{lat.toFixed(5)}, {lng.toFixed(5)}</Typography>
          <Link href={`https://uri.amap.com/marker?position=${lng},${lat}`} target="_blank" rel="noreferrer" underline="hover" sx={{ display: 'inline-block', mt: 0.5, fontSize: 13 }}>查看地图</Link>
        </Box>
      );
    }

    case ContentType.MERGER:
      return <MergeBubble message={message} />;

    case ContentType.REVOKE: {
      const text = decodeTextContent(message.content);
      return <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>{text || '[消息已撤回]'}</Typography>;
    }

    case ContentType.QUOTE: {
      const quote = parseJsonObject(message.content);
      // 兼容 SDK quoteElem 真实结构：{ text, quoteMessage: MsgStruct }
      const elem = (quote?.quoteElem && typeof quote.quoteElem === 'object' ? quote.quoteElem : quote) as Record<string, unknown> | undefined;
      const text = typeof elem?.text === 'string' ? elem.text : '';
      const quoted = elem?.quoteMessage as Record<string, unknown> | undefined;
      const quotePreviewText = typeof elem?.quoteText === 'string' && elem.quoteText
        ? elem.quoteText
        : quoted ? summarizeQuoted(quoted) : '';
      const quoteSender = quoted ? String(quoted.senderNickname || quoted.sendID || '') : '';
      const quotedID = quoted && typeof quoted.clientMsgID === 'string' ? quoted.clientMsgID : '';
      const canLocate = Boolean(quotedID && onLocateMessage);
      return (
        <Box sx={{ minWidth: 140 }}>
          {quotePreviewText && (
            <Box
              component={canLocate ? 'button' : 'div'}
              type={canLocate ? 'button' : undefined}
              aria-label={canLocate ? '定位被引用的原消息' : undefined}
              onClick={canLocate ? (e: ReactMouseEvent) => { e.stopPropagation(); onLocateMessage?.(quotedID); } : undefined}
              sx={{
                display: 'block', width: '100%', p: 0, border: 0, bgcolor: 'transparent', color: 'inherit', font: 'inherit', textAlign: 'left',
                borderLeft: '3px solid', borderColor: 'currentColor', pl: 0.9, mb: 0.6, opacity: 0.82,
                cursor: canLocate ? 'pointer' : 'default',
                '&:hover': canLocate ? { opacity: 1, textDecoration: 'underline' } : undefined,
              }}
            >
              <Typography variant="caption" sx={{ display: 'block', fontWeight: 600 }} noWrap>{quoteSender ? `${quoteSender}：` : '引用消息'}</Typography>
              <Typography variant="caption" sx={{ display: '-webkit-box', whiteSpace: 'pre-wrap', overflow: 'hidden', textOverflow: 'ellipsis', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' }}>{quotePreviewText}</Typography>
            </Box>
          )}
          <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{text || '[引用消息]'}</Typography>
        </Box>
      );
    }

    case ContentType.ADVANCED_TEXT:
    case ContentType.MARKDOWN_TEXT:
    case ContentType.COMMON:
      return <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{decodeTextContent(message.content)}</Typography>;

    case ContentType.CUSTOM: {
      const sticker = parseSticker(message.content);
      if (sticker) {
        // 表情当裸素材展示：无背景、无圆角裁切，动图保持原始动效（与 Android/iOS 一致）
        return <StickerImage sticker={sticker} />;
      }
      const custom = parseJsonObject(message.content);
      const label = typeof custom?.customType === 'string' ? custom.customType : '';
      return <Typography variant="body2">{label ? `[自定义消息: ${label}]` : '[自定义消息]'}</Typography>;
    }

    default:
      return <Typography variant="body2">[暂不支持的消息类型 {message.contentType}]</Typography>;
  }
}

/** 通话记录：居中的小胶囊，接通过的显示时长，未接通按状态用红色提示 */
function CallRecordLine({ message }: { message: MessageData }) {
  const record = parseCallRecord(message.content);
  const isVideo = message.contentType === ContentType.VIDEO_CALL || record?.callType === 'video';
  const status = callRecordStatusText(record);
  const missed = record?.status !== 'completed';
  const duration = record?.status === 'completed' && record.duration ? formatCallRecordDuration(record.duration) : '';
  return (
    <Box sx={{ display: 'flex', justifyContent: 'center', my: 1, px: 2 }}>
      <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75, px: 1.5, py: 0.55, borderRadius: 99, bgcolor: 'action.hover', maxWidth: '85%' }}>
        {isVideo
          ? <VideocamOutlined sx={{ fontSize: 17, color: missed ? 'error.main' : 'text.secondary' }} />
          : <CallOutlined sx={{ fontSize: 17, color: missed ? 'error.main' : 'text.secondary' }} />}
        <Typography variant="caption" sx={{ fontWeight: 650 }}>{isVideo ? '视频通话' : '语音通话'}</Typography>
        {status && <Typography variant="caption" color={missed ? 'error.main' : 'text.secondary'}>{status}</Typography>}
        {duration && <Typography variant="caption" color="text.secondary" sx={{ fontVariantNumeric: 'tabular-nums' }}>{duration}</Typography>}
        <Typography variant="caption" color="text.secondary" sx={{ opacity: 0.65 }}>{formatTime(message.sendTime)}</Typography>
      </Box>
    </Box>
  );
}

let activeMedia: HTMLMediaElement | null = null;

function claimMedia(el: HTMLMediaElement): void {
  if (activeMedia && activeMedia !== el) {
    try { activeMedia.pause(); } catch { /* ignore */ }
  }
  activeMedia = el;
}

function releaseMedia(el: HTMLMediaElement): void {
  if (activeMedia === el) activeMedia = null;
}

function ImageBubble({ src, alt, width, height }: { src?: string; alt: string; width?: number; height?: number }) {
  const [state, setState] = useState<'loading' | 'ok' | 'err'>(src ? 'loading' : 'err');
  const [open, setOpen] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [rotate, setRotate] = useState(0);
  const [natural, setNatural] = useState<{ width: number; height: number } | null>(null);
  useEffect(() => { setState(src ? 'loading' : 'err'); setZoom(1); setRotate(0); setNatural(null); }, [src]);
  const reset = () => { setZoom(1); setRotate(0); };
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === '+' || e.key === '=') setZoom((z) => Math.min(4, +(z + 0.25).toFixed(2)));
      if (e.key === '-') setZoom((z) => Math.max(0.25, +(z - 0.25).toFixed(2)));
      if (e.key === '0') reset();
      if (e.key.toLowerCase() === 'r') setRotate((r) => (r + 90) % 360);
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  if (!src || state === 'err') {
    return (
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, px: 1.5, py: 1, borderRadius: 2, bgcolor: 'action.hover', color: 'text.secondary' }}>
        <BrokenImageOutlined fontSize="small" />
        <Typography variant="body2">[{alt} · 加载失败]</Typography>
      </Box>
    );
  }
  const IMAGE_MAX_W = 260;
  const IMAGE_MAX_H = 280;
  const sourceDims = natural ?? (width && height && width > 0 && height > 0 ? { width, height } : null);
  const scale = sourceDims ? Math.min(1, IMAGE_MAX_W / sourceDims.width, IMAGE_MAX_H / sourceDims.height) : null;
  // 按图片真实比例收缩到最大 260x280，不再用小图/横图固定 minWidth/minHeight 撑出空白区域
  const boxWidth = sourceDims && scale ? Math.max(1, Math.round(sourceDims.width * scale)) : 220;
  const boxHeight = sourceDims && scale ? Math.max(1, Math.round(sourceDims.height * scale)) : 140;
  return (
    <>
      <Box
        data-testid="image-bubble"
        sx={{
          position: 'relative', borderRadius: 2.5, overflow: 'hidden',
          bgcolor: state === 'ok' ? 'transparent' : 'action.hover',
          width: boxWidth, maxWidth: '100%', aspectRatio: `${boxWidth} / ${boxHeight}`, height: 'auto', lineHeight: 0,
          boxShadow: '0 1px 2px rgba(0,0,0,.12)', flexShrink: 0,
        }}
      >
        {state === 'loading' && (
          <Box sx={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center' }}><CircularProgress size={22} /></Box>
        )}
        <Box component="img" src={src} alt={alt} loading="lazy"
          onLoad={(e) => {
            const img = e.currentTarget;
            if (img.naturalWidth > 0 && img.naturalHeight > 0) setNatural({ width: img.naturalWidth, height: img.naturalHeight });
            setState('ok');
          }}
          onError={() => setState('err')} onClick={() => setOpen(true)}
          sx={{ display: 'block', width: '100%', height: '100%', objectFit: 'contain', cursor: 'zoom-in', opacity: state === 'loading' ? 0 : 1 }} />
      </Box>
      <Dialog open={open} onClose={() => setOpen(false)} maxWidth="lg" slotProps={{ paper: { sx: { bgcolor: '#0b0b0b', backgroundImage: 'none', maxWidth: '94vw' } } }}>
        <Box sx={{ bgcolor: '#0b0b0b', display: 'grid', placeItems: 'center', overflow: 'auto', minHeight: 220, maxHeight: '78vh', p: 1 }}>
          <Box component="img" src={src} alt={alt} sx={{ display: 'block', maxWidth: '86vw', maxHeight: '74vh', objectFit: 'contain', transform: `scale(${zoom}) rotate(${rotate}deg)`, transition: 'transform .15s ease', userSelect: 'none' }} />
        </Box>
        <Box sx={{ p: 1, display: 'flex', alignItems: 'center', gap: 0.5, bgcolor: '#0b0b0b', color: '#ddd' }}>
          <Typography variant="caption" noWrap sx={{ pl: 1, flexGrow: 1, minWidth: 0 }}>
            {alt}{width && height ? ` · ${width}×${height}` : ''} · {Math.round(zoom * 100)}%{rotate ? ` · 旋转 ${rotate}°` : ''}
          </Typography>
          <Tooltip title="缩小 (-)"><IconButton aria-label="缩小" size="small" sx={{ color: '#ddd' }} onClick={() => setZoom((z) => Math.max(0.25, +(z - 0.25).toFixed(2)))}><ZoomOut fontSize="small" /></IconButton></Tooltip>
          <Tooltip title="放大 (+)"><IconButton aria-label="放大" size="small" sx={{ color: '#ddd' }} onClick={() => setZoom((z) => Math.min(4, +(z + 0.25).toFixed(2)))}><ZoomIn fontSize="small" /></IconButton></Tooltip>
          <Tooltip title="旋转 90° (R)"><IconButton aria-label="旋转图片" size="small" sx={{ color: '#ddd' }} onClick={() => setRotate((r) => (r + 90) % 360)}><RotateRight fontSize="small" /></IconButton></Tooltip>
          <Tooltip title="还原 (0)"><Button size="small" sx={{ color: '#ddd', minWidth: 0, px: 1 }} onClick={reset}>1:1</Button></Tooltip>
          <Button size="small" component="a" href={src} download={alt} target="_blank" rel="noreferrer" startIcon={<Download />} sx={{ color: '#4da3ff' }}>下载</Button>
        </Box>
      </Dialog>
    </>
  );
}
function VoiceBubble({ src, duration, mine }: { src?: string; duration?: number; mine: boolean }) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [failed, setFailed] = useState(false);
  const [played, setPlayed] = useState(false);
  const [metaDuration, setMetaDuration] = useState(0);
  const bars = useMemo(() => waveformBars(src || ''), [src]);
  const totalMs = duration && duration > 0 ? (duration > 600 ? duration : duration * 1000) : metaDuration * 1000;
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return undefined;
    // StrictMode 开发模式会执行 setup→cleanup→setup；重挂载时补回被清理的 src，避免语音无法播放
    if (src && audio.getAttribute('src') !== src) audio.setAttribute('src', src);
    return () => {
      audio.pause();
      releaseMedia(audio);
      audio.removeAttribute('src');
      audio.load();
    };
  }, [src]);

  if (!src) return <Typography variant="body2">[语音] {formatVoiceSeconds(duration)}</Typography>;

  const toggle = () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (playing) { audio.pause(); return; }
    setFailed(false);
    claimMedia(audio);
    void audio.play().catch(() => setFailed(true));
  };
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, minWidth: 170, maxWidth: 250, py: 0.25 }}>
      <audio
        ref={audioRef}
        src={src}
        preload="metadata"
        onPlay={() => { claimMedia(audioRef.current as HTMLMediaElement); setPlaying(true); setPlayed(true); }}
        onPause={() => setPlaying(false)}
        onEnded={() => { setPlaying(false); setProgress(1); }}
        onTimeUpdate={(e) => {
          const el = e.currentTarget;
          const dur = el.duration && Number.isFinite(el.duration) ? el.duration : totalMs / 1000;
          setProgress(dur ? Math.min(1, el.currentTime / dur) : 0);
        }}
        onLoadedMetadata={(e) => setMetaDuration(e.currentTarget.duration || 0)}
        onError={() => setFailed(true)}
      />
      <IconButton size="small" onClick={toggle} aria-label={playing ? '暂停语音' : played ? '重新播放语音' : '播放语音'} disabled={failed}
        sx={{ width: 34, height: 34, color: 'inherit', bgcolor: mine ? 'rgba(255,255,255,.22)' : 'primary.main', '&:hover': { bgcolor: mine ? 'rgba(255,255,255,.32)' : 'primary.dark' }, ...(mine ? {} : { color: 'primary.contrastText' }) }}>
        {playing ? <Pause fontSize="small" /> : <PlayArrow fontSize="small" />}
      </IconButton>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: '2px', height: 24, flexGrow: 1 }}>
        {bars.map((h, i) => {
          const active = bars.length > 0 && i / bars.length <= progress;
          return (
            <Box key={i} sx={{ width: 2.5, height: `${Math.round(5 + h * 19)}px`, borderRadius: 2, transition: 'background-color .12s',
              bgcolor: active ? (mine ? '#fff' : 'primary.main') : (mine ? 'rgba(255,255,255,.38)' : 'text.disabled') }} />
          );
        })}
      </Box>
      <Typography variant="caption" sx={{ minWidth: 26, textAlign: 'right', opacity: 0.85, fontVariantNumeric: 'tabular-nums' }}>
        {failed ? '播放失败' : (formatVoiceSeconds(totalMs || duration) || '语音')}
      </Typography>
    </Box>
  );
}

function waveformBars(seed: string): number[] {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i += 1) { hash ^= seed.charCodeAt(i); hash = Math.imul(hash, 16777619); }
  const bars: number[] = [];
  for (let i = 0; i < 24; i += 1) {
    hash = Math.imul(hash ^ (hash >>> 15), 2246822519);
    bars.push(((hash >>> 0) % 100) / 100);
  }
  return bars;
}

function VideoBubble({ src, poster, duration }: { src?: string; poster?: string; duration?: number }) {
  const [failed, setFailed] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  useEffect(() => { setFailed(false); }, [src]);
  // 卸载时停止播放并释放媒体资源，避免切会话后视频仍在后台占用解码/网络
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return undefined;
    // StrictMode 开发模式会执行 setup→cleanup→setup；重挂载时补回被清理的 src，避免视频黑屏无法播放
    if (src && video.getAttribute('src') !== src) video.setAttribute('src', src);
    return () => {
      video.pause();
      releaseMedia(video);
      video.removeAttribute('src');
      video.load();
    };
  }, [src]);
  if (!src || failed) {
    return (
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, px: 1.5, py: 1, borderRadius: 2, bgcolor: 'action.hover', color: 'text.secondary' }}>
        <VideoFileOutlined fontSize="small" />
        <Typography variant="body2">[{failed ? '视频播放失败，可能已过期或无权限' : '视频'}{duration ? ` ${Math.round(duration / 1000)} 秒` : ''}]</Typography>
        {src && failed && <Button size="small" component="a" href={src} target="_blank" rel="noreferrer" startIcon={<Download />}>下载</Button>}
      </Box>
    );
  }
  return (
    <Box sx={{ position: 'relative', borderRadius: 2.5, overflow: 'hidden', maxWidth: 290, bgcolor: '#000', boxShadow: '0 1px 3px rgba(0,0,0,.2)' }}>
      <Box component="video" ref={videoRef} src={src} poster={poster} controls playsInline preload="metadata" onError={() => setFailed(true)}
        onPlay={() => { if (videoRef.current) claimMedia(videoRef.current); }}
        sx={{ display: 'block', width: '100%', maxHeight: 300, bgcolor: '#000' }} />
      {duration ? (
        <Typography variant="caption" sx={{ position: 'absolute', left: 8, bottom: 8, px: 0.75, borderRadius: 1, bgcolor: 'rgba(0,0,0,.62)', color: '#fff', pointerEvents: 'none', fontVariantNumeric: 'tabular-nums' }}>
          {formatVoiceSeconds(duration).replace('″', '秒')}
        </Typography>
      ) : null}
      <Tooltip title="下载视频">
        <IconButton component="a" href={src} download target="_blank" rel="noreferrer" size="small" aria-label="下载视频"
          sx={{ position: 'absolute', right: 6, top: 6, color: '#fff', bgcolor: 'rgba(0,0,0,.52)', '&:hover': { bgcolor: 'rgba(0,0,0,.72)' } }}>
          <Download fontSize="small" />
        </IconButton>
      </Tooltip>
    </Box>
  );
}

const FILE_ICONS: Array<{ test: RegExp; icon: ReactNode; color: string }> = [
  { test: /\.(pdf)$/i, icon: <PictureAsPdfOutlined />, color: '#e53935' },
  { test: /\.(docx?|rtf)$/i, icon: <DescriptionOutlined />, color: '#1e88e5' },
  { test: /\.(xlsx?|csv)$/i, icon: <TableChartOutlined />, color: '#2e7d32' },
  { test: /\.(pptx?)$/i, icon: <DescriptionOutlined />, color: '#ef6c00' },
  { test: /\.(mp3|wav|flac|aac|m4a|ogg)$/i, icon: <AudioFileOutlined />, color: '#8e24aa' },
  { test: /\.(mp4|mov|avi|mkv|webm)$/i, icon: <VideoFileOutlined />, color: '#00897b' },
  { test: /\.(zip|rar|7z|tar|gz)$/i, icon: <ArchiveOutlined />, color: '#a1887f' },
  { test: /\.(js|ts|tsx|json|go|rs|py|java|html|css|md|sh|yml|yaml)$/i, icon: <CodeOutlined />, color: '#546e7a' },
];

function FileBubble({ name, size, src, mine }: { name?: string; size?: number; src?: string; mine: boolean }) {
  const fileName = name || '文件';
  const ext = fileName.includes('.') ? fileName.split('.').pop() || '' : '';
  const matched = FILE_ICONS.find((item) => item.test.test(fileName));
  const icon = matched?.icon ?? <InsertDriveFileOutlined />;
  const iconColor = matched?.color ?? '#607d8b';
  const [state, setState] = useState<'idle' | 'downloading' | 'done' | 'error'>('idle');
  const [progress, setProgress] = useState(0);
  const [errorText, setErrorText] = useState('下载失败，点击重试');
  const download = async (e: ReactMouseEvent) => {
    if (!src) return;
    e.preventDefault();
    e.stopPropagation();
    setState('downloading');
    setProgress(0);
    try {
      if (src.startsWith('blob:') || src.startsWith('data:')) {
        const a = document.createElement('a');
        a.href = src; a.download = fileName; a.click();
      } else {
        const blob = await aimClient.downloadFile(src, (percent) => setProgress(percent));
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url; a.download = fileName;
        document.body.appendChild(a); a.click(); a.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 5000);
      }
      setProgress(100);
      setState('done');
    } catch (error) {
      // 对象存储重定向后的预签名地址未配置 CORS 时，XHR 读取会被浏览器拦截；
      // 此时回退为浏览器原生下载（依赖服务端 Content-Disposition: attachment），避免文件永远下载失败。
      const status = (error as { response?: { status?: number } } | null)?.response?.status;
      const noResponse = !(error as { response?: unknown } | null)?.response;
      if (noResponse && navigator.onLine) {
        try {
          await fetch(src, { method: 'HEAD', mode: 'no-cors', cache: 'no-store' });
          const a = document.createElement('a');
          a.href = src; a.download = fileName; a.rel = 'noreferrer';
          document.body.appendChild(a); a.click(); a.remove();
          setProgress(100);
          setState('done');
          return;
        } catch { /* 网络不可用时仍展示失败态，允许点击重试 */ }
      }
      setErrorText(status === 403 || status === 404 ? '文件已过期或无权限，点击重试' : noResponse && !navigator.onLine ? '网络不可用，点击重试' : '下载失败，点击重试');
      setState('error');
    }
  };
  const body = (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, minWidth: 210, maxWidth: 280 }}>
      <Box sx={{ width: 42, height: 42, borderRadius: 2, display: 'grid', placeItems: 'center', flexShrink: 0,
        bgcolor: mine ? 'rgba(255,255,255,.18)' : 'action.hover', color: mine ? 'inherit' : iconColor }}>
        {icon}
      </Box>
      <Box sx={{ minWidth: 0, flexGrow: 1 }}>
        <Typography variant="body2" sx={{ fontWeight: 600, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden', wordBreak: 'break-all' }}>{fileName}</Typography>
        <Typography variant="caption" sx={{ opacity: 0.75, display: 'block', mt: 0.2 }}>
          {state === 'downloading' ? `下载中 ${progress}%` : state === 'error' ? errorText : state === 'done' ? '已下载 · 点击可再次下载' : ([ext.toUpperCase(), formatFileSize(size)].filter(Boolean).join(' · ') || '文件')}
        </Typography>
      </Box>
      {state === 'downloading' ? <CircularProgress size={18} color="inherit" /> : state === 'error' ? <Replay fontSize="small" color="inherit" /> : state === 'done' ? <Downloading fontSize="small" /> : src ? <Download fontSize="small" sx={{ opacity: 0.8, flexShrink: 0 }} /> : null}
    </Box>
  );
  const canPreview = Boolean(src) && /\.(pdf|png|jpe?g|gif|webp|txt|md|csv)$/i.test(fileName);
  if (!src) return body;
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
      <Box component="a" href={src} target="_blank" rel="noreferrer" download={fileName} title={`下载 ${fileName}`} onClick={(e) => void download(e)}
        sx={{ textDecoration: 'none', color: 'inherit', display: 'block', flexGrow: 1, minWidth: 0, '&:hover': { opacity: 0.9 } }}>
        {body}
      </Box>
      {canPreview && (
        <Tooltip title="在浏览器新标签页中预览">
          <IconButton size="small" aria-label="预览文件" component="a" href={src} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} sx={{ color: 'inherit', opacity: 0.75 }}>
            <OpenInNew fontSize="small" />
          </IconButton>
        </Tooltip>
      )}
    </Box>
  );
}

