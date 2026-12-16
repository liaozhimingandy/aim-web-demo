# AIM Web Demo 最终验收报告（第二轮）

任务：`AIM_WEB_DEMO_POLISH_AND_ACCEPTANCE`

## 1. 验收结论

**最终状态：`PARTIAL`**

- 已验证范围内：真实 AIM Server + WASM SDK + 双用户 + LiveKit 环境下的 7 个浏览器走查脚本 **56/56 PASS**，浏览器 console error 为 0；TypeScript、oxlint、Vitest（9 用例）、生产构建全部通过。
- 本轮未发现遗留的前端阻塞性功能缺陷；走查中发现的真实问题（StrictMode 媒体不加载、未读覆盖值永久压 0、刷新风暴导致会话切换延迟/草稿串会话、移动端输入栏越界、长按菜单失效、横屏 Emoji 溢出、缓存无效 Token 卡启动页、跨标签页退出不同步）均已修复并回归。
- 保持 `PARTIAL` 的原因不是存在已知 P0/P1 功能失败，而是仍有明确未在真实环境验证的项目：实体手机/真实软键盘 IME、运行时 Token 过期与服务端主动吊销、系统通知推送、群多人 RTC、真实移动网络切换。按任务要求「真实环境未验证不得虚报完成」，不标记 `AIM_WEB_DEMO_POLISH_COMPLETE_WAITING_FOR_ACCEPTANCE`，等待验收方对上述范围作出接受或补充环境后再最终放行。

## 2. 用户场景验收矩阵

| 场景 | 结果 | 证据/说明 |
| --- | --- | --- |
| A 登录、B 登录 | PASS（真实） | core/rtc/mobile/state/resilience 双账号真实登录 |
| A 与 B 建立好友关系 | NOT RUN（沿用已建立关系） | 环境中 A/B 已互为好友；本轮未重复执行好友申请→通过流程 |
| A 修改 B 的好友备注并在通讯录/会话列表/聊天顶部/资料卡显示 | PASS（真实） | `verify-polish-remark.mjs` 3/3，修改为临时值验证后恢复 |
| A 向 B 发送文本与 Emoji；B 收到并回复 | PASS（真实） | core：Emoji 光标位置、连续发送顺序、双端收发 |
| A 发送图片、视频、语音、普通文件；B 查看/播放/下载 | PASS（真实） | 图片上传预览；视频真实出帧播放；语音真实播放；文件真实下载校验内容 |
| 引用回复、复制、删除、失败重试 | PASS（真实） | 引用双端同步与点击定位高亮；复制写剪贴板；本地删除 vs 服务端撤回；断网失败重试 |
| 创建群聊、邀请成员、成员信息、群名称、群公告、群消息 | PASS（真实） | groups 7/7 |
| 语音通话接听/拒绝/挂断 | PASS（真实 LiveKit + fake media） | rtc 6/6；真实远端音频轨、静音、拒绝、正式 IM 通话记录 |
| 视频通话摄像头/麦克风/画面布局 | PASS（真实 LiveKit + fake media） | 双端视频帧、本地小窗、开关、最大化/还原、正式视频通话记录 |
| 正式 IM 通话记录 | PASS（真实） | 语音/视频结束后 A/B 双方均生成居中通话记录条 |
| 未读消息与会话排序、打开清零、自己发送不计未读 | PASS（真实） | resilience + groups；本轮修复过期未读覆盖值缺陷 |
| 消息搜索与历史消息定位 | PASS（真实） | 会话内搜索 Ctrl+F 高亮定位；全局搜索 Ctrl+K 跳转定位 |
| 断网、恢复网络、WebSocket 重连 | PASS（浏览器离线模拟） | 失败提示、重试、恢复后重连并送达；真实蜂窝/Wi-Fi 切换 NOT RUN |
| 页面刷新与重新登录 | PASS（真实） | resilience 刷新保留会话/历史；退出后重新登录数据恢复 |
| 移动端浏览器布局与基本操作 | PASS（移动上下文模拟） | mobile 11/11（390×844/844×390，触摸/CDP）；实体手机 BLOCKED |
| 多标签页并发与状态一致性 | PASS（真实） | state 6/6；消息去重、顺序一致、跨标签页退出同步 |
| 无效 Token / 损坏本地会话恢复 | PASS（真实） | 快速清理回登录页并显示原因；运行时 Token 吊销/被顶号 NOT RUN |

## 3. 交互与视觉走查结论

- 逐页检查了按钮作用、图标语义、菜单开合、弹窗取消/确认、危险操作二次确认、异步加载状态、失败错误提示、空状态、表单校验、输入框键盘操作。
- 重点修复/验证：Emoji Picker 光标插入与横屏高度、好友备注全界面同步、消息右键/长按菜单、群聊详情危险操作确认、图片/视频预览、通话控制界面、移动端导航抽屉与返回。
- 聊天专项：连续消息顺序、自己发送不增加未读、新消息会话列表更新、加载更早历史滚动位置保持、失败重试、引用定位、本地删除与撤回区分、草稿按会话隔离、重复投递去重均通过。
- 视觉与响应式：桌面三栏比例与滚动、气泡宽度、输入栏位置、详情侧栏、下拉菜单层级；移动端列表↔聊天切换、Emoji 面板、长按菜单、图片/视频预览、横竖屏无横向溢出、通话界面均在视口内。
- 统一了高度/面板/弹窗约束；未引入多余动画。

## 4. 状态管理与稳定性检查

| 检查点 | 结论 | 说明 |
| --- | --- | --- |
| WebSocket 事件监听重复注册 | 通过 | 组件订阅在 cleanup 中取消；`OnConversationChanged` 双次 emit 已合并 |
| 页面切换清理监听/组件卸载后异步更新 | 通过 | 走查无 console error；`cancelled` 标志与 cleanup 覆盖历史加载/订阅 |
| LiveKit Room 与摄像头/麦克风轨道释放 | 通过 | RTC 通话结束双端窗口卸载；页面切换回归通过 |
| 上传下载任务取消与状态 | 通过 | 文件下载状态与真实内容校验通过；RustFS CORS 缺失时回退原生下载 |
| 会话/消息单一数据源 | 通过（前端未复制 SDK 业务逻辑） | 仍以 AIM SDK/WASM 为消息与业务入口；本轮修复了本地未读覆盖值污染 SDK 数据的问题 |
| 多标签页重复消息/状态 | 通过 | state 6/6 |
| 登录退出清理运行时状态 | 通过 | 当前标签页与跨标签页 `storage` 同步退出 |
| Token 失效处理 | 通过（本地缓存失效） | 启动预检快速回登录页；运行时过期/吊销 NOT RUN |
| 网络恢复重新同步 | 通过（浏览器离线模拟） | 重连后历史与消息恢复、失败消息可重试 |
| 刷新风暴/切换卡顿 | 已修复 | 通知类会话可预览、无效重复历史回查去除、会话事件刷新防抖，切换响应恢复 |

## 5. 测试与构建证据

| 项目 | 结果 |
| --- | --- |
| `npx tsc -b` | 退出码 0 |
| `npm run lint` | 退出码 0（66 warnings / 0 errors） |
| `npx vitest run` | 3 files / 9 tests PASS（仅单元/组件逻辑） |
| `npm run build` | 退出码 0，`dist/` 与 `dist/404.html` 生成；仅有 chunk 大小与 livekit-client 混合导入警告 |
| `verify-polish-core.mjs` | 14/14 PASS |
| `verify-polish-groups.mjs` | 7/7 PASS |
| `verify-polish-resilience.mjs` | 9/9 PASS |
| `verify-polish-rtc.mjs` | 6/6 PASS |
| `verify-polish-mobile.mjs` | 11/11 PASS |
| `verify-polish-state.mjs` | 6/6 PASS |
| `verify-polish-remark.mjs` | 3/3 PASS |
| 浏览器 console error | 0 |

日志与结果：`reports/polish-{tsc,lint,vitest,build}.log`、`reports/polish-*-run.log`、`reports/polish-*-results.json`、`reports/screenshots/`。

## 6. 仅通过 Mock / 单元测试验证的部分

- 本轮没有用 Mock 冒充真实环境验证。
- Vitest 9 条用例仅验证纯函数/组件渲染逻辑（消息内容解析、EmojiPicker、MessageBubble 提示/重试按钮回调），不替代真实环境联调；上述功能在真实浏览器脚本中另有覆盖。
- RTC 的摄像头/麦克风媒体轨道由 Chromium fake media device 提供（环境无真实摄像头/麦克风）；LiveKit 房间、信令、远端订阅、轨道状态与 IM 通话记录为真实链路。

## 7. BLOCKED 项目

1. 实体手机（iOS/Android）真实浏览器布局与真实软键盘/中文 IME 弹出收缩。
2. 运行时 Token 过期、服务端主动吊销、被其他设备顶号的实时流程。
3. 系统级通知权限与后台推送（无 Web Push/VAPID 服务端支持）。
4. 群多人 RTC 完整多人界面与并发人数限制展示（真实 RTC 仅验证双人 1v1）。
5. RustFS 预签名下载 CORS 配置（需服务端/对象存储侧修改）。

## 8. NOT RUN 项目

1. 好友申请→通过的新建好友关系流程（沿用已建立好友关系）。
2. 真实移动网络切换、弱网限速/丢包抖动（仅浏览器 offline/online 模拟）。
3. 多设备互踢（1506）真实双设备 UI 全流程。
4. 非 Chromium 浏览器（Firefox/Safari）兼容性矩阵。
5. 大规模会话/消息压力与长时间挂机内存泄漏专项。
6. 第一轮 `verify-product.mjs` / `verify-product-extra.mjs` 未在第二轮重复执行。
7. 生产构建产物独立静态预览端口（4173）的双用户回归未单独运行（真实联调基于 Vite 开发服）。

## 9. 仍需 AIM SDK 或 Server 支持

1. WASM SDK 在错误引用/对端原消息本地不存在时的 nil pointer panic 防护。
2. RustFS 预签名下载 CORS。
3. 运行时 Token 过期/吊销/顶号的服务端推送与前端统一处置契约。
4. 群多人 RTC 的 Web Demo 交互与人数/房间策略确认。
5. Web 系统通知/后台推送服务端方案。

## 10. 生产构建结果

`npm run build` 成功（退出码 0），生成 `dist/` 与 `dist/404.html`；构建仅提示部分 chunk 超过 500kB（CallProvider 约 599.79kB、主包约 779.76kB 等）与 `livekit-client` 动态/静态混合导入警告，不阻塞发布。

## 11. 最终状态声明

**`PARTIAL`** — 已验证范围全部通过，真实环境未覆盖项已完整列明；不虚报 `AIM_WEB_DEMO_POLISH_COMPLETE_WAITING_FOR_ACCEPTANCE`。本轮结束，不自动进入下一阶段。