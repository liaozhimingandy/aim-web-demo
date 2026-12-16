# AIM Web Demo 产品化走查与打磨报告（第二轮）

任务：`AIM_WEB_DEMO_POLISH_AND_ACCEPTANCE`

## 1. 测试环境与方法

- 前端：Vite 开发服务 `http://localhost:5173/`，真实浏览器为 Edge（Playwright `channel: 'msedge'`）。
- 服务端：真实 AIM Server API `http://127.0.0.1:10002`、Gateway `ws://127.0.0.1:10001`、Broker、RustFS、LiveKit 房间 `prod-aim-server-livekit-01`。
- 客户端能力：真实 WASM SDK（Go 内核 + OPFS/IndexedDB 桥），未用 Mock 替代登录、消息、会话、群组、上传下载或 RTC 链路。
- 双用户：A `u_demo_20261217`（演示用户）、B `u_demo2_20261217`（测试好友），A 对 B 的好友备注为「测试好友-备注」。
- 移动端：390×844 与 844×390 浏览器上下文，`isMobile: true`、`hasTouch: true`，长按通过 CDP 真实触摸事件触发。
- RTC 媒体：真实 LiveKit 连接；Chromium fake media device 提供摄像头/麦克风测试轨道，验证真实远端音视频轨与出帧。
- 所有结果保存于 `reports/polish-*-results.json`、`reports/polish-*-run.log`、`reports/screenshots/`。

## 2. 发现的问题

### 2.1 会话与未读

1. **未读角标被本地覆盖值永久压成 0**：`markConversationRead` 写入 `conversationOverrides.unreadCount = 0` 后没有失效；后续收到对方新消息时 `mapConversation` 仍用 0 覆盖 SDK 的未读数，导致会话列表不显示未读角标。已在收到非本人新消息（含离线消息）时清理该覆盖值。
2. **会话事件触发重复刷新与历史回查风暴**：`OnConversationChanged` 先发一次会话事件，又调用 `fillLatestPreviewFromHistory` 再发一次；同时通知类消息（1201–1203、1501–1520、2101/2102）不在「可预览类型」集合中，导致每次刷新都对大量通知类会话重复回查历史。表现为切换会话/输入草稿失焦时列表长时间无响应、URL 已变但页面仍停留在旧会话。已合并为单次事件、通知类型视为可预览、会话列表 invalidate 做 250ms 合并防抖。
3. **会话切换时草稿串会话（真实回归）**：上述刷新风暴使 React Router 的导航提交被持续打断，自动化与用户点击后 UI 仍停留在旧会话，出现私聊草稿显示在群聊/群聊草稿显示在私聊。修复刷新风暴后，切换会话会按会话 ID 正确恢复各自草稿。
4. 历史消息加载/合并、消息发送队列、重复投递去重、搜索 Base64 内容解码、群危险操作二次确认、2101/2102 撤回/删除通知展示等已在第二轮前半段修复并保留。

### 2.2 聊天与媒体

1. **视频/语音消息在开发模式实际不加载**：React `StrictMode` 的 effect `setup → cleanup → setup` 中，`VideoBubble`/`VoiceBubble` 的 cleanup 执行 `pause(); removeAttribute('src'); load()`，第二次 setup 未重新设置 `src`；此前测试仅判断 `!video.paused` 产生假通过。已改为 setup 时检测 `src` 缺失即重新 `setAttribute('src', src)`，卸载时仍释放媒体；并强化真实播放断言（视频等待 `readyState >= 2 && videoWidth > 0` 且播放后 `currentTime > 0.05`，语音 `readyState >= 2 && currentTime > 0.05`）。
2. 移动端长按菜单刚弹出就被同一次抬手事件关闭；改为定时器只记录达标，`touchend` 中 `preventDefault()` 后打开菜单，并清理长按状态。
3. 移动端聊天页输入栏/发送按钮被推到 844px 视口下方（约 879px）；根容器改为 `calc(100dvh - 56px)`（桌面仍 `100vh`）。
4. 横屏 844×390 下 Emoji 面板顶部溢出（y ≈ -79.5）；面板高度改为 `min(360px, calc(100dvh - 190px))`。
5. 附件下载、引用定位高亮、仅本地删除与服务端撤回区分、媒体卸载释放、失败重试等交互在本轮回归中确认通过。

### 2.3 登录态与稳定性

1. **缓存 Token 无效/损坏时卡在启动页约 20 秒**：`WasmAIMClient.connect()` 直接调用 `sdkLogin()`，无效 Token 在 Gateway 反复重连。新增 `preflightSession()`，先用 `/user/get_users_info` 做 8 秒 HTTP 预检：Token 无效返回明确「登录态已失效或 Token 无效（…），请重新登录」，401/403、网络失败、用户不匹配分别给出可读错误，Bootstrap 清理会话回到登录页。
2. **多标签页退出不同步**：`AppShell` 增加 `storage` 事件监听，`aim.session` 被其他标签页清除时当前标签页同步清理并跳转登录页。
3. 多标签页并发消息去重、损坏会话 JSON 自动清理不白屏、WS 断网失败重试与恢复重连均通过真实浏览器验证。

## 3. 修复的问题与修改文件

| 文件 | 修复内容 |
| --- | --- |
| `src/services/aim-wasm/WasmAIMClient.ts` | 缓存 Token 连接前 HTTP 预检；新消息到达清理过期未读覆盖值；通知类消息可预览；`OnConversationChanged` 去重为单次事件，消除重复回查/刷新风暴 |
| `src/features/conversations/ConversationsPage.tsx` | 移动端 `100dvh` 高度；会话列表长按重构；会话事件 invalidate 250ms 防抖与清理 |
| `src/components/layout/AppShell.tsx` | 监听 `storage` 同步跨标签页退出登录 |
| `src/components/message/MessageBubble.tsx` | 修复 StrictMode 下视频/语音 src 被清理后不重设；移动端长按手势修复；保留引用定位、媒体释放与失败重试 |
| `src/features/chat/EmojiPicker.tsx` | 高度适配横屏/软键盘 `min(360px, calc(100dvh - 190px))` |
| `src/features/chat/ChatPanel.tsx` | 第二轮既有修复保留：发送队列、历史合并与同步后刷新、已读/未读、草稿隔离 |
| `src/features/groups/GroupsPage.tsx` | 第二轮既有修复保留：群危险操作二次确认、群资料/公告更新同步 |
| `src/features/search/GlobalSearchDialog.tsx` | 第二轮既有修复保留：搜索内容解码与定位 |
| `src/utils/messageContent.ts`、`src/types/aim.ts` | 第二轮既有修复保留：2101/2102 通知文案、消息内容解析与类型 |
| `package.json`、`vitest.config.ts`、`tests/unit/messageContent.test.ts`、`tests/component/EmojiPicker.test.tsx`、`tests/component/MessageBubble.test.tsx` | 新增 Vitest 测试入口与 9 条单元/组件测试 |
| `reports/verify-polish-core.mjs`、`verify-polish-rtc.mjs`、`verify-polish-mobile.mjs`、`verify-polish-state.mjs`、`verify-polish-resilience.mjs` | 走查脚本与真实播放/移动端/状态/RTC 断言强化 |

## 4. 按用户场景的真实测试结果

全部通过项均使用真实 AIM Server + WASM SDK + 浏览器，详细断言见 `reports/aim-web-demo-regression-report.md`。

- 双用户登录、A 修改 B 的好友备注（改为临时值后恢复），新备注在会话列表/聊天顶部/通讯录/资料卡/聊天详情一致显示。
- 文本、Emoji（光标位置）、连续消息顺序、引用回复同步与点击定位高亮、复制、图片上传预览、视频上传与真实播放、普通文件真实下载及内容校验、语音录制与双端播放、服务端撤回二次确认与双端更新、仅本地删除与服务端撤回区分、删除会话取消保留。
- 群创建、邀请成员、群消息与未读角标/清零、群名称与公告更新、移出成员/解散群/退出群二次确认。
- 语音通话接听/拒绝/挂断、真实远端音频轨、静音；视频通话真实远端视频帧、本地小窗、摄像头/麦克风开关、最大化/还原、挂断；结束后双方生成正式 IM 通话记录。
- 未读消息、会话排序与已清零、自己发送不计未读；消息搜索与历史定位；断网发送失败/错误提示/重试、恢复网络 WS 重连；刷新与重新登录历史保留；非法 Token 拒绝。
- 移动端 390×844/844×390：会话列表↔聊天、返回、Emoji、长按消息菜单、图片预览、视频真实播放并释放、横屏、语音/视频通话界面。
- 多标签页并发登录、消息去重与顺序、跨标签页退出、损坏会话清理。
- 会话切换草稿隔离、会话内搜索、全局搜索定位。

## 5. 最终检查结果概览

- TypeScript：`npx tsc -b` 退出码 0。
- ESLint/oxlint：`npm run lint` 退出码 0（66 warnings，0 errors；主要为生成 SDK 文件与既有规则提示）。
- 单元/组件测试：`npx vitest run` 3 文件 9 用例全部通过（仅覆盖纯函数解析、EmojiPicker 与 MessageBubble 渲染逻辑，不等同真实环境验证）。
- 生产构建：`npm run build` 退出码 0，生成 `dist/` 与 `dist/404.html`；仅提示 chunk 大于 500kB 及 livekit-client 静态/动态混合导入警告。
- 真实浏览器走查：7 个脚本共 **56/56 PASS**（核心 14、群聊 7、韧性 9、RTC 6、移动端 11、状态 6、好友备注修改同步 3），浏览器 `consoleErrors` 均为 0。

## 6. 仍需 SDK/Server 支持或无法在本环境验证

- 真实手机设备/系统软键盘与中文 IME 弹出收缩行为（当前为移动端浏览器上下文 + 模拟触摸/CDP，不是实体手机）。
- 运行时 Token 过期/服务端主动吊销/被顶号的实时推送处理（当前验证了本地无效 Token 与损坏会话恢复）。
- 系统通知权限与后台推送（Web Demo 未接入原生推送）。
- 群多人 RTC 通话界面与并发控制（本轮只验证双人 1v1 语音/视频；群通话属于 SDK/Server 既有能力范围）。
- 真实移动网络切换/弱网抖动（当前用浏览器 offline/online 模拟断网恢复）。
- RustFS 预签名下载缺少 CORS，文件下载前端仍回退原生下载；需服务端补齐 CORS。
- WASM SDK 在错误引用消息/对端原消息本地不存在时的潜在 nil pointer panic，需要 SDK 侧修复，前端已尽量避免构造无效引用。

最终状态：**PARTIAL**（已验证范围内构建与 56 项真实走查全部通过，但以上真实设备/运行时 Token 生命周期/群多人 RTC 等真实环境项尚未验证，不宣称 COMPLETE）。