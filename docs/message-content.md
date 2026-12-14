# 消息内容协议（AIM Web / 服务端共用）

## 存储原则

服务端对 `messages.content` 只做**原样存储**：客户端给它什么字节，它就存什么字节，不解析、不重排、不二次序列化（撤回通知等系统消息除外）。因此：

- 一条消息长什么样，完全由 `contentType` 决定；
- 同一 `contentType` 必须只有一种内容形状，否则各端只能各自猜测；
- 想新增消息类型，只需要约定新的 `contentType` + payload 结构，服务端不用改代码。

历史上出现过两种形状并存：网关写入的文本是原文，HTTP `/msg/send_msg` 写入的文本却是 `{"content":"..."}`。服务端已修正为原文，客户端对存量脏数据做兼容解包。

## 类型表

| contentType | 含义 | content 形状 |
|---|---|---|
| 101 | 文本 | UTF-8 原文，**不是 JSON** |
| 102 | 图片 | JSON |
| 103 | 语音 | JSON |
| 104 | 视频 | JSON |
| 105 | 文件 | JSON |
| 106 | @文本 | JSON（正文 + at 列表） |
| 107 | 合并转发 | JSON |
| 108 | 名片 | JSON |
| 109 | 位置 | JSON |
| 110 | 自定义 | JSON，用 `customType` 二次区分 |
| 111 | 撤回 | 系统生成 |
| 114 | 引用 | JSON |

150 是早期客户端误用的文件类型号，仅为兼容历史数据保留，新消息统一使用 105。

## 各类型 payload

文本（101）：直接是正文

```
你好
```

@ 消息（106）：正文与 at 列表都在 JSON 里，`text` 必填

```json
{ "text": "@Local B 看这里", "atUserList": ["u_local_b"] }
```

`atUserList` 里用 `"AtAllTag"` 表示 @所有人。服务端会拒绝没有 `text` 的 106，也会拒绝把纯
文本直接当成 106 发送。

图片（102）：

```json
{
  "uuid": "…",
  "url": "https://cdn/a.png",
  "fileName": "a.png",
  "fileSize": 12345,
  "fileType": "image/png",
  "width": 800,
  "height": 600,
  "sourcePicture": { "url": "https://cdn/a.png", "width": 800, "height": 600 }
}
```

`url` 与 `sourcePicture.url` 同时写，兼容只认标准结构的客户端。

语音（103）：

```json
{ "uuid": "…", "url": "https://cdn/a.m4a", "sourceUrl": "https://cdn/a.m4a", "duration": 3200, "dataSize": 12345 }
```

`duration` 单位为毫秒。

视频（104）：

```json
{ "uuid": "…", "videoUrl": "https://cdn/a.mp4", "duration": 12000, "snapshotUrl": "https://cdn/a.jpg", "fileName": "a.mp4", "size": 1234567 }
```

文件（105）：

```json
{ "uuid": "…", "url": "https://cdn/a.pdf", "sourceUrl": "https://cdn/a.pdf", "fileName": "a.pdf", "fileSize": 12345, "fileType": "application/pdf" }
```

名片（108）：

```json
{ "userID": "u_local_b", "nickname": "Local B", "faceURL": "" }
```

位置（109）：

```json
{ "latitude": 22.5431, "longitude": 114.0579, "description": "深圳市民中心" }
```

表情（110 + `customType: "sticker"`）：

```json
{ "customType": "sticker", "url": "https://cdn/s1.webp", "width": 120, "height": 120, "stickerID": "s1" }
```

新增自定义业务消息时沿用 110，用新的 `customType` 值区分；渲染端不认识就降级成 `[自定义消息: xxx]`。

## 客户端解码顺序

1. 传输层 `content` 是 base64（网关推送是字节流；HTTP 历史接口返回明文，适配层负责统一成 base64）；
2. base64 → UTF-8；
3. 文本类直接展示，并兼容解包历史 `{"content":"..."}`；
4. 结构化类型按 `contentType` 走对应解析器，解析失败降级为类型占位（如 `[图片]`），不要把原始 JSON 甩给用户。

对应实现：`src/utils/messageContent.ts`（类型、解析、构建）与 `src/components/message/MessageBubble.tsx`（渲染）。

## 服务端职责

- `messages.content` 存原始字节，`content_type` 存类型号；
- HTTP `/msg/send_msg`：文本取 `content.content` 原文入库，其它类型入库调用方给的 JSON；`clientMsgID` 可传，未传由服务端生成；
- 不按厂商或类型做业务分支，不在服务端拼业务 payload。