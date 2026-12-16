# AIM Web Demo API 能力缺口与前端降级说明

## 1. 已确认可用并已接入的真实接口/SDK 能力

- 好友备注：`POST /friend/set_friend_remark`（`ownerUserID/friendUserID/remark`）
- 群资料更新：`POST /group/set_group_info`（`groupInfoForSet`）
- 群成员角色：`POST /group/set_group_member_info`（`members:[{groupID,userID,roleLevel}]`，60=管理员）
- 群踢人、解散、邀请：`/group/kick_group`、`/group/dismiss_group`、`/group/invite_user_to_group`
- 会话设置：WASM `setConversation(conversationID, reqJSON)` 经 SDK 调用 `/conversation/set_conversations`；注意服务端 JSON 绑定要求 `isPinned` 为标量 bool、`recvMsgOpt` 为标量 int，而非 protobuf wrapper 对象
- 会话/消息：置顶、免打扰、草稿、隐藏、清空本地消息、标记已读、本地删除、撤回、本地消息搜索、未读总数
- 消息引用：SDK `createQuoteMessage` + `sendMessage`（contentType 114）
- 文件上传下载：既有 `/object/initiate_form_data` + RustFS 链路
- 资料/头像：`updateProfile` 与上传接口

> 说明：前端对 `setConversation` 增加了会话覆盖层（`conversationOverrides`），在服务端设置成功后立即覆盖本地 SDK 缓存返回，避免 SDK 本地库同步延迟导致 UI 回退；重新登录后仍以服务端同步结果为准。

## 2. 服务端未提供或未确认的能力与前端处理

| 缺口 | 前端当前处理 | 建议服务端后续补充 |
| --- | --- | --- |
| 好友分组、好友标签、好友备注说明、特别关注持久化 | localStorage 保存，并在界面明确标注“仅当前浏览器本地保存” | 在好友关系表增加分组/标签/备注说明/星标字段及 `/friend/update_friends` 扩展或独立接口 |
| 好友个性签名 | 未做真实编辑/展示（资料卡仅展示已有资料字段） | 在用户资料模型与 `update_user_info` 中增加签名 |
| 好友-共同群聊展示 | 未实现 | 增加按好友查询共同群组接口，或前端基于群成员列表聚合（注意权限与性能） |
| 自定义贴纸包上传与管理 | 前端内置静态 SVG 贴纸，不伪称服务端支持上传 | 增加贴纸包/贴纸资源管理 API 与消息 contentType 约定 |
| 消息转发、收藏 | 消息菜单未提供虚假入口，未实现 | 明确协议 contentType 或扩展消息关系表，并提供收藏/转发 API |
| 群 @ 选人完整 UI | 已支持 @ 文本消息渲染/发送类型适配，但无完整成员选择器 | 基于已有群成员列表即可前端补齐；若需 @ 提醒持久化需确认 atUserList 协议字段与通知规则 |
| 群头像上传 | 当前通过输入头像 URL 更新，未提供图片裁切上传 | 可复用现有对象存储上传接口后回填 faceURL；建议前端后续补上传按钮 |
| 群主转让 | 未做 UI | 已有 `/group/transfer_group` API，可按需补充前端入口 |
| 输入中状态 | 未接入 UI | SDK 已暴露 `changeInputStates/getInputStates`，需确认服务端通知与频率限制后接入 |
| 消息已读回执 | 未实现 | 需确认服务端已读回执协议与开关能力 |
| 群多人通话完整前端体验 | 保留现有 CallProvider/useRtcCall 能力，未重写 RTC 架构 | 若需多人宫格、成员语音/摄像头状态展示，需要结合现有群通话接口和 LiveKit 轨道事件逐步增强 |
