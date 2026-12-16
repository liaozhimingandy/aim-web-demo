import {
  ContentType, NOTICE_LABELS, callRecordStatusText, formatCallRecordDuration, isCallRecordType, normalizeTextPayload,
  parseAtText, parseCallRecord, parseCard, parseFile, parseLocation, parseSticker,
} from './messageContent';

/**
 * 会话列表最后一条消息的预览文案。
 * content 是服务端/SDK 存的原样正文（文本不 base64，结构化消息是 JSON 字符串）。
 */
export function conversationPreview(contentType?: number, content?: string, meID?: string): string {
  if (!contentType) return '';
  if (contentType === ContentType.TEXT) return normalizeTextPayload(content ?? '');

  if (contentType === ContentType.AT_TEXT) {
    const at = parseAtText(content ?? '');
    if (!at) return '[@消息]';
    // 只有 atUserList 命中当前用户或 @所有人 时才显示“有人@我”，避免把普通 @ 消息误标成提醒
    const mentionMe = Boolean(meID && at.atUserList?.some((id) => id === meID || id === 'AtAllTag'));
    return mentionMe ? `[有人@我] ${at.text}` : at.text;
  }

  if (isCallRecordType(contentType)) {
    const record = parseCallRecord(content ?? '');
    const kind = contentType === ContentType.VIDEO_CALL || record?.callType === 'video' ? '视频通话' : '语音通话';
    const status = callRecordStatusText(record);
    const duration = record?.status === 'completed' && record.duration ? ` ${formatCallRecordDuration(record.duration)}` : '';
    return `[${kind}]${status ? ` ${status}` : ''}${duration}`;
  }

  if (NOTICE_LABELS[contentType]) return `[${NOTICE_LABELS[contentType]}]`;

  switch (contentType) {
    case ContentType.PICTURE: return '[图片]';
    case ContentType.VOICE: return '[语音]';
    case ContentType.VIDEO: return '[视频]';
    case ContentType.FILE:
    case 150: {
      const file = parseFile(content ?? '');
      return file?.fileName ? `[文件] ${file.fileName}` : '[文件]';
    }
    case ContentType.MERGER: return '[聊天记录]';
    case ContentType.CARD: {
      const card = parseCard(content ?? '');
      return card?.nickname || card?.userID ? `[名片] ${card.nickname || card.userID}` : '[名片]';
    }
    case ContentType.LOCATION: {
      const loc = parseLocation(content ?? '');
      return loc?.description ? `[位置] ${loc.description}` : '[位置]';
    }
    case ContentType.CUSTOM: {
      if (parseSticker(content ?? '')) return '[表情]';
      return '[自定义消息]';
    }
    case ContentType.REVOKE: return '[消息已撤回]';
    case ContentType.QUOTE: return '[引用消息]';
    case ContentType.ADVANCED_TEXT:
    case ContentType.MARKDOWN_TEXT:
    case ContentType.COMMON: {
      const text = normalizeTextPayload(content ?? '');
      return text.trim() ? text : '[消息]';
    }
    default: {
      // 未知类型/新通知类型：有可读正文就展示正文
      const text = normalizeTextPayload(content ?? '');
      return text.trim() ? text : '[消息]';
    }
  }
}