import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MessageBubble } from '../../src/components/message/MessageBubble';
import { ContentType } from '../../src/utils/messageContent';
import type { MessageData } from '../../src/types/aim';

const base = {
  clientMsgID: 'm1', serverMsgID: 's1', sendID: 'u_a', recvID: 'u_b', sessionType: 1,
  sendTime: 1700000000000, status: 'sent', seq: 1,
} as Partial<MessageData>;

const b64 = (text: string) => Buffer.from(text, 'utf8').toString('base64');

afterEach(() => cleanup());

describe('MessageBubble 组件', () => {
  it('服务端撤回/删除通知消息显示为居中系统提示', () => {
    render(<MessageBubble mine={false} message={{ ...base, contentType: 2101, content: '' } as MessageData} />);
    expect(screen.getByText('消息已撤回')).toBeTruthy();
    cleanup();
    render(<MessageBubble mine={false} message={{ ...base, contentType: 2102, content: '' } as MessageData} />);
    expect(screen.getByText('消息已删除')).toBeTruthy();
  });

  it('通话记录消息展示类型、状态与格式化时长', () => {
    const content = b64(JSON.stringify({ callID: 'call-1', callType: 'audio', status: 'completed', duration: 65 }));
    render(<MessageBubble mine message={{ ...base, contentType: ContentType.VOICE_CALL, content } as MessageData} />);
    expect(screen.getByText('语音通话')).toBeTruthy();
    expect(screen.getByText('已结束')).toBeTruthy();
    expect(screen.getByText('1:05')).toBeTruthy();
  });

  it('发送失败消息展示错误提示并可点击重试', () => {
    const onRetry = vi.fn();
    render(
      <MessageBubble
        mine
        onRetry={onRetry}
        message={{ ...base, contentType: ContentType.TEXT, content: '失败消息', status: 'failed', error: '网络异常' } as MessageData}
      />,
    );
    expect(screen.getByText('失败消息')).toBeTruthy();
    const retry = screen.getByRole('button', { name: '重试发送' });
    fireEvent.click(retry);
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('宽图图片消息按原图比例收缩气泡，不再被固定最小高度撑出留白', () => {
    const content = b64(JSON.stringify({ url: 'https://example.com/wide.png', width: 800, height: 100 }));
    render(<MessageBubble mine message={{ ...base, contentType: ContentType.PICTURE, content } as MessageData} />);
    const box = screen.getByTestId('image-bubble');
    const style = getComputedStyle(box);
    expect(style.width).toBe('260px');
    expect(style.aspectRatio.replace(/\s/g, '')).toBe('260/33');
    expect(style.minHeight).not.toBe('80px');
    expect(style.minWidth).not.toBe('120px');
  });

  it('收到命中自己的 @ 消息时突出显示，关闭时间开关后不显示气泡时间', () => {
    const { rerender } = render(
      <MessageBubble mine={false} mentionMe showTime={false} message={{ ...base, contentType: ContentType.TEXT, content: '你好', sendTime: Date.now() } as MessageData} />,
    );
    expect(screen.getByText('@了你')).toBeTruthy();
    expect(screen.queryByText(/刚刚|分钟前|\d{2}:\d{2}/)).toBeNull();
    rerender(<MessageBubble mine={false} message={{ ...base, contentType: ContentType.TEXT, content: '你好', sendTime: Date.now() } as MessageData} />);
    expect(screen.queryByText('@了你')).toBeNull();
  });

  it('表情消息走裸素材渲染：没有气泡背景，素材缺失时给「表情」占位而不是空白', async () => {
    // 新协议表情只带 assetID；测试环境没有 IndexedDB / 登录态，取不到素材，应降级为占位
    const content = b64(JSON.stringify({ customType: 'sticker', assetID: 'aim_anim_gif_01_s01', format: 'gif', altText: '开心旋转' }));
    render(<MessageBubble mine message={{ ...base, contentType: ContentType.CUSTOM, content } as MessageData} />);
    const placeholder = await screen.findByText('表情');
    expect(placeholder.getAttribute('aria-label')).toBe('开心旋转');
    // 表情气泡不应该被套上主色 Paper 背景
    const paper = placeholder.closest('.MuiPaper-root');
    if (paper) expect(getComputedStyle(paper).backgroundColor).not.toMatch(/rgb\(2, 122, 255\)/);
  });
});