# AIM Web 提示音、系统通知与截图发送改造报告

本轮全部在 Web 端完成，**未修改 SDK**（因此无需新增 SDK 改动授权）。开发服务器 `http://127.0.0.1:5173` 已通过 HMR 加载最新代码，可直接打开验证。

## 1. 移动端提示音资源对齐

从 Android 移动端仓库 `D:\temp\im\chat\app\src\main\res\raw\` 复制真实资源到 Web 静态目录：

| 资源 | Web 路径 | 大小 | 解码时长 | 使用场景 |
| --- | --- | --- | --- | --- |
| `message.wav` | `/sounds/message.wav` | 80,044 字节 | 约 0.91s | 收到新消息单次提示音 |
| `live.wav` | `/sounds/live.wav` | 190,044 字节 | 约 4.31s | 语音/视频来电循环振铃 |

资源随 `public/sounds/` 一起进入生产构建（已确认 `dist/sounds/` 包含两个文件）。

## 2. “之前无法播放声音”的排查与修复

### 根因

原 `AppShell.tsx` 中的 `playNotificationSound()` 使用 Web Audio 实时合成 880Hz 正弦波：

1. 每次提醒都 `new AudioContext()`，在浏览器自动播放策略下新建上下文处于 `suspended`，代码未调用 `resume()`，音频节点实际不发声；
2. `catch {}` 静默吞掉异常，且从未加载移动端 `message.wav` / `live.wav`；
3. 没有利用用户手势解锁播放权限，也没有待播队列重试。

### 修复方案

新增 `src/services/soundPlayer.ts`：

- 使用 `HTMLAudioElement` 预加载真实移动端 WAV 资源，支持循环与单次播放；
- 在 `AppShell` 挂载时安装全局 `pointerdown` / `keydown` / `touchstart` 捕获监听，首次用户手势内用静音播放解锁音频元素；
- 若播放仍被浏览器拦截（`NotAllowedError`），**不会误将已解锁置为 true**，而是记录 `pendingMessage` / `pendingRingCallID` 与错误信息，等下一次真实用户手势自动补播；
- 设置页首次进入直接点“试听”也先等待解锁完成再播放，避免与静音预热竞态；
- `stopRingtone()` 仅在确实处于来电振铃状态时停止，避免 RTC 轮询空列表把“试听”铃声误停；
- 暴露 `getState()` 诊断信息（解锁状态、当前播放、currentTime、时长、错误）便于排查。

### 提示音触发规则

- 新消息：`message` 事件 → `AppShell.handleIncomingNotification` → `soundPlayer.playMessage()`；保留原有去重（`clientMsgID` / 发送者+时间+类型）、5 分钟历史过滤、自己发送忽略、免打扰会话忽略；当前会话且页面聚焦可见时不响。
- 语音/视频来电：RTC incoming 轮询 → `useRtcCall` 的 `incoming` / `incomingCall` 事件 → `AppShell` 订阅回调 → `soundPlayer.playRingtone(callID)` 循环播放 `live.wav`，同一 `callID` 去重。
- 停止振铃：接听/发起通话（`call` 事件非空）、拒绝/对方取消/超时（`incoming` 列表不再包含振铃来电）或页面退出登录/卸载时自动停止。

## 3. 浏览器后台场景系统通知

新增 `src/services/systemNotify.ts`：

- `isPageBackgrounded()`：`document.hidden || !document.hasFocus()`，覆盖切换标签页、浏览器最小化、窗口失焦；
- `showSystemNotification()`：仅在已授权 `Notification.permission === 'granted'` 时调用浏览器 `new Notification(...)`；
- 新消息通知：
  - 内容受“通知显示消息预览”控制；标题为会话展示名或 `AIM`，正文为消息预览或“你收到一条新消息”；
  - `tag` 为会话 ID，同会话通知自动替换；
  - 已播放 `message.wav` 时设置 `silent: true`，避免系统默认提示音与 WAV 双响；
  - 点击通知聚焦窗口并跳转到 `?c=<conversationID>` 对应会话；
- 来电通知：后台收到来电时标题为“语音来电”/“视频来电”，正文展示呼叫方用户 ID，`tag` 为 `call-<callID>`，点击聚焦窗口；
- 设置页进入/返回时同步刷新 `Notification.permission`；申请通知权限仍由设置页“开启通知权限”按钮在用户手势中触发。

## 4. 设置页提示音开关与试听

`src/stores/ui.ts` 新增 `ringSoundEnabled`（localStorage key `aim.sound.ring`，默认开启）。

`SettingsPage.tsx` 的“通知与提醒”区域：

- 新消息提示音：显示移动端同款 `message.wav` 说明，提供“试听”按钮与开关；
- 语音/视频来电铃声：显示循环播放 `live.wav` 及停止条件说明，提供“试听”按钮与开关；
- 试听失败时在 Snackbar 展示具体音频错误，不再静默失败；
- 桌面通知说明更新为切标签页/最小化/失焦场景。

## 5. 输入框旁微信风格截图发送

新增 `src/features/chat/ScreenshotDialog.tsx`，并在 `ChatPanel.tsx` 输入框工具栏“发送图片”旁增加截图按钮（`ScreenshotOutlined` 图标，`aria-label="截图发送"`）：

1. 点击按钮调用浏览器 `navigator.mediaDevices.getDisplayMedia({ video, audio: false })`，由浏览器原生选择器选择屏幕 / 窗口 / 标签页；
2. 全屏深色截图浮层实时显示捕获画面，按住拖动框选区域（含暗化遮罩、主题色选区边框）；
3. 点击“截取选区”按 `object-fit: contain` 实际画面区域精确映射到源视频像素，绘制到 Canvas 并生成 PNG 文件 `screenshot-<时间>.png`；
4. 进入预览步骤，可“重新截图”“取消”或“发送截图”；
5. 发送时复用现有 `upload(file, 'image')` → `buildPictureContent` → 图片消息发送到当前会话；
6. 关闭、发送、浏览器判定“停止共享”时均停止屏幕捕获轨道并释放预览 URL；
7. 不支持的浏览器 / 非安全上下文给出明确提示；用户取消原生选择器不误报错误；移动端窄屏按钮自动换行布局兼容。

## 6. 验证结果

| 验证项 | 结果 |
| --- | --- |
| `npm test -- --run` | 8 个测试文件 / 29 个测试全部通过（新增 `tests/unit/soundPlayer.test.ts` 5 项） |
| `npm run build` | 通过（tsc + vite build + pages fallback） |
| `npm run lint` | 0 errors（80 条既有 warning，无新增 error） |
| Playwright E2E `reports/verify-sound-notify-screenshot.mjs` | 7/7 通过 |

E2E 覆盖：

1. 双账号登录并准备单聊；
2. `/sounds/message.wav`、`/sounds/live.wav` HTTP 200、文件大小与 `RIFF/WAVE` 头正确、浏览器可解码且时长正常；
3. 设置页显示提示音/来电铃声开关与试听；用户手势解锁后真实音频 `play()` 成功、`paused=false`、`currentTime` 持续推进；
4. 真实双账号发消息触发 `message.wav` 与后台系统通知（标题、正文、`tag`、图标、`silent` 正确），点击通知跳转到对应会话；
5. 通过真实 `/api/rtc/get_incoming_calls` 轮询 → `useRtcCall` 事件 → AppShell 回调链路触发 `live.wav` 循环振铃与后台“语音来电”通知，`currentTime` 推进；服务端来电列表为空后铃声停止且 `paused=true`；
6. 截图按钮打开浮层，加载模拟屏幕视频流，拖动框选、生成 599×320 预览图、点击发送后上传为真实图片消息并出现在聊天气泡，屏幕轨道发送后状态为 `ended`；
7. 全程无页面运行时错误。

> 说明：无头浏览器无法直接展示操作系统级通知弹窗，E2E 在已授予浏览器 Notification 权限的前提下注入记录器，验证了通知调用参数、后台判定、静音策略与点击跳转；真实桌面弹窗需用户在设置页点击“开启通知权限”并在系统通知设置中允许浏览器通知。

### 验证截图

- `reports/screenshots/sound-settings.png`：设置页提示音与来电铃声开关/试听
- `reports/screenshots/sound-call-ringing.png`：来电事件触发浮窗与振铃
- `reports/screenshots/screenshot-tool-preview.png`：截图框选后的预览步骤
- `reports/screenshots/screenshot-sent-message.png`：截图作为真实图片消息发送成功

### 验证结果文件

- `reports/sound-notify-screenshot-results.json`
- `reports/verify-sound-notify-screenshot.mjs`

## 7. 改动文件清单

- 新增 `public/sounds/message.wav`
- 新增 `public/sounds/live.wav`
- 新增 `src/services/soundPlayer.ts`
- 新增 `src/services/systemNotify.ts`
- 新增 `src/features/chat/ScreenshotDialog.tsx`
- 新增 `tests/unit/soundPlayer.test.ts`
- 新增 `reports/verify-sound-notify-screenshot.mjs`
- 修改 `src/stores/ui.ts`（`ringSoundEnabled`）
- 修改 `src/components/layout/AppShell.tsx`（提示音初始化、消息/来电事件回调、系统通知）
- 修改 `src/features/profile/SettingsPage.tsx`（铃声开关、试听、权限刷新）
- 修改 `src/features/chat/ChatPanel.tsx`（截图按钮、截图发送流程）