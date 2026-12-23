import { describe, expect, it } from 'vitest';
import {
  NOTICE_LABELS, buildAtTextContent, callRecordStatusText, decodeTextContent, formatCallRecordDuration,
  isCallRecordType, isNoticeType, normalizeTextPayload, parseAtText, parseCallRecord, parseSticker,
} from '../../src/utils/messageContent';
import { decodeMessageText } from '../../src/services/aim-client/protocol';

const b64 = (text: string) => Buffer.from(text, 'utf8').toString('base64');

describe('messageContent 文本与通知解析', () => {
  it('解码 base64 文本消息，并兼容被包成 {"content":"..."} 的脏数据', () => {
    expect(decodeTextContent(b64('你好 AIM 😀'))).toBe('你好 AIM 😀');
    expect(decodeTextContent(b64(JSON.stringify({ content: '旧客户端正文' })))).toBe('旧客户端正文');
    expect(normalizeTextPayload('{"content":"嵌套正文"}')).toBe('嵌套正文');
    expect(normalizeTextPayload('普通文本')).toBe('普通文本');
  });

  it('服务端撤回/删除通知类型应显示为可读系统提示而不是未知消息', () => {
    expect(NOTICE_LABELS[2101]).toBe('消息已撤回');
    expect(NOTICE_LABELS[2102]).toBe('消息已删除');
    expect(isNoticeType(2101)).toBe(true);
    expect(isNoticeType(2102)).toBe(true);
    expect(isNoticeType(9999)).toBe(false);
  });

  it('通话记录类型、状态和时长格式化', () => {
    expect(isCallRecordType(123)).toBe(true);
    expect(isCallRecordType(124)).toBe(true);
    expect(isCallRecordType(101)).toBe(false);
    expect(callRecordStatusText({ status: 'completed' })).toBe('已结束');
    expect(callRecordStatusText({ status: 'rejected' })).toBe('已拒绝');
    expect(callRecordStatusText({ status: 'missed' })).toBe('未接听');
    expect(callRecordStatusText(undefined)).toBe('');
    expect(formatCallRecordDuration(65)).toBe('1:05');
    expect(formatCallRecordDuration(undefined)).toBe('0:00');
  });

  it('解析服务端通话记录 JSON 与 @ 文本/贴纸负载', () => {
    const record = parseCallRecord(b64(JSON.stringify({ callID: 'c1', callType: 'audio', status: 'completed', duration: 12 })));
    expect(record).toMatchObject({ callID: 'c1', callType: 'audio', status: 'completed', duration: 12 });

    const at = buildAtTextContent('@演示用户 看这里', ['u_demo_20261217']);
    expect(decodeMessageText(at)).toContain('看这里');
    expect(parseAtText(at)).toEqual({ text: '@演示用户 看这里', atUserList: ['u_demo_20261217'] });
    expect(parseAtText('历史纯文本@').text).toBe('历史纯文本@');

    const sticker = b64(JSON.stringify({ customType: 'sticker', url: 'http://localhost/stickers/smile.svg', stickerID: 'smile' }));
    expect(parseSticker(sticker)?.stickerID).toBe('smile');
    expect(parseSticker(b64(JSON.stringify({ customType: 'other', url: 'x' })))).toBeUndefined();
  });

  it('新协议表情只带稳定 assetID（Android/iOS 发送形态）也要能解析', () => {
    // Android/iOS 表情消息不带 url，只有 assetID；Web 端需要靠 assetID 换签名地址后再显示
    const payload = b64(JSON.stringify({ customType: 'sticker', schema: 1, assetID: 'aim_anim_gif_01_s01', format: 'gif', altText: '开心旋转' }));
    const parsed = parseSticker(payload);
    expect(parsed?.assetID).toBe('aim_anim_gif_01_s01');
    expect(parsed?.format).toBe('gif');
    // 既没有 assetID 也没有 url 的脏数据不能当成表情渲染
    expect(parseSticker(b64(JSON.stringify({ customType: 'sticker', stickerID: 'broken' })))).toBeUndefined();
  });
});