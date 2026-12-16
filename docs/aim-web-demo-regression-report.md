# AIM Web Demo 第二轮回归测试报告

任务：`AIM_WEB_DEMO_POLISH_AND_ACCEPTANCE`

## 1. 回归结论

- 最终源码下类型检查、Lint、Vitest、生产构建均通过。
- 7 个真实浏览器走查脚本全部通过：**56/56 PASS，0 FAIL，0 浏览器 console error**。
- 本轮最后阶段修复了 3 个真实问题并完成回归：
  1. 未读覆盖值 `unreadCount=0` 永久覆盖 SDK 新未读数，导致收到新消息不显示角标（并校正为只在收到非本人新消息/离线消息时清理覆盖值）。
  2. `OnConversationChanged` 双次 emit + 通知类会话重复历史回查 + 会话事件连续 invalidate 造成的刷新风暴，导致会话切换明显延迟甚至 UI 不提交。
  3. 修复后会话切换草稿隔离恢复通过；移动端与 RTC 在最终代码下复跑通过。
- 结论：已验证范围无阻塞性前端功能缺陷；真实设备/运行时 Token 生命周期/群多人 RTC 等未验证项仍如实列为 BLOCKED/NOT RUN，整体状态保持 `PARTIAL`。

## 2. 质量门禁结果

| 检查项 | 命令 | 结果 | 产物 |
| --- | --- | --- | --- |
| TypeScript 类型检查 | `npx tsc -b` | 退出码 0 | `reports/polish-tsc.log` |
| Lint（oxlint） | `npm run lint` | 退出码 0，66 warnings / 0 errors | `reports/polish-lint.log` |
| 单元与组件测试 | `npx vitest run` | 3 files / 9 tests 全通过（17.15s） | `reports/polish-vitest.log` |
| 生产构建 | `npm run build` | 退出码 0；`dist/` 与 `dist/404.html` 生成；仅 chunk 大小与 livekit 静态/动态混合导入警告 | `reports/polish-build.log` |

### 2.1 仅通过 Vitest 单元/组件测试验证的功能

- 文本 Base64/脏数据解码、2101/2102 通知文案、通话状态/时长、通话记录/@/贴纸解析（`tests/unit/messageContent.test.ts`，4 tests）。
- EmojiPicker 显隐、点击回调、最近使用、中文别名搜索、Escape 与关闭按钮（`tests/component/EmojiPicker.test.tsx`，2 tests）。
- MessageBubble 2101/2102 系统提示、通话记录条、失败消息重试按钮回调（`tests/component/MessageBubble.test.tsx`，3 tests）。

这些用例仅验证组件/纯函数逻辑，不替代真实环境走查；对应功能同时已在真实浏览器脚本中验证的，以真实走查为准。

## 3. 真实环境浏览器走查结果（最终代码）

### 3.1 核心功能 `verify-polish-core.mjs`（14/14 PASS）

1. A/B 双用户登录并进入同一私聊。
2. 好友备注在会话列表、聊天顶部、通讯录、资料卡、聊天详情一致显示。
3. Emoji 光标插入位置正确且发送后双端收到。
4. 连续发送消息顺序正确且 B 收到。
5. 引用回复双端同步，点击引用卡片可定位并高亮原消息。
6. 复制消息写入剪贴板并提示。
7. 发送图片：上传、双端展示、预览缩放与关闭。
8. 准备真实 WebM 视频测试素材。
9. 发送视频：上传、双端可播放（真实 `videoWidth>0`、出帧）、切换页面后释放媒体资源。
10. 发送普通文件：B 收到并真实下载，校验文件内容与下载状态。
11. 录制并发送语音消息：双端展示且 B 可真实播放。
12. 服务端撤回有二次确认，双端实时更新为已撤回。
13. 仅本地删除有二次确认，仅 A 本地消失、B 保留。
14. 危险操作：删除会话先弹确认，取消后会话保留。

结果文件：`reports/polish-core-results.json`；截图 `reports/screenshots/polish-*.png`。

### 3.2 群聊 `verify-polish-groups.mjs`（7/7 PASS）

1. 双用户登录。
2. 创建群组并进入群聊。
3. 群主邀请成员：空输入禁用、填写用户 ID 后可邀请且成员列表更新。
4. 群消息：A 发送后 B 会话列表出现未读角标，进入群聊后未读清零、收到消息并可回复，A 收到回复。
5. 群资料：群名称与群公告修改保存，列表与公告展示同步。
6. 群危险操作：移出成员/解散群聊均需二次确认，可取消且不产生副作用。
7. 普通成员退出群组需二次确认，确认后群从成员列表消失。

结果文件：`reports/polish-groups-results.json`。

### 3.3 韧性、搜索与断网重连 `verify-polish-resilience.mjs`（9/9 PASS）

1. 双用户登录并准备私聊。
2. 会话切换时草稿隔离、不串会话（私聊 ↔ 群聊草稿各自恢复）。
3. 会话内搜索 Ctrl+F 并点击结果定位高亮。
4. 全局搜索 Ctrl+K 搜索消息并跳转定位。
5. 未读消息：会话列表角标、排序与进入会话后清零；自己发送不计未读。
6. 断网发送失败有错误与重试，恢复网络后 WS 重连成功并可重试送达。
7. 页面刷新后登录态与历史消息保留。
8. 退出登录清理运行时状态，重新登录后数据恢复。
9. 非法 Token 登录被拒绝且停留在登录页并有错误提示。

结果文件：`reports/polish-resilience-results.json`。

### 3.4 RTC `verify-polish-rtc.mjs`（6/6 PASS，真实 LiveKit + fake media 设备）

1. 双用户登录并进入私聊，RTC 环境可用。
2. 语音通话：B 在好友页收到全局来电浮窗，接听后双端存在真实远端音频轨（`readyState=live`），静音/恢复后挂断，双端窗口关闭。
3. 语音通话结束后生成正式 IM 通话记录（A/B 双方可见）。
4. 语音通话拒绝：来电界面点击拒绝，主叫窗口收起。
5. 视频通话：接听后双端真实视频画面（至少 2 个 video 元素，远端+本地小窗，存在 `videoWidth>0` 且 `readyState>=2` 的帧）、摄像头/麦克风开关、最大化/还原、挂断。
6. 视频通话结束后生成正式 IM 视频通话记录（A/B 双方可见）。

说明：媒体轨道来自 Chromium fake device，但 LiveKit 房间、信令、远端订阅、轨道状态与正式 IM 通话记录均为真实链路。
结果文件：`reports/polish-rtc-results.json`。

### 3.5 移动端 `verify-polish-mobile.mjs`（11/11 PASS，390×844 / 844×390 模拟移动浏览器+触摸）

1. 移动端登录：会话列表全宽展示、无横向溢出、侧栏默认收起。
2. 导航抽屉：汉堡菜单打开、切换好友页后自动关闭、返回消息页。
3. 会话列表→聊天切换：聊天占满视野、输入栏/发送按钮在视口内、无横向溢出。
4. 移动端返回会话列表。
5. Emoji 面板：尺寸不超视口、插入与发送、面板内无横向溢出。
6. 消息长按菜单：CDP 真实触摸长按弹出、回复进入引用态、Escape 取消。
7. 图片预览：弹窗不撑破视口、图片加载成功、Escape 关闭无残留溢出。
8. 视频：气泡宽度不溢出、真实加载播放（`rs:4, vw:160, ct:1.19`）、返回列表后元素卸载释放。
9. 横屏 844×390：聊天栏与 Emoji 面板不溢出且完整可操作。
10. 语音通话界面：控制按钮位于视口内，可挂断。
11. 视频通话界面：真实画面与本地小窗在视口内，摄像头/挂断可见。

结果文件：`reports/polish-mobile-results.json`。

### 3.6 状态与多标签页 `verify-polish-state.mjs`（6/6 PASS）

1. 多标签页：同浏览器新开标签页恢复登录态（`mode=concurrent` 两个标签页同时在线）。
2. B 连续发送 3 条消息，两个标签页各只显示一次且顺序一致，无重复投递。
3. tab1 发送消息，B 只收到一次，tab2 不重复渲染。
4. 本地缓存无效 Token：刷新进入应用时自动清理 `aim.session` 并快速回登录页显示「登录态已失效或 Token 无效（TokenMalformedError），请重新登录」。
5. 损坏的本地会话 JSON：自动清理并回登录页，不白屏。
6. tab1 退出登录后 tab2 通过 `storage` 事件同步退出并回到登录页。

结果文件：`reports/polish-state-results.json`。

### 3.7 好友备注修改同步 `verify-polish-remark.mjs`（3/3 PASS）

1. A 在通讯录修改 B 的好友备注为临时值「测试好友-备注R」，保存成功提示且通讯录更新。
2. 新备注同步到会话列表、聊天顶部与聊天详情。
3. 新备注同步到好友资料卡；验证完成后已恢复原备注「测试好友-备注」。

说明：本轮沿用该真实环境已建立的好友关系（A/B 已互为好友），未重复执行「发起好友申请 → 对方通过」流程，该流程列为 NOT RUN。
结果文件：`reports/polish-remark-results.json`。

## 4. 本轮修复后的定向回归记录

| 阶段 | 修复/变更 | 回归结果 |
| --- | --- | --- |
| 移动端走查 | 100dvh 高度、长按手势、横屏 Emoji 高度 | 移动端 11/11 PASS |
| 媒体播放 | StrictMode 下视频/语音重新设置 src；强化真实播放断言 | 核心 14/14 PASS |
| 会话切换 | 去重会话事件、通知可预览、invalidate 防抖 | 韧性草稿隔离及后续 9/9 PASS；群聊 7/7 PASS |
| 未读角标 | 新消息清理过期 unreadCount=0 覆盖；保留群已读清零 | 韧性 9/9 PASS；群聊 7/7 PASS |
| 最终收口 | 最终源码重新执行 tsc/lint/vitest/build，并重跑 core/state；RTC/mobile/groups/resilience 均在最终源码上通过 | 56/56 PASS |

## 5. BLOCKED / NOT RUN

### BLOCKED（真实环境不可用或依赖外部能力）

- 实体手机（iOS/Android）上的真实浏览器布局、真实软键盘/中文 IME 弹出与收缩、实体触摸手感：当前环境只有 Windows 桌面 Edge，移动端使用 Chrome 移动上下文 + CDP 触摸模拟。
- 运行时 Token 过期、服务端主动吊销、被其他设备顶号后的实时踢出流程：需要服务端可控 Token TTL/吊销事件与专门账号，当前以本地无效 Token/损坏会话验证恢复路径。
- 系统级通知权限与后台/锁屏推送：Web Demo 未接入 Web Push/VAPID，环境无对应服务端配置。
- 群多人 RTC 完整多人界面与并发人数上限展示：本轮真实 RTC 只验证双人 1v1，群通话需要多用户与对应房间配置。
- RustFS 预签名对象下载 CORS：服务端/对象存储未配置 CORS，前端下载走原生回退；需服务端侧修改。

### NOT RUN（未执行或未覆盖）

- 真实移动网络切换、弱网限速/丢包抖动：本轮使用浏览器 `context.setOffline(true/false)` 模拟断网恢复，未做真实蜂窝/Wi-Fi 切换与弱网矩阵。
- 多设备同一账号互踢的 UI 全流程（`1506` 被顶号）：仅在登录/连接错误处理与失效会话路径上有代码处理，未做真实双设备互踢验收。
- 浏览器兼容矩阵（Chrome/Firefox/Safari）：浏览器走查仅使用 Edge（Chromium）。
- 大规模会话/消息压力测试、长列表性能基准、长时间挂机内存与媒体泄漏测试：未做专项压测。
- 第一轮 `verify-product.mjs` / `verify-product-extra.mjs` 未在本轮重复执行；本轮以 polish 系列脚本覆盖核心、群聊、韧性、RTC、移动端和状态场景。
- 生产构建产物的独立静态预览端口（4173）双用户复测未单独执行；真实联调通过 Vite 开发服完成。

## 6. 仍需 AIM SDK 或 Server 支持的功能

1. 错误引用/对端原消息本地不存在时 WASM SDK 的 nil pointer panic 防护（目前前端避免构造无效引用）。
2. RustFS/对象存储预签名下载 CORS 配置。
3. 运行时 Token 过期/主动吊销/被顶号的服务端推送与前端统一处置约定（当前仅对登录/恢复阶段失效做拦截）。
4. 群多人 RTC 的完整 Web Demo 交互与人数/状态展示（需确认群通话 SDK 接口与 LiveKit 房间策略）。
5. Web 系统通知/后台推送能力需要服务端 Web Push 或浏览器通知授权方案。

## 7. 生产构建结果

- 命令：`npm run build`（`tsc -b && vite build` + `node scripts/pages-fallback.mjs`）。
- 结果：退出码 0；`dist/index.html`、静态资源与 `dist/404.html` 生成。
- 警告：部分 chunk 超过 500kB（CallProvider 约 599.79kB、主包约 779.76kB 等），`livekit-client` 存在静态+动态混合导入提示，不影响构建成功。
- 日志：`reports/polish-build.log`。