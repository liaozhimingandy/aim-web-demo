# AIM 视频/语音通话接入（Web）

Web 端使用两层：**业务信令走 AIM Server `/rtc/*`，媒体走 LiveKit**。LiveKit 的 URL 与 Token 均由服务端下发，前端不持有 API Secret，也不能自选 room。

## 文件

| 文件 | 作用 |
| --- | --- |
| `src/services/rtc/client.ts` | `/rtc/*` 封装：发起/接听/拒绝/取消/挂断/状态/来电列表/取 Token；`RtcError` 带服务端 errCode |
| `src/features/calls/useRtcCall.ts` | 通话状态、LiveKit `Room` 连接、媒体开关、来电轮询、远端轨道收集 |
| `src/features/calls/CallProvider.tsx` | 全局通话浮层（来电卡片 / 通话卡片 / 远端视频与音频） |
| `src/features/chat/ChatPanel.tsx` | 单聊头部「语音通话 / 视频通话」入口 |
| `src/components/layout/AppShell.tsx` | 挂载 `CallProvider`，保证任意页面都能收到来电 |

## 状态分层

1. **AIM 业务状态**：`ServerCall.state`，服务端权威，每 3 秒 `get_call_state` 对齐；对方挂断时本地据此断开媒体并清空浮层。
2. **LiveKit 媒体状态**：`ConnectionState` → `connecting / connected / reconnecting / disconnected`。
3. **本地轨道**：`micEnabled / cameraEnabled`。

UI 同时展示业务状态与媒体状态，不用 WebSocket Connected 推断媒体成功。

## 设备身份

`localStorage['aim.deviceID']` 首次生成并复用，保证同一浏览器重连后 `participant_identity` 稳定；换浏览器/换设备即新参与者。

## 无摄像头环境

真实摄像头不可用时可用「合成画面」按钮：canvas → `captureStream` → `LocalVideoTrack` → `room.localParticipant.publishTrack`。走的仍是 LiveKit 真实发布/订阅链路，用于链路验证，不替代真机测试。

## 已验证（本地真实环境，probe_a / probe_b 双端）

| 用例 | 结果 |
| --- | --- |
| 发起视频通话，被叫端出现来电卡片 | 通过 |
| 被叫接听，两端 `媒体 connected` | 通过 |
| 被叫发布画面，主叫端 `videoWidth/videoHeight=320x180, readyState=4` | 通过 |
| 被叫挂断，主叫端业务态转「已结束」、远端 video 元素归零、浮层消失 | 通过 |
| 通话期间 IM 单聊消息照常送达（`rtc-smoke-*` 在被叫端会话预览与消息流出现） | 通过 |
| 麦克风/摄像头（headless 无设备） | 受环境限制，报「Not supported」 |

## 本地运行

```
npm install
npm run build
npx vite preview --port 4173 --host 127.0.0.1
```

需要用两个不同 origin（`127.0.0.1:4173` 与 `localhost:4173`）分别登录两个账号，才能在同一浏览器里同时扮演主叫与被叫（localStorage 按 origin 隔离）。
