# AIM Web Demo 最终细节优化变更记录

任务：`AIM_WEB_DEMO_FINAL_DETAIL_POLISH`

## 1. 实际新增/完善功能

### 会话与通知
- 会话列表空状态细分：搜索无结果（可清空搜索）、加载失败（可重试）、断网重连中（可刷新）、无会话。
- 会话菜单新增“查看资料”“搜索聊天记录”；保留置顶、标记已读、免打扰、清空本地聊天记录、删除会话及危险操作二次确认。
- 会话摘要支持文本、Emoji、图片、视频、语音、文件、通话记录、系统通知、撤回消息、@ 消息；@ 命中当前用户或 @所有人显示 `[有人@我]`。
- 免打扰会话未读角标改为默认灰色并显示数量，不再简单隐藏为 0。
- 进入含未读会话时显示唯一的“以下为未读消息”分界线；进入前捕获真实未读数定位第一条未读，已读同步后刷新/再次进入消失。
- 桌面通知按消息标识去重、忽略 5 分钟前历史补发，避免重连重复通知；支持“通知显示消息预览”隐私开关。
- 浏览器标签页标题未读数、通知授权、声音提示、当前会话自动已读等沿用并回归通过。

### 消息与输入
- 新增聊天体验设置：Enter 发送（关闭后 Enter 换行、Ctrl/Cmd+Enter 发送）、显示消息时间、显示对方头像；设置修改立即生效并在浏览器偏好中保存。
- 消息时间分隔统一为 `今天 HH:mm` / `昨天 HH:mm` / 本周 `周X HH:mm` / `M月D日 HH:mm` / `YYYY年M月D日 HH:mm`（本地时区）。
- 消息详情改为用户友好字段，不再显示内部协议/数据库字段。
- 消息复制：文本复制正文、文件复制文件名、图片尝试复制图片（成功/失败均有反馈）。
- 多选模式新增全选、复制所选、退出多选，保留已选择数量显示；移动端继承长按菜单入口。
- 发送失败保留输入内容并可恢复引用目标，配合 Snackbar 给出提示。
- 聊天内搜索：关键词高亮 `<mark>`、Enter/Space 打开结果、搜索空态、加载 spinner、错误提示与过期请求取消。
- 全局搜索：结果关键词高亮、清空按钮、无结果状态。
- 群聊 @：通过真实群成员接口加载成员，输入 `@` 或点击“@ 群成员”打开成员选择器，支持搜索、上下键/Enter/Esc、群主/管理员显示 @所有人；发送标准 `AT_TEXT` 消息；接收方命中自己时显示“@了你”突出标记与边框。
- 图片消息：尺寸信息、预览、旋转/还原、加载失败占位、预览按钮 aria-label。
- 视频消息：时长角标、下载按钮、失败提示、播放时与语音互斥并在关闭/卸载时释放资源。
- 语音消息：播放/暂停、进度、已播放状态、重新播放、切换媒体时暂停上一条。
- 文件消息：403/404“已过期或无权限”、离线提示、下载失败重试、浏览器可预览类型入口。

### Emoji、通讯录与设置
- Emoji Picker：新增收藏（右键收藏/取消并持久化）、收藏 Tab、外部点击关闭、方向键网格导航、常用别名、收藏空态提示、按钮语义补齐。
- 通讯录：分组标题点击折叠/展开（`aria-expanded`）、空状态细分、移动端高度适配、星标/发消息按钮 aria-label。
- 设置页：新增“聊天体验”卡片（Enter 发送、显示消息时间、显示对方头像）、通知区新增通知预览开关；更新快捷键说明；诚实标注字号/气泡密度/已读回执因无后端能力未提供。

### 群聊与移动端
- 群成员侧栏按角色排序，群主/管理员标识展示。
- 群聊 @所有人 按当前用户群角色（群主/管理员）控制，不伪造权限。
- 群组页移动端高度适配 `100dvh`，减少移动浏览器工具栏导致的布局问题。

### 修复
- **关键修复**：`public/sdk/aim-db-bridge.js` 的 `mergeRow` 增加字段名去下划线+小写归一化，使 WASM 内核 `updateColumnsConversation` 的 `unread_count` / `latest_msg` 等 snake_case 字段正确更新本地行 `unreadCount` / `latestMsg`；修复已读后刷新页面未读角标重现、未读分界线二次进入仍出现的问题。
- 修复消息详情泄露内部字段问题。
- 修复发送失败后无法保留/恢复输入的问题（在无后续排队消息且输入框为空时恢复）。
- 修复全局/会话内搜索空态与高亮不一致问题。
- 修复 Emoji 面板点击外部不关闭、无法键盘导航问题。
- 修复移动端部分按钮缺少可访问名称与分组折叠语义问题。
- 回归测试脚本兼容性修复：`verify-polish-resilience.mjs` 搜索按钮使用精确名称；`verify-polish-mobile.mjs` / `verify-polish-resilience.mjs` 侧栏导航匹配支持未读角标数字；不改变产品行为。

## 2. 交互改进汇总

- 所有新增/调整的异步操作均有加载或完成反馈；危险操作（清空、删除、撤回、踢人、解散、退出群）保留二次确认。
- 失败操作优先显示普通用户可读提示，不直接展示内部堆栈；Snackbar 统一反馈复制、恢复等轻量操作。
- 弹窗/菜单/Escape 关闭、空列表状态、输入禁用（空文本、发送中避免重复提交）、光标插入位置等继续通过回归。
- 桌面端右键/详情侧栏/消息菜单与移动端长按/触摸菜单保持双入口。
- 未引入多余动画与无关大型依赖。

## 3. 相关代码文件

核心前端：
- `src/stores/ui.ts`
- `src/features/profile/SettingsPage.tsx`
- `src/components/layout/AppShell.tsx`
- `src/utils/format.ts`
- `src/utils/messagePreview.ts`
- `src/features/chat/EmojiPicker.tsx`
- `src/features/conversations/ConversationsPage.tsx`
- `src/features/chat/ChatPanel.tsx`
- `src/components/message/MessageBubble.tsx`
- `src/features/contacts/ContactsPage.tsx`
- `src/features/groups/GroupsPage.tsx`
- `src/features/search/GlobalSearchDialog.tsx`（配合搜索高亮/空态验证）
- `src/utils/friendMeta.ts`（本地好友个性化，非本轮改动但为能力边界依据）

Web 侧 SDK 本地库兼容：
- `public/sdk/aim-db-bridge.js`（`mergeRow` snake_case 字段映射修复）

测试与走查：
- `tests/unit/formatAndPreview.test.ts`
- `tests/component/EmojiPicker.test.tsx`
- `tests/component/MessageBubble.test.tsx`
- `tests/unit/messageContent.test.ts`
- `reports/verify-final-detail.mjs`
- `reports/verify-polish-resilience.mjs`（测试选择器兼容性）
- `reports/verify-polish-mobile.mjs`（测试选择器兼容性）

报告：
- `docs/aim-web-demo-final-detail-audit.md`
- `docs/aim-web-demo-final-detail-changelog.md`
- `docs/aim-web-demo-final-detail-test.md`
- `docs/aim-web-demo-final-detail-acceptance.md`

## 4. 未改变/未新增说明

- 未修改 AIM 协议、Server 业务代码、WebSocket/LiveKit 媒体层。
- 未引入新的大型依赖。
- 未实现且未伪造：Reaction、消息编辑、消息转发、已读回执/群已读成员列表、输入状态、标记未读、服务端好友分组/标签/签名、群主转让完整界面、自定义贴纸管理、Web Push。