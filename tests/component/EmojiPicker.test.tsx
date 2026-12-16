import { describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach } from 'vitest';
import { EmojiPicker } from '../../src/features/chat/EmojiPicker';

afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe('EmojiPicker 组件', () => {
  it('关闭时不渲染；打开后展示搜索与表情，点击表情触发回调并写入最近使用', () => {
    const onEmoji = vi.fn();
    const { rerender } = render(<EmojiPicker open={false} onEmoji={onEmoji} />);
    expect(screen.queryByTestId('emoji-picker')).toBeNull();

    rerender(<EmojiPicker open onEmoji={onEmoji} />);
    expect(screen.getByTestId('emoji-picker')).toBeTruthy();
    const btn = screen.getByRole('button', { name: '😀' });
    fireEvent.click(btn);
    expect(onEmoji).toHaveBeenCalledWith('😀');
    expect(localStorage.getItem('aim.emoji.recent')).toContain('😀');
  });

  it('支持中文别名搜索，关闭按钮触发 onClose，按 Escape 关闭', () => {
    const onClose = vi.fn();
    render(<EmojiPicker open onEmoji={() => undefined} onClose={onClose} />);
    const input = screen.getByPlaceholderText(/搜索表情/);
    fireEvent.change(input, { target: { value: '笑' } });
    expect(screen.getByRole('button', { name: '😂' })).toBeTruthy();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
    const picker = screen.getByTestId('emoji-picker');
    const buttons = within(picker).getAllByRole('button');
    fireEvent.click(buttons[0]);
    expect(onClose.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it('右键表情可收藏/取消收藏，并持久化收藏列表', () => {
    render(<EmojiPicker open onEmoji={() => undefined} />);
    const btn = screen.getByRole('button', { name: '😀' });
    fireEvent.contextMenu(btn);
    expect(localStorage.getItem('aim.emoji.favorites')).toContain('😀');
    fireEvent.contextMenu(btn);
    expect(JSON.parse(localStorage.getItem('aim.emoji.favorites') || '[]')).not.toContain('😀');
  });
});