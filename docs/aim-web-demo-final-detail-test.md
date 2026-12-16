# AIM Web Demo 最终细节测试报告

任务：`AIM_WEB_DEMO_FINAL_DETAIL_POLISH`

## 1. 测试环境与门禁结果

- 环境：Windows 本地（`client:1044603:1642050814769897`），AIM API `127.0.0.1:10002`、Gateway `ws://127.0.0.1:10001`、RustFS `10005`、Vite `http://localhost:5173/`；真实账号 A `u_demo_20261217`、B `u_demo2_20261217`；Chromium/msedge 真实浏览器上下文，RTC 使用 fake media device。
- 测试时间：2026-12-17。

| 检查项 | 命令/脚本 | 结果 | 证据 |
| --- | --- | --- | --- |
| TypeScript 类型检查 | `npx tsc -b` | 退出码 0 | `reports/final-detail-tsc.log` |
| ESLint/oxlint | `npm run lint` | 退出码 0（71 warnings / 0 errors） | `reports/final-detail-lint.log` |
| 单元/组件测试 | `npx vitest run` | 4 files / 14 tests PASS | `reports/final-detail-vitest.log` |
| 生产构建 | `npm run build` | 退出码 0，生成 `dist/` 与 `dist/404.html` | `reports/final-detail-build.log` |
| 本轮最终细节真实走查 | `node reports/verify-final-detail.mjs` | **10/10 PASS** | `reports/final-detail-run.log`、`reports/final-detail-results.json` |
| 既有真实回归（7 个脚本） | 见第 3 节 | **56/56 PASS** | `reports/final-regression-verify-polish-*.log`、`reports/polish-*-results.json` |

生产构建说明：`npm run build` 成功，仅有既有 chunk 超过 500kB 提示与 `livekit-client` 动态/静态混合导入警告；无构建错误。

Vitest 用例：
- `tests/unit/messageContent.test.ts`：4 tests
- `tests/unit/formatAndPreview.test.ts`：3 tests（今天/昨天/本周/更早时间、@ 命中判断、文件/通话/撤回/贴纸摘要）
- `tests/component/EmojiPicker.test.tsx`：3 tests（打开/搜索/最近使用、关闭、右键收藏持久化）
- `tests/component/MessageBubble.test.tsx`：4 tests（重试按钮提示/回调、@ 标记、关闭时间显示）

## 2. 本轮新增真实浏览器走查用例（10/10 PASS）

脚本：`reports/verify-final-detail.mjs`。真实 WASM SDK + 双浏览器上下文，无 Mock。

| # | 测试用例 | 步骤/断言 | 结果 |
| --- | --- | --- | --- |
| 1 | 双用户登录 | A/B 通过真实 Token 登录并进入会话页 | PASS |
| 2 | 设置：Enter 发送偏好与通知预览 | 设置页关闭“Enter 发送消息”和“通知显示消息预览”并校验 localStorage；A 发送：“Enter 换行不发送→Ctrl+Enter 发送成功→B 收到”；恢复偏好，校验通知预览恢复 | PASS |
| 3 | 消息详情用户友好字段 | 发送消息→右键菜单“消息详情”→断言包含发送者/发送时间/消息类型/发送状态/文本；断言不包含 `clientMsgID/serverMsgID/recvID/groupID/sessionType/contentType/"seq"` | PASS |
| 4 | 复制、多选与复制所选 | 右键复制→剪贴板内容与消息一致；进入多选→显示“已选择 1 条消息”→全选→复制所选→剪贴板包含目标消息→退出多选 | PASS |
| 5 | 会话菜单与搜索空状态 | 右键会话出现“查看资料”→“聊天详情”与“当前聊天”；右键“搜索聊天记录”→进入 `?s=1` 并打开聊天搜索对话框；会话搜索不存在关键字显示无结果并可“清空搜索”恢复列表 | PASS |
| 6 | 真实未读流程与刷新已读持久化 | A 在会话列表时 B 发两条消息；A 进入会话显示唯一“以下为未读消息”分界线；等待已读同步后刷新回会话列表，断言不再显示未读角标；再次进入会话断言无分界线 | PASS |
| 7 | Emoji 面板 | 打开面板→右键 😀 收藏并校验 `aim.emoji.favorites` 持久化→点击面板外区域关闭→再次打开按 Escape 关闭 | PASS |
| 8 | 全局搜索 | Ctrl+K 打开全局搜索→输入唯一消息关键词→结果出现→结果文本内存在 `<mark>` 高亮→点击“清空搜索”输入框为空→搜不存在关键词显示无结果提示 | PASS |
| 9 | 通讯录本地字母分组 | 进入通讯录→首分组 `aria-expanded=true`→点击折叠为 false→再次展开为 true→切换本地分组“特别关注”并断言页面状态合理 | PASS |
| 10 | 群聊 @ 真实 AT_TEXT | A 创建群并邀请 B→等待成员加载→点击“@ 群成员”→搜索/点击 B 插入成员名→发送 @ 消息；B 打开群聊收到消息并显示“@了你”；B 打开消息详情断言消息类型为“@ 消息” | PASS |

走查运行备注：脚本 `pageerror/console error` 仅记录到既有 `[aim-db-bridge] setAppSDKVersion failed Error: setAppSDKVersion: version is empty` 启动期控制台错误（非本轮新增、不影响功能）；无未捕获页面异常。首次运行暴露的真实缺陷已修复：`public/sdk/aim-db-bridge.js` 字段合并未映射 `unread_count`/`latest_msg`，导致已读后刷新未读重现；修复后用例 6 通过。

截图证据：`reports/screenshots/final-detail-msg-detail.png`、`final-detail-unread-divider.png`、`final-detail-global-search.png`、`final-detail-group-mention-A.png`、`final-detail-group-mention-B.png`。

## 3. 既有真实回归用例（7 脚本，56/56 PASS）

本轮全部重跑；日志位于 `reports/final-regression-verify-polish-*.log`，结果 JSON 为 `reports/polish-*-results.json`。

### 3.1 `verify-polish-core.mjs` — 14/14 PASS
A/B 双用户登录并进入私聊；好友备注在会话列表/聊天顶部/通讯录/资料卡/聊天详情一致显示；Emoji 光标插入正确且双端收到；连续发送顺序正确且 B 收到；引用回复双端同步与点击定位高亮；复制消息写剪贴板并提示；发送图片上传/双端展示/预览缩放与关闭；准备真实 WebM 视频测试素材；发送视频上传/双端播放/切换页面释放资源；发送普通文件并真实下载校验内容与状态；录制发送语音双端展示且 B 可播放；服务端撤回二次确认与双端实时更新；仅本地删除二次确认且 B 保留；删除会话确认取消后保留。

### 3.2 `verify-polish-groups.mjs` — 7/7 PASS
双用户登录；创建群组并进入群聊；群主邀请成员（空输入禁用、填写用户 ID 后成员列表更新）；群消息 A 发送→B 会话列表未读→进入群聊收到并回复→A 收到；群名称/公告修改保存与展示同步；移出成员/解散群聊二次确认且可取消；普通成员退出群组二次确认且成员列表更新。

### 3.3 `verify-polish-resilience.mjs` — 9/9 PASS
双用户登录并准备私聊；会话切换草稿隔离不串会话；会话内搜索 Ctrl+F 定位高亮；全局搜索 Ctrl+K 搜索消息并跳转定位；未读角标/排序/进入清零/自己发送不计未读；断网发送失败错误与重试→网络恢复 WS 重连→重试送达；页面刷新登录态与历史消息保留；退出登录清理运行时状态并重新登录恢复；非法 Token 拒绝登录并有错误提示。

### 3.4 `verify-polish-rtc.mjs` — 6/6 PASS
双用户登录且 RTC 可用；语音通话 B 在好友页收来电→接听真实远端音频→静音切换→挂断双侧窗口关闭；语音通话生成正式 IM 通话记录（双侧可见）；语音拒绝后主叫窗口收起；视频通话接通双端真实视频画面→摄像头/麦克风开关→最大化/还原→挂断；视频通话生成正式 IM 视频通话记录（双侧可见）。

### 3.5 `verify-polish-mobile.mjs` — 11/11 PASS
390×844 登录列表全宽无溢出侧栏收起；移动导航抽屉打开/切换/自动关闭/返回消息；会话列表→聊天切换与返回（聊天占满、输入栏/发送按钮在视口内、无横向溢出）；返回会话列表；Emoji 面板尺寸/无内溢出/插入发送；消息长按菜单弹出/回复引用态/Escape 取消；图片预览弹窗不撑破视口/图片加载/Escape 关闭；视频气泡不溢出/真实播放/返回列表卸载；横屏 844×390 列表与聊天及 Emoji 面板不溢出；移动端语音通话界面按钮在视口内可挂断；移动端视频通话真实画面/本地小窗/按钮在视口内可挂断。

### 3.6 `verify-polish-state.mjs` — 6/6 PASS
多标签页恢复登录态符合单会话/多连接策略；多标签页并发 B 发 3 条消息两标签页各显示一次顺序一致无重复；tab1 发送 B 只收一次且 tab2 不重复渲染；本地缓存无效 Token 刷新自动清理回登录页并显示原因；损坏本地会话自动清理回登录页不白屏；退出登录后另一标签页通过 storage 同步退出。

### 3.7 `verify-polish-remark.mjs` — 3/3 PASS
A 修改 B 好友备注；新备注同步到会话列表、聊天顶部与聊天详情；新备注同步到好友资料卡；结束后已恢复备注 `测试好友-备注`。

回归脚本调整说明：`verify-polish-resilience.mjs` 将搜索按钮定位改为 `{ name: '搜索', exact: true }`（因新增可访问名称“关闭搜索”产生同名匹配）；`verify-polish-resilience.mjs` 与 `verify-polish-mobile.mjs` 的侧栏导航匹配由 `/^消息$/` 改为 `/消息$/`（未读角标数字会进入列表项文本），属于测试选择器兼容性修正，产品功能本身均通过。

## 4. 仅通过 Mock 或单元测试验证的功能

- 本轮没有使用 Mock 冒充真实 IM/Server 验证。
- Vitest 14 条测试仅验证纯函数与组件渲染/交互回调（时间与摘要、Emoji 收藏/持久化、MessageBubble 提示/重试/展示开关），不替代真实环境。对应主流程在真实浏览器走查中有真实覆盖。
- RTC 媒体轨道使用 Chromium fake media device（环境无实体摄像头/麦克风）；LiveKit 房间、信令、远端订阅、轨道开关、挂断与 IM 通话记录走真实链路。
- 浏览器离线/重连通过 Playwright offline/online 模拟；不是真实移动网络切换。

## 5. BLOCKED 项目

1. 实体手机（iOS/Android）真实浏览器布局、真实软键盘与中文 IME 弹出收缩（仅移动上下文模拟）。
2. 运行时 Token 过期、服务端主动吊销、被其他设备顶号的完整实时流程（仅本地缓存无效/损坏 Token 验证）。
3. 系统级后台推送/关闭页面后的 Notification（无 Web Push/VAPID 服务端支持）。
4. 真实摄像头/麦克风硬件设备媒体质量与权限拒绝真实系统弹窗（仅 fake device 和浏览器权限上下文）。
5. 群多人 RTC 完整多人宫格与并发人数体验（真实 RTC 仅验证 1v1）。
6. 真实移动网络切换、弱网限速/丢包抖动（仅浏览器离线模拟）。
7. RustFS 预签名下载 CORS 完整修复（需服务端/对象存储配置，当前回退下载可用但控制台可能出现 CORS 错误）。

## 6. NOT RUN 项目

1. 好友申请→通过的新建好友关系流程（沿用已存在的好友关系）。
2. 非 Chromium 浏览器（Firefox/Safari）兼容性矩阵。
3. 大规模会话/消息压力与长时间挂机内存泄漏专项。
4. 多设备互踢（1506）真实双设备 UI 全流程。
5. 群主转让、管理员权限边界以外的更细粒度群权限真实用例。
6. 生产构建产物独立静态端口（4173）双用户回归（本轮真实联调基于 Vite 开发服，生产构建单独通过）。
7. Reaction、消息编辑、消息转发、已读回执、输入状态、标记未读、服务端好友分组/标签/签名（SDK/Server 当前不支持，未执行且未伪造）。

## 7. 仍需 AIM SDK 或 Server 支持的功能

- Reaction、消息编辑、消息转发（含批量/合并转发）、已读回执与群已读成员列表、正在输入状态、标记未读服务端接口。
- 好友分组/标签/特别关注/备注说明/个性签名的服务端持久化字段与接口。
- 群主转让完整前端契约与 SDK 封装；自定义贴纸包管理；Web Push；RustFS CORS。
- 本轮 `public/sdk/aim-db-bridge.js` 的字段名兼容修复建议同步回 AIM SDK 上游 WASM 桥接包。