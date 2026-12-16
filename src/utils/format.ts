const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];
const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

function clockTime(d: Date): string {
  return d.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false });
}

function actualDateTime(d: Date, now: Date, withTime = true): string {
  const hm = withTime ? ` ${clockTime(d)}` : '';
  if (d.getFullYear() === now.getFullYear()) return `${d.getMonth() + 1}月${d.getDate()}日${hm}`;
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日${hm}`;
}

function startOfDay(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

/**
 * 相对时间文案（微信风格）：
 * 刚刚 / N分钟前 / N小时前 / 昨天 HH:mm / 周X HH:mm / 超过7天显示实际时间。
 */
export function formatRelativeTime(ts?: number, nowMs = Date.now()): string {
  if (!ts) return '';
  const now = new Date(nowMs);
  const d = new Date(ts);
  const diff = nowMs - ts;
  if (diff < 0) {
    // 时钟偏差导致的未来时间：同一天直接展示时刻
    if (startOfDay(d) === startOfDay(now)) return clockTime(d);
    return actualDateTime(d, now);
  }
  if (diff < MINUTE_MS) return '刚刚';
  if (diff < HOUR_MS) return `${Math.floor(diff / MINUTE_MS)}分钟前`;

  const dayDiff = Math.round((startOfDay(now) - startOfDay(d)) / DAY_MS);
  if (dayDiff <= 0) return `${Math.floor(diff / HOUR_MS)}小时前`;
  if (dayDiff === 1) return `昨天 ${clockTime(d)}`;
  if (dayDiff <= 7) return `周${WEEKDAYS[d.getDay()]} ${clockTime(d)}`;
  return actualDateTime(d, now);
}

/** 会话列表 / 消息气泡上的相对时间（短格式） */
export function formatTime(ts?: number): string {
  if (!ts) return '';
  const nowMs = Date.now();
  const now = new Date(nowMs);
  const d = new Date(ts);
  const diff = nowMs - ts;
  if (diff < 0) {
    if (startOfDay(d) === startOfDay(now)) return clockTime(d);
    return actualDateTime(d, now, false);
  }
  if (diff < MINUTE_MS) return '刚刚';
  if (diff < HOUR_MS) return `${Math.floor(diff / MINUTE_MS)}分钟前`;
  const dayDiff = Math.round((startOfDay(now) - startOfDay(d)) / DAY_MS);
  if (dayDiff <= 0) return `${Math.floor(diff / HOUR_MS)}小时前`;
  if (dayDiff === 1) return '昨天';
  if (dayDiff <= 7) return `周${WEEKDAYS[d.getDay()]}`;
  return actualDateTime(d, now, false);
}

/** 会话列表右侧时间：刚刚 / N分钟前 / 昨天 / 周X / 实际日期 */
export function shortTime(ts?: number): string {
  return formatTime(ts);
}

/**
 * 聊天记录时间分隔条：今天 HH:mm / 昨天 HH:mm / 本周内周X HH:mm / 更早日期。
 * 统一按本地时区展示，避免“刚刚/几分钟前”在历史消息中产生歧义。
 */
export function formatChatTimestamp(ts: number, nowMs = Date.now()): string {
  if (!ts) return '';
  const now = new Date(nowMs);
  const d = new Date(ts);
  const dayDiff = Math.round((startOfDay(now) - startOfDay(d)) / DAY_MS);
  if (dayDiff === 0) return `今天 ${clockTime(d)}`;
  if (dayDiff === 1) return `昨天 ${clockTime(d)}`;
  if (dayDiff > 1 && dayDiff < 7) return `周${WEEKDAYS[d.getDay()]} ${clockTime(d)}`;
  return actualDateTime(d, now);
}

/** 毫秒 → 通话计时 mm:ss（超过 1 小时为 h:mm:ss） */
export function formatDuration(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

export function formatFileSize(bytes?: number): string {
  if (!bytes || bytes < 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}

export function formatVoiceSeconds(duration?: number): string {
  if (!duration || duration <= 0) return '';
  // SDK 语音时长单位是毫秒；少量历史数据存的是秒，这里做一次兜底换算
  const seconds = duration > 600 ? duration / 1000 : duration;
  return `${Math.max(1, Math.round(seconds))}″`;
}