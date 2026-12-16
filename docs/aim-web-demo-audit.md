# AIM Web Demo 项目审计

## 1. 审计范围与结论

审计对象：`D:\temp\aim-web-demo`（AIM 即时通讯 Web 客户端）。

结论：项目原先具备登录认证、会话列表、单聊、联系人、群组基础管理、基础消息收发、媒体上传下载和 LiveKit 语音/视频通话链路，但更接近 SDK 能力演示页；本轮在保留既有登录、消息和 RTC 链路的前提下，按产品化即时通讯客户端完成了信息架构、交互、主题、消息能力、Emoji/贴纸、搜索、好友备注、群管理、设置和移动端适配改造。

## 2. 技术栈与目录结构

- 框架：React 19 + TypeScript + Vite 8
- UI：MUI 9（Emotion）
- 路由：react-router-dom 7
- 状态：zustand 5（`stores/auth.ts`、`stores/ui.ts`、`stores/runtime.ts`）
- 数据请求：@tanstack/react-query 5 + axios
- RTC：livekit-client 2.x
- SDK 接入：Go SDK 编译的 WASM（`public/sdk`：`aim.wasm`、`wasm_exec.js`、`aim-sdk.js`、`aim-db-bridge.js`），由 `services/aim-wasm/WasmAIMClient.ts` 统一适配，`services/aim/client.ts` 暴露 `aimClient`
- 测试/检查：vitest、@playwright/test、oxlint、tsc

主要目录：

- `src/app`：Providers、主题解析 Hook、路由入口
- `src/components/layout`：AppShell 三栏/导航壳
- `src/components/message`：消息气泡与各类消息渲染
- `src/features/auth`：登录/注册/连接设置
- `src/features/conversations`：会话列表、聊天窗口、聊天详情
- `src/features/chat`：ChatPanel、EmojiPicker
- `src/features/contacts`：好友与好友资料
- `src/features/groups`：群组列表与群详情管理
- `src/features/search`：全局搜索弹窗
- `src/features/profile`：个人资料与设置
- `src/features/calls`：LiveKit 通话 Provider 与 Hook
- `src/services/aim-wasm`：WASM SDK 适配
- `src/stores`、`src/types`、`src/utils`：状态、类型、草稿/好友本地资料/剪贴板等领域工具
- `public/stickers`：内置静态贴纸资源

## 3. 已有能力（改造前）

- Token Broker / 直接填 Token 登录、注册、会话恢复
- 会话列表与基础单聊/群聊消息收发
- 联系人与好友申请/删除、群组创建与进入群聊
- 文本、图片、视频、文件、语音、名片、位置、合并转发、撤回、系统通知、通话记录等消息渲染骨架
- 文件上传下载与 RustFS 存储链路
- LiveKit 音视频通话基础链路（CallProvider/useRtcCall）

## 4. 缺失能力与问题（审计发现）

- 会话缺少置顶、免打扰、本地清空、右键菜单、草稿等产品交互
- 聊天窗口缺少 Emoji 选择器、贴纸、回复引用、消息操作菜单、多选、消息详情、上传进度与失败重试、会话内搜索、粘贴/拖拽上传
- 好友缺少备注管理、资料卡片和本地分组/标签
- 群组缺少群资料/公告编辑、成员搜索、邀请、移除、管理员设置、退出/解散
- 缺少全局搜索、快捷键、主题深浅色/跟随系统、通知与提示音设置
- 缺少明确的失败/空状态/移动端适配和对部分 SDK 能力边界的说明

## 5. 约束遵守情况

- 复用现有 SDK/API 与既有消息协议，未绕过服务端操作数据库，未修改 AIM Server 业务协议
- 未删除或重写既有登录、收发消息和 RTC 链路
- 发现服务端未提供字段（好友分组/标签/签名、自定义贴纸管理、消息收藏/转发接口）时，前端采用本地存储或明确降级，不伪装为服务端能力
