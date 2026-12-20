# AIM Web 端与 SDK Core 增强交付报告

日期：2026-12-18  
范围：`D:\temp\aim-web-demo`（Web 应用）与 `D:\temp\im\workspace\aim-core-sdk`（SDK Core / WASM）  
授权：已获用户授权修改 SDK 并重编 WASM；按约定未执行 `git commit / push`。

## 1. 本轮完成内容

### 1.1 SDK Core（Go / Web / WASM）
- **消息撤回 2 分钟窗口**：`internal/conversation_msg/revoke.go` 统一校验 2 分钟撤回时限；legacy 与统一协议均走同一撤回实现。
- **统一事件分发**：
  - `packages/web/src/events.ts` 重写为增强 `EventBus`：支持精确/前缀/通配订阅、`once`、`off`、`waitFor`（predicate / abort / timeout）、最近事件环形缓冲、分发统计、监听器异常隔离；投递顺序固定为 精确 → 前缀 → 通配。
  - `packages/web/src/wasm-runtime.ts` 增加按 `handle` 路由事件 sink，修复共享 WASM runtime 多 Client 时事件回调互相覆盖的问题。
  - `packages/web/src/client.ts` 改为按 handle 订阅并在关闭时解绑，新增 `once / onPrefix / waitFor`，补齐与移动端对齐的消息、会话、用户、好友、黑名单、群组 API。
  - `wasm/js/aim-sdk.js` legacy 门面新增 typed 事件订阅（精确/前缀/通配/`once`/`off`/`waitFor`/统计/最近事件/异常隔离），兼容旧版监听写法；补齐 `session.revokeMessage` 及黑名单/会话 API 透传。
- **WASM 重编**：使用 Go 1.27.5 重新构建 legacy `aim.wasm`（37,912,667 bytes），已确认二进制包含 `message revoke window exceeded` 撤回窗口校验以及 `revokeMessage / addBlack` 等导出。

### 1.2 Web 应用
- **统一事件层**：`src/services/aim-wasm/sdk.ts` 改为通过 SDK 统一分发器 `onAny` 投递内核事件；`WasmAIMClient.ts` 新增事件计数、最近 120 条内核事件环形缓冲、监听器异常隔离、`subscribeAllEvents` 与 `getEventDiagnostics()`。
- **消息撤回对齐移动端**：新增 `src/utils/messageRecall.ts`（2 分钟窗口、可撤回判断、剩余时间格式化）；`ChatPanel.tsx` 撤回菜单显示秒级倒计时、到点自动禁用并提示“已超过 2 分钟时限”，允许撤回引用消息，撤回前二次校验；双方实时刷新 `[消息已撤回]`。
- **黑名单能力**：`WasmAIMClient` / `AIMClient` 新增 `getBlackList / addBlack / removeBlack`；设置页新增黑名单管理面板（手动拉黑、移出、刷新、错误/空态）；好友资料页新增“加入黑名单”确认入口。
- **测试控制台事件诊断**：`DevToolsPage.tsx` 新增“事件总线 / 回调分发诊断”面板，展示内核事件数、已分发数、监听异常数、精确/通配监听数、业务事件计数与最近 30 条内核事件及 payload 摘要。
- **SDK 构件同步**：`public/sdk/aim.wasm`、`aim-sdk.js`、`wasm_exec.js` 已更新，并刷新 `build-info.json` 与 `SHA256SUMS`。

## 2. 关键产物与校验值

| 文件 | 说明 | SHA-256 |
| --- | --- | --- |
| `public/sdk/aim.wasm` | 重编 legacy WASM（含撤回窗口 / 导出） | `6a276065f0956d13c324c6d4550dc5111f936290be2142a55bdea89fda3eca43` |
| `public/sdk/aim-sdk.js` | 增强事件分发门面 | `ad6932de3018d50d6b7eb1d8d18930d65a54465e74057bc34747aceca010693c` |
| `public/sdk/build-info.json` | 构建信息（`git_dirty: true`，未提交改动本地构建） | `e1a3ddcbc7a0008a9f6ed029a1bb1bf52dc6b3d9a8090b46a1457a1ebb558895` |
| `dist/` | 最新生产构建产物（含 `dist/sdk/`） | 构建成功 |

Web 改动文件：`src/utils/messageRecall.ts`、`src/features/chat/ChatPanel.tsx`、`src/features/profile/SettingsPage.tsx`、`src/features/contacts/ContactsPage.tsx`、`src/features/devtools/DevToolsPage.tsx`、`src/services/aim-wasm/sdk.ts`、`src/services/aim-wasm/WasmAIMClient.ts`、`src/services/aim-client/AIMClient.ts`、`src/types/aim.ts`、`public/sdk/*`，以及单测 `tests/unit/messageRecall.test.ts`、`tests/unit/sdkEventFacade.test.ts`。

SDK 改动文件（保持未提交）：`packages/web/src/{events.ts,wasm-runtime.ts,client.ts,index.ts}`、`wasm/js/aim-sdk.js`、既有撤回/协议相关 Go 改动；新增 `packages/web/test/events.test.mjs`。

## 3. 验证结果

| 验证项 | 结果 |
| --- | --- |
| Web 生产构建（`tsc -b && vite build`） | **通过**（31–41s，Vite 输出 chunk 体积提示） |
| Web 单测 / 组件测试（Vitest） | **6 文件 / 19 测试全部通过**（含新增撤回窗口 2 项、SDK 门面 3 项） |
| Web Lint（oxlint） | **0 errors / 78 warnings**（均为既有 hooks/未使用表达式提示） |
| SDK Web 包 TypeScript 类型检查 | **通过** |
| SDK 事件总线单测 | **3/3 通过**（顺序、异常隔离、once/waitFor、超时、历史环） |
| Go 单测 | `internal/conversation_msg` 通过；`bindings/unified` 在 `CGO_ENABLED=0` 下通过（默认 Windows gcc 缺 64 位模式，属本机工具链限制） |
| Legacy WASM 构建 | **成功**，二进制含撤回窗口错误文案与 `revokeMessage/addBlack` 导出 |
| 浏览器 E2E（Edge headless，双账号真实服务链路） | **5/5 通过，pageErrors=0**：双用户登录进单聊；撤回倒计时展示且每秒刷新；确认撤回后双方实时显示 `[消息已撤回]`；DevTools 事件诊断展示内核事件与分发计数；设置页黑名单加入/刷新/移出 |

E2E 记录：`reports/web-enhance-results.json`；截图：`reports/screenshots/web-enhance-*.png`；脚本：`reports/verify-web-enhance.mjs`。

## 4. 说明与后续建议

- 本轮 E2E 验证了 `addBlack / getBlackList / removeBlack` 的 UI 与 SDK 链路；被拉黑用户发送拦截、非好友申请拦截仍建议在具备第三个测试账号时补业务层 E2E。
- 超过 2 分钟的 UI 过期禁用、服务端窗口拒绝由单元测试与 SDK 错误文案覆盖，未真实等待 2 分钟做浏览器 E2E。
- SDK `packages/web` 原有 `account-registry / storage-persist` 单测因本地缺少 `fake-indexeddb` dev 依赖无法在离线环境运行，本轮未改变该依赖状态。
- 开发服务当前运行于 `http://127.0.0.1:5173`，可直接打开验证；后端 API/Gateway 使用现有本地环境。
- 按用户要求未 commit / push，所有改动保留在工作区。