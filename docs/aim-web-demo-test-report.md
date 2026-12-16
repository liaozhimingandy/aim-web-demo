# AIM Web Demo 测试报告

## 1. 测试环境

- 日期：2026-12-17
- 前端：`D:\temp\aim-web-demo`，Vite dev server `http://localhost:5173`
- 后端：本地 Docker AIM 服务（API 10002、Gateway 10001、RustFS 10005、LiveKit 7880-7882）
- 浏览器：本机 Microsoft Edge + Playwright headless（channel=msedge）
- 测试账号：`u_demo_20261217`（主用户）、`u_demo2_20261217`（第二测试用户，已通过管理端注册并建立好友关系）
- 测试群：`g_demo_product_1`（产品测试群，主用户为群主）

## 2. 构建与静态检查

| 项目 | 结果 | 说明 |
| --- | --- | --- |
| `npm run build` | PASS | `tsc -b && vite build` 通过，产出 `dist/` 与 `dist/404.html`；仅保留既有 chunk 体积提示和 livekit 动态导入提示 |
| `npm run lint` | PASS（0 error，存在 warnings） | oxlint 退出码 0；存在少量 no-useless-escape、react set-state-in-effect、SDK 生成文件 unused 等 warning |
| `npx vitest run` | NOT RUN | 项目当前没有 `*.test.*` / `*.spec.*` 测试文件，vitest 报 “No test files found” |

## 3. 真实浏览器联调结果

### 3.1 主回归脚本（真实 AIM 服务）

| 用例 | 结果 | 证据/备注 |
| --- | --- | --- |
| 直接填 Token 登录并进入会话页 | PASS | 真实 token 登录成功，Gateway CONNECTED |
| 会话右键置顶 / 取消置顶 | PASS | 实测修复 `setConversation` 标量参数与本地覆盖层 |
| Emoji 面板打开、选择 😀、发送消息 | PASS | 真实 WS 发送并出现在消息列表 |
| 消息右键回复、引用消息发送 | PASS | SDK `createQuoteMessage` 链路成功，引用卡片正常渲染 |
| 会话内搜索 Ctrl+F | PASS | 打开搜索弹窗、命中“产品化联调消息” |
| 全局搜索 Ctrl+K | PASS | 输入“测试”后分类结果展示正常 |
| 联系人备注保存 | PASS | 真实 `/friend/set_friend_remark` 保存，列表/聊天顶部同步备注名 |
| 设置页深色/浅色模式切换 | PASS | 主题即时切换 |
| 群组资料编辑保存、进入群聊并发送消息 | PASS | 群公告真实保存；群聊文本发送成功 |
| 移动端 390x844 横向溢出检查 | PASS | 无横向溢出，聊天界面可用 |

### 3.2 扩展回归脚本（真实 AIM 服务）

| 用例 | 结果 | 证据/备注 |
| --- | --- | --- |
| 图片上传并发送（RustFS） | PASS | 实际上传并生成图片消息，图片 URL 为 `/object/...` |
| 图片预览打开/关闭 | PASS | 点击图片进入预览，Esc 关闭 |
| 会话免打扰切换 | PASS | 右键菜单切换并保持状态 |
| 群成员设为管理员/取消管理员 | PASS | `/group/set_group_member_info` 成功并反馈提示 |
| 双端实时消息收发 | PASS | 第二用户浏览器会话发送，主用户会话恢复后可见真实消息 |

截图保存在 `reports/screenshots/product-*.png`，自动化脚本与结果保存在 `reports/verify-product*.mjs`、`reports/product-e2e*-results.json`。

## 4. 本轮已修复问题

- 修复构建期 TypeScript 错误：MUI 9 `Stack` 不再接受直接 `alignItems` 属性（统一迁移到 `sx`）、图标导出名、`ListItemText.slotProps`、`Friend` 字段名、消息内容类型重复字段等。
- 修复 `setConversation` 请求体错误（wrapperspb 需传标量 bool/int），并增加会话设置成功后的本地覆盖层，解决置顶后刷新回退问题。
- 修复 EmojiPicker 默认进入贴纸 tab 的体验问题，改为默认笑脸分类。
- 修复群通知 1519/1520 等未识别导致显示“暂不支持的消息类型”的问题，补全群通知文案映射。
- 修复会话列表 `secondary` 内容嵌套 `div` 于 `<p>` 的 HTML 嵌套告警。

## 5. BLOCKED / NOT RUN

| 项目 | 状态 | 原因 |
| --- | --- | --- |
| 项目单元测试 | NOT RUN | 仓库当前无单元测试文件 |
| 语音/视频通话完整双端 E2E（接听、拒绝、静音、摄像头切换、重连、挂断） | NOT RUN | 本轮环境未配置可控麦克风/摄像头与双端媒体设备，RTC 代码保留既有链路未改动 |
| 群组多人通话体验 E2E | NOT RUN | 需要多参与者与 LiveKit 设备环境 |
| 视频上传/播放、文件上传/下载、语音录制 | NOT RUN | 需逐项准备媒体文件及浏览器权限；图片上传与预览已验证 |
| 网络断开/重连、多标签页、页面刷新草稿、浏览器后台通知弹窗 | NOT RUN | 需人工或专项故障注入验证 |
| 群踢人/解散/退出/邀请的实际破坏性操作 | PARTIAL | 管理员角色设置已验证；踢人/解散/退出/邀请仅完成 UI 与接口适配，未执行破坏性测试用例 |
