# AIM Web Demo API 能力缺口与前端降级说明

## 1. 已确认可用并已接入的真实接口/SDK 能力

- 好友备注：`POST /friend/set_friend_remark`（`ownerUserID/friendUserID/remark`）
- 群资料更新：`POST /group/set_group_info`（`groupInfoForSet`）
- 群成员角色：`POST /group/set_group_member_info`（`members:[{groupID,userID,roleLevel}]`，60=管理员）
- 群踢人、解散、邀请：`/group/kick_group`、`/group/dismiss_group`、`/group/invite_user_to_group`
- 会话设置：WASM `setConversation(conversationID, reqJSON)` 经 SDK 调用 `/conversation/set_conversations`；注意服务端 JSON 绑定要求 `isPinned` 为标量 bool、`recvMsgOpt` 为标量 int，而非 protobuf wrapper 对象
- 会话/消息：置顶、免打扰、草稿、隐藏、清空本地消息、标记已读、本地删除、撤回、本地消息搜索、未读总数
- 消息引用：SDK `createQuoteMessage` + `sendMessage`（contentType 114）
- 消息转发：SDK `CreateForwardMessage`（单条）与 `CreateMergerMessage`（合并转发，contentType 107 / `mergeElem`），由 Web Demo 补全目标会话选择与合并记录查看界面
- 单聊已读回执：SDK `markConversationMessageAsRead` 触发服务端回执通知，SDK `OnRecvC2CReadReceipt` 回传并更新发送方消息的已读/未读展示（仅单聊）
- 输入状态：SDK `ChangeInputStates` / `GetInputStates` 与 `OnConversationUserInputStatusChanged`，Web Demo 已接入单聊/群聊“正在输入…”展示
- 群主转让：SDK `TransferGroupOwner` 经服务端 `/group/transfer_group` 完成，Web Demo 已提供群主确认转让入口与角色刷新
- 好友置顶：`POST /friend/update_friends`（`ownerUserID/friendUserIDs/isPinned`，isPinned 为标量 bool），Web Demo 已在好友资料与通讯录中接入服务端置顶
- 文件上传下载：既有 `/object/initiate_form_data` + RustFS 链路
- 资料/头像：`updateProfile` 与上传接口

> 说明：前端对 `setConversation` 增加了会话覆盖层（`conversationOverrides`），在服务端设置成功后立即覆盖本地 SDK 缓存返回，避免 SDK 本地库同步延迟导致 UI 回退；重新登录后仍以服务端同步结果为准。

## 2. 服务端未提供或未确认的能力与前端处理

| 缺口 | 前端当前处理 | 建议服务端后续补充 |
| --- | --- | --- |
| 好友分组、好友标签、特别关注结构化字段 | 服务端已支持 `isPinned`（已接入）及自由文本 `ex`；分组/标签/特别关注仍由 localStorage 保存，并在界面明确标注“仅当前浏览器本地保存” | 在好友关系表与 `/friend/update_friends` 增加结构化分组/标签/特别关注字段 |
| 好友个性签名 | 未做真实编辑/展示（资料卡仅展示已有资料字段） | 在用户资料模型与 `update_user_info` 中增加签名 |
| 好友-共同群聊展示 | 未实现 | 增加按好友查询共同群组接口，或前端基于群成员列表聚合（注意权限与性能） |
| 自定义贴纸包上传与管理 | 前端内置静态 SVG 贴纸，不伪称服务端支持上传 | 增加贴纸包/贴纸资源管理 API 与消息 contentType 约定 |
| 消息收藏 | 未实现，消息菜单不提供虚假入口 | 提供收藏关系表与收藏增删查 API |
| 消息 Reaction、消息编辑、标记未读 | SDK / 服务端未实现，前端不提供对应入口 | 先补齐 SDK/服务端协议与接口，再接入前端 |
| 群 @ 选人完整 UI | 已支持 @ 文本消息渲染/发送类型适配，但无完整成员选择器 | 基于已有群成员列表即可前端补齐；若需 @ 提醒持久化需确认 atUserList 协议字段与通知规则 |
| 群头像上传 | 当前通过输入头像 URL 更新，未提供图片裁切上传 | 可复用现有对象存储上传接口后回填 faceURL；建议前端后续补上传按钮 |
| 群聊已读回执/群已读成员列表 | 当前仅单聊展示已读/未读；群聊不展示，避免伪造群已读数据 | SDK/服务端补充群已读回执与成员列表能力后接入 |
| 群多人通话完整前端体验 | 保留现有 CallProvider/useRtcCall 能力，未重写 RTC 架构 | 若需多人宫格、成员语音/摄像头状态展示，需要结合现有群通话接口和 LiveKit 轨道事件逐步增强 |
