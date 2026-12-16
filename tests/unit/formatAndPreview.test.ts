import { describe, expect, it } from 'vitest';
import { formatChatTimestamp } from '../../src/utils/format';
import { conversationPreview } from '../../src/utils/messagePreview';
import { buildAtTextContent } from '../../src/utils/messageContent';

const now = new Date(2026, 11, 17, 15, 30, 0).getTime(); // 2026-12-17 周四 15:30 本地时间

describe('聊天时间与会话预览细节', () => {
  it('聊天时间分隔条按今天/昨天/本周/更早日期展示', () => {
    expect(formatChatTimestamp(new Date(2026, 11, 17, 9, 5).getTime(), now)).toBe('今天 09:05');
    expect(formatChatTimestamp(new Date(2026, 11, 16, 21, 8).getTime(), now)).toBe('昨天 21:08');
    expect(formatChatTimestamp(new Date(2026, 11, 15, 12, 0).getTime(), now)).toBe('周二 12:00');
    expect(formatChatTimestamp(new Date(2026, 11, 1, 8, 0).getTime(), now)).toBe('12月1日 08:00');
    expect(formatChatTimestamp(new Date(2025, 4, 2, 8, 0).getTime(), now)).toBe('2025年5月2日 08:00');
  });

  it('@ 消息只有命中当前用户或 @所有人 时才标记为“有人@我”', () => {
    const payload = buildAtTextContent('@测试好友 请查收', ['u_demo2_20261217']);
    expect(conversationPreview(106, payload, 'u_demo_20261217')).toBe('@测试好友 请查收');
    expect(conversationPreview(106, payload, 'u_demo2_20261217')).toBe('[有人@我] @测试好友 请查收');
    const all = buildAtTextContent('@所有人 开会了', ['AtAllTag']);
    expect(conversationPreview(106, all, 'u_demo_20261217')).toBe('[有人@我] @所有人 开会了');
  });

  it('文件、通话记录、撤回与系统通知摘要可读', () => {
    expect(conversationPreview(105, JSON.stringify({ fileName: '报价单.pdf' }))).toBe('[文件] 报价单.pdf');
    expect(conversationPreview(123, JSON.stringify({ callType: 'audio', status: 'missed' }))).toBe('[语音通话] 未接听');
    expect(conversationPreview(111, '')).toBe('[消息已撤回]');
    expect(conversationPreview(2101, '')).toBe('[消息已撤回]');
    expect(conversationPreview(110, JSON.stringify({ customType: 'sticker', url: 'x' }))).toBe('[表情]');
  });
});