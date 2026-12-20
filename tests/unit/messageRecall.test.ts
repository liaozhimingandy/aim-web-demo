import { describe, expect, it } from 'vitest';
import { canRecallMessage, formatRecallRemaining, RECALL_WINDOW_MS, recallRemainingMs } from '../../src/utils/messageRecall';

const now = 1_700_000_000_000;
const base = { sendID: 'me', clientMsgID: 'c1', contentType: 101, sendTime: now - 30_000, status: 'sent' };

describe('messageRecall', () => {
  it('allows the sender to recall within two minutes and rejects expired / other users', () => {
    expect(canRecallMessage(base, 'me', now)).toBe(true);
    expect(canRecallMessage({ ...base, sendTime: now - RECALL_WINDOW_MS }, 'me', now)).toBe(false);
    expect(canRecallMessage(base, 'other', now)).toBe(false);
    expect(canRecallMessage({ ...base, status: 'sending' }, 'me', now)).toBe(false);
    expect(canRecallMessage({ ...base, contentType: 111 }, 'me', now)).toBe(false);
  });

  it('allows recalled quote messages and formats the remaining countdown', () => {
    expect(canRecallMessage({ ...base, contentType: 114 }, 'me', now)).toBe(true);
    expect(recallRemainingMs({ sendTime: now - 30_000 }, now)).toBe(90_000);
    expect(formatRecallRemaining(90_000)).toBe('1:30');
    expect(formatRecallRemaining(1)).toBe('0:01');
    expect(formatRecallRemaining(0)).toBe('');
  });
});