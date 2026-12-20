// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SoundPlayer } from '../../src/services/soundPlayer';

class FakeAudio {
  static instances: FakeAudio[] = [];
  static playImpl: (this: FakeAudio) => Promise<void> = () => Promise.resolve();
  src: string;
  preload = '';
  muted = false;
  volume = 1;
  loop = false;
  currentTime = 0;
  paused = true;
  playCalls = 0;
  pauseCalls = 0;

  constructor(src = '') {
    this.src = src;
    FakeAudio.instances.push(this);
  }

  setAttribute(name: string, value: string) {
    (this as unknown as Record<string, string>)[name] = value;
  }

  load() { /* fake */ }

  play() {
    this.playCalls += 1;
    this.paused = false;
    return FakeAudio.playImpl.call(this);
  }

  pause() {
    this.pauseCalls += 1;
    this.paused = true;
  }
}

function flush() {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

describe('SoundPlayer 提示音播放与自动播放解锁', () => {
  let player: SoundPlayer;

  beforeEach(() => {
    FakeAudio.instances = [];
    FakeAudio.playImpl = () => Promise.resolve();
    vi.stubGlobal('Audio', FakeAudio);
    player = new SoundPlayer();
  });

  afterEach(() => {
    player.dispose();
    vi.unstubAllGlobals();
  });

  it('预加载移动端 message.wav 与 live.wav 资源路径', () => {
    player.init();
    const sources = FakeAudio.instances.map((audio) => audio.src);
    expect(sources).toHaveLength(2);
    expect(sources[0]).toMatch(/\/sounds\/message\.wav$/);
    expect(sources[1]).toMatch(/\/sounds\/live\.wav$/);
    expect(FakeAudio.instances.every((audio) => audio.preload === 'auto')).toBe(true);
  });

  it('首次用户手势解锁音频并播放新消息提示音', async () => {
    player.init();
    window.dispatchEvent(new Event('pointerdown'));
    await player.unlock();
    expect(player.getState().unlocked).toBe(true);

    const ok = await player.playMessage();
    expect(ok).toBe(true);
    const messageAudio = FakeAudio.instances[0];
    expect(messageAudio.loop).toBe(false);
    expect(messageAudio.volume).toBeCloseTo(0.85);
    expect(player.getState().lastPlayed?.kind).toBe('message');
    expect(player.getState().lastError).toBe('');
  });

  it('播放被自动播放策略拦截时记录待播，并在用户手势后自动补播', async () => {
    FakeAudio.playImpl = () => Promise.reject(new DOMException('play() failed', 'NotAllowedError'));
    player.init();

    const first = await player.playMessage();
    expect(first).toBe(false);
    await flush();
    expect(player.getState().pendingMessage).toBe(true);
    expect(player.getState().unlocked).toBe(false);
    expect(player.getState().lastError).toContain('等待用户点击或按键后解锁音频播放');

    FakeAudio.playImpl = () => Promise.resolve();
    window.dispatchEvent(new Event('keydown'));
    await player.unlock();
    await flush();

    expect(player.getState().pendingMessage).toBe(false);
    expect(player.getState().lastPlayed?.kind).toBe('message');
  });

  it('来电铃声循环播放 live.wav，同一 callID 去重，停止后复位', async () => {
    player.init();
    const liveAudio = FakeAudio.instances[1];

    expect(await player.playRingtone('call-1')).toBe(true);
    expect(liveAudio.loop).toBe(true);
    expect(player.getState().ringingCallID).toBe('call-1');
    const callsAfterFirst = liveAudio.playCalls;

    expect(await player.playRingtone('call-1')).toBe(true);
    expect(liveAudio.playCalls).toBe(callsAfterFirst);

    player.stopRingtone();
    expect(liveAudio.loop).toBe(false);
    expect(liveAudio.paused).toBe(true);
    expect(liveAudio.currentTime).toBe(0);
    expect(player.getState().ringingCallID).toBe('');
  });

  it('设置页试听 live.wav 只播放一次，不进入循环振铃状态', async () => {
    player.init();
    expect(await player.preview('live')).toBe(true);
    const liveAudio = FakeAudio.instances[1];
    expect(liveAudio.loop).toBe(false);
    expect(player.getState().ringingCallID).toBe('');
    expect(player.getState().lastPlayed?.kind).toBe('live');
  });
});