import { describe, expect, it } from 'vitest';
import { compareMessageOrder, normalizeSeq, parseSeqBig } from '../../src/utils/message-order';

describe('normalizeSeq', () => {
  it('保留 int64 字符串精度，不转成 Number', () => {
    expect(normalizeSeq('9007199254740993')).toBe('9007199254740993');
    expect(normalizeSeq('9223372036854775807')).toBe('9223372036854775807');
  });

  it('入参已是 number 时无法恢复精度（文档化行为，服务端按字符串下发可避免）', () => {
    // 字面量 9007199254740993 在解析阶段就已变成 9007199254740992。
    expect(normalizeSeq(9007199254740993)).toBe('9007199254740992');
  });

  it('0 / 空 / 非数字视为未分配序列', () => {
    expect(normalizeSeq(0)).toBeUndefined();
    expect(normalizeSeq('0')).toBeUndefined();
    expect(normalizeSeq('')).toBeUndefined();
    expect(normalizeSeq(undefined)).toBeUndefined();
    expect(normalizeSeq('abc')).toBeUndefined();
    expect(normalizeSeq('-1')).toBeUndefined();
  });

  it('去掉前导 0', () => {
    expect(normalizeSeq('00042')).toBe('42');
  });
});

describe('compareMessageOrder', () => {
  it('超过 2^53 的相邻 seq 仍能正确排序', () => {
    // Number('9007199254740993') === 9007199254740992，用 Number 比较会判为相等。
    const a = { seq: '9007199254740992' };
    const b = { seq: '9007199254740993' };
    expect(compareMessageOrder(a, b)).toBe(-1);
    expect(compareMessageOrder(b, a)).toBe(1);
    expect(compareMessageOrder(a, { seq: '9007199254740992' })).toBe(0);
  });

  it('未分配 seq 的本地待发送消息排在有 seq 的消息之后', () => {
    const pending = { seq: undefined, sendTime: 1 };
    const assigned = { seq: '5', sendTime: 999 };
    expect(compareMessageOrder(assigned, pending)).toBe(-1);
    expect(compareMessageOrder(pending, assigned)).toBe(1);
  });

  it('都未分配 seq 时按 sendTime 排序', () => {
    expect(compareMessageOrder({ sendTime: 1 }, { sendTime: 2 })).toBe(-1);
  });

  it('parseSeqBig 对非法值返回 null', () => {
    expect(parseSeqBig('')).toBeNull();
    expect(parseSeqBig('0')).toBeNull();
    expect(parseSeqBig('x')).toBeNull();
  });
});