/**
 * Web 端提示音播放器（与移动端资源保持一致）：
 * - message.wav：新消息短提示音，单次播放；
 * - live.wav：语音/视频来电铃声，振铃期间循环播放，同一 callID 去重。
 *
 * 浏览器自动播放策略要求页面先有一次用户手势才能播放声音：
 * 这里在首次 pointerdown / keydown / touchstart 时用静音播放“解锁”音频元素，
 * 如果某次播放仍被拦截（NotAllowedError），会记下待播放事件，在下次用户手势后自动补播。
 */

export type SoundKind = 'message' | 'live';

export interface SoundPlayback {
  kind: SoundKind;
  at: number;
  loop: boolean;
}

export interface SoundPlayerState {
  unlocked: boolean;
  ringingCallID: string;
  pendingMessage: boolean;
  pendingRingCallID: string;
  lastPlayed: SoundPlayback | null;
  lastError: string;
  messageSrc: string;
  liveSrc: string;
  messagePaused: boolean | null;
  livePaused: boolean | null;
  messageCurrentTime: number;
  liveCurrentTime: number;
  messageDuration: number;
  liveDuration: number;
}

const SOUND_FILES: Record<SoundKind, string> = {
  message: 'message.wav',
  live: 'live.wav',
};

function soundURL(kind: SoundKind): string {
  const base = import.meta.env.BASE_URL || '/';
  const prefix = base.endsWith('/') ? base : `${base}/`;
  return `${prefix}sounds/${SOUND_FILES[kind]}`;
}

function errorName(error: unknown): string {
  if (error && typeof error === 'object' && 'name' in error) return String((error as { name?: unknown }).name || '');
  return '';
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export class SoundPlayer {
  private audios = new Map<SoundKind, HTMLAudioElement>();
  private initialized = false;
  private unlocked = false;
  private unlocking: Promise<void> | null = null;
  private pendingMessage = false;
  private ringingCallID = '';
  private pendingRingCallID = '';
  private lastPlayed: SoundPlayback | null = null;
  private lastError = '';
  private readonly onGesture = () => { void this.unlock(); };

  init(): void {
    if (this.initialized || typeof window === 'undefined') return;
    this.initialized = true;
    // 预先创建并加载音频，避免第一条消息到达后才开始请求资源导致延迟。
    this.getAudio('message');
    this.getAudio('live');
    window.addEventListener('pointerdown', this.onGesture, { capture: true, passive: true });
    window.addEventListener('keydown', this.onGesture, { capture: true, passive: true });
    window.addEventListener('touchstart', this.onGesture, { capture: true, passive: true });
  }

  dispose(): void {
    if (typeof window !== 'undefined') {
      window.removeEventListener('pointerdown', this.onGesture, { capture: true });
      window.removeEventListener('keydown', this.onGesture, { capture: true });
      window.removeEventListener('touchstart', this.onGesture, { capture: true });
    }
    this.initialized = false;
    this.unlocked = false;
    this.pendingMessage = false;
    this.stopRingtone();
    this.audios.forEach((audio) => {
      audio.pause();
      try { audio.currentTime = 0; } catch { /* 未加载时忽略 */ }
    });
  }

  private getAudio(kind: SoundKind): HTMLAudioElement | null {
    if (typeof Audio === 'undefined') return null;
    const existing = this.audios.get(kind);
    if (existing) return existing;
    try {
      const audio = new Audio(soundURL(kind));
      audio.preload = 'auto';
      audio.setAttribute?.('playsinline', '');
      audio.load?.();
      this.audios.set(kind, audio);
      return audio;
    } catch (error) {
      this.lastError = `创建音频失败：${errorMessage(error)}`;
      return null;
    }
  }

  private async prime(audio: HTMLAudioElement): Promise<boolean> {
    if (audio.loop) return false;
    const previousMuted = audio.muted;
    const previousVolume = audio.volume;
    try {
      audio.muted = true;
      audio.volume = 0;
      audio.currentTime = 0;
      await audio.play();
      audio.pause();
      audio.currentTime = 0;
      return true;
    } catch {
      // 不在用户手势内时静音解锁也会被拦截，必须保持 unlocked=false，等下一次真实手势重试
      return false;
    } finally {
      audio.muted = previousMuted;
      audio.volume = previousVolume;
    }
  }

  /** 在用户手势内调用：解锁自动播放限制并补播被拦截的提示音。 */
  unlock(): Promise<void> {
    if (this.unlocked && !this.pendingMessage && !this.pendingRingCallID) return Promise.resolve();
    if (this.unlocking) return this.unlocking;
    this.unlocking = (async () => {
      try {
        const message = this.getAudio('message');
        const live = this.getAudio('live');
        let primed = !message;
        if (message) primed = await this.prime(message);
        if (!primed) {
          this.lastError = '等待用户点击或按键后解锁音频播放';
          return;
        }
        // 正在振铃时不要用静音播放打断 live 音频；否则顺带解锁 live
        if (live && !this.ringingCallID) await this.prime(live);
        this.unlocked = true;
        this.lastError = '';

        if (this.pendingMessage) {
          this.pendingMessage = false;
          void this.playMessage();
        }
        const pendingCallID = this.pendingRingCallID;
        if (pendingCallID && pendingCallID === this.ringingCallID) {
          const audio = this.getAudio('live');
          if (audio) {
            audio.loop = true;
            audio.muted = false;
            audio.volume = 0.9;
            audio.currentTime = 0;
            try {
              await audio.play();
              this.pendingRingCallID = '';
              this.lastPlayed = { kind: 'live', at: Date.now(), loop: true };
            } catch (error) {
              // 保留 pendingRingCallID，下一次用户手势继续补播
              this.lastError = `来电铃声播放失败：${errorMessage(error)}`;
            }
          }
        }
      } catch (error) {
        this.lastError = `音频解锁失败：${errorMessage(error)}`;
      } finally {
        this.unlocking = null;
      }
    })();
    return this.unlocking;
  }

  async playMessage(): Promise<boolean> {
    const audio = this.getAudio('message');
    if (!audio) return false;
    try {
      audio.loop = false;
      audio.muted = false;
      audio.volume = 0.85;
      try { audio.currentTime = 0; } catch { /* 尚未 metadata 时忽略 */ }
      await audio.play();
      this.lastPlayed = { kind: 'message', at: Date.now(), loop: false };
      this.pendingMessage = false;
      this.lastError = '';
      return true;
    } catch (error) {
      this.lastError = `消息提示音播放失败（${errorName(error) || '未知错误'}）：${errorMessage(error)}`;
      this.pendingMessage = true;
      // 如果页面还没有用户手势，自动尝试 resume 一次；仍失败则等下一次手势补播。
      if (!this.unlocked) void this.unlock();
      return false;
    }
  }

  /** 来电时循环播放 live.wav；重复的 callID 不会重头播放。 */
  async playRingtone(callID: string): Promise<boolean> {
    if (!callID) return false;
    if (this.ringingCallID === callID) return true;
    this.stopRingtone();
    this.ringingCallID = callID;
    const audio = this.getAudio('live');
    if (!audio) return false;
    try {
      audio.loop = true;
      audio.muted = false;
      audio.volume = 0.9;
      try { audio.currentTime = 0; } catch { /* 尚未 metadata 时忽略 */ }
      await audio.play();
      if (this.ringingCallID !== callID) {
        audio.pause();
        return false;
      }
      this.lastPlayed = { kind: 'live', at: Date.now(), loop: true };
      this.pendingRingCallID = '';
      this.lastError = '';
      return true;
    } catch (error) {
      if (this.ringingCallID === callID) this.pendingRingCallID = callID;
      this.lastError = `来电铃声播放失败（${errorName(error) || '未知错误'}）：${errorMessage(error)}`;
      if (!this.unlocked) void this.unlock();
      return false;
    }
  }

  stopRingtone(): void {
    // 只在确实处于来电振铃状态时停止，避免 RTC 轮询空列表把设置页“试听”误停
    if (!this.ringingCallID && !this.pendingRingCallID) return;
    this.ringingCallID = '';
    this.pendingRingCallID = '';
    const audio = this.audios.get('live');
    if (!audio) return;
    audio.pause();
    audio.loop = false;
    try { audio.currentTime = 0; } catch { /* 未加载时忽略 */ }
  }

  /** 设置页试听：在用户点击手势内播放一次，不进入振铃状态。 */
  async preview(kind: SoundKind): Promise<boolean> {
    // 首次交互直接点“试听”时，等待拦截状态下的解锁流程完成，避免被静音预热中断
    if (!this.unlocked) await this.unlock();
    if (kind === 'message') return this.playMessage();
    const audio = this.getAudio('live');
    if (!audio) return false;
    try {
      audio.loop = false;
      audio.muted = false;
      audio.volume = 0.9;
      try { audio.currentTime = 0; } catch { /* 尚未 metadata 时忽略 */ }
      await audio.play();
      this.lastPlayed = { kind: 'live', at: Date.now(), loop: false };
      this.lastError = '';
      return true;
    } catch (error) {
      this.lastError = `来电铃声试听失败（${errorName(error) || '未知错误'}）：${errorMessage(error)}`;
      return false;
    }
  }

  getState(): SoundPlayerState {
    const message = this.audios.get('message');
    const live = this.audios.get('live');
    return {
      unlocked: this.unlocked,
      ringingCallID: this.ringingCallID,
      pendingMessage: this.pendingMessage,
      pendingRingCallID: this.pendingRingCallID,
      lastPlayed: this.lastPlayed,
      lastError: this.lastError,
      messageSrc: message?.src || soundURL('message'),
      liveSrc: live?.src || soundURL('live'),
      messagePaused: message ? message.paused : null,
      livePaused: live ? live.paused : null,
      messageCurrentTime: message?.currentTime || 0,
      liveCurrentTime: live?.currentTime || 0,
      messageDuration: message && Number.isFinite(message.duration) ? message.duration : 0,
      liveDuration: live && Number.isFinite(live.duration) ? live.duration : 0,
    };
  }
}

export const soundPlayer = new SoundPlayer();