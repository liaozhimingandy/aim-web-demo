# AIM Web Demo 功能矩阵

标记含义：DONE=已完成并入代码；PARTIAL=部分完成/有边界；NOT_IMPLEMENTED=本轮未实现；NOT_RUN=本轮未验证。

| 模块 | 能力 | 状态 | 依赖 SDK/API | 本轮测试结果 | 未完成/边界 |
| --- | --- | --- | --- | --- | --- |
| 登录认证 | Token 登录、会话恢复、退出 | DONE | WASM SDK initialize/loginWithToken/logout | 浏览器自动化 PASS | — |
| 导航布局 | 主导航、未读角标、搜索、账号菜单、响应式壳 | DONE | React/React Query、会话与消息事件 | 浏览器自动化 PASS（桌面+移动视口） | — |
| 会话列表 | 列表、搜索、置顶、免打扰、标记已读、清空本地、删除、草稿、右键/长按菜单 | DONE | `setConversation`、`markConversationMessageAsRead`、`hideConversation`、`clearConversationAndDeleteAllMsg` 等 WASM 方法 | 右键置顶/取消置顶、免打扰切换 PASS | 本地删除/清空未单独自动化验证 |
| 聊天窗口 | 文本、图片、视频、文件、语音、通话记录、系统通知、自定义、回复消息渲染 | DONE | WasmAIMClient + MessageBubble | 文本/Emoji/图片/群通知 PASS；回复消息 PASS | 视频/语音/文件下载以既有链路保留，未逐项自动化 |
| 输入框 | 多行、Enter 发送、Shift+Enter 换行、粘贴/拖拽图片、文件/图片/视频/语音上传、草稿 | DONE | 上传/下载 API、MediaRecorder、内存草稿 | 图片上传+预览 PASS；文本发送 PASS | 语音录制依赖浏览器麦克风权限，未自动化；视频/拖拽未自动化 |
| Emoji/贴纸 | 分类 Emoji、搜索、最近使用、贴纸 tab、光标插入、Esc 关闭 | DONE | 前端数据集 + `public/stickers` + `aim.emoji.recent` | Emoji 选择并发送 PASS | 贴纸发送未单独自动化 |
| 消息操作 | 复制、回复、多选、撤回、消息详情、仅本地删除、引用回复 | DONE | `createQuoteMessage` + `sendMessage`、`revokeMessage`、`deleteMessageFromLocalStorage` | 回复并发送 PASS | 收藏/转发未实现（协议/服务端无对应能力） |
| 会话内搜索 | 关键词、类型、发送者、起始日期筛选、点击定位高亮、Ctrl/Cmd+F | DONE | `searchLocalMessages` 适配 | Ctrl+F 打开并搜索 PASS | 搜索命中高亮定位未单独断言 |
| 全局搜索 | Ctrl/Cmd+K，分类搜索会话/好友/群组/本地消息，点击跳转 | DONE | `getConversations/getFriends/getJoinedGroups/searchMessages` | Ctrl+K 打开并展示 PASS | 跨会话服务端全文检索依赖本地库覆盖范围 |
| 好友 | 列表、搜索、资料卡、发消息、音视频入口、删除、备注服务端保存（32 字符） | DONE | `/friend/set_friend_remark`、好友 API | 备注保存 PASS | — |
| 好友个性化 | 本地分组、标签、备注说明、特别关注 | PARTIAL | localStorage（服务端无字段） | 未单独自动化 | 仅当前浏览器本地保存，不同步 |
| 群组 | 列表、创建、群资料/名称/头像 URL/公告/简介编辑、成员搜索、邀请、移除、管理员设置、退出/解散、进入群聊 | DONE | `/group/set_group_info`、`set_group_member_info`、`kick_group`、`dismiss_group`、`invite_user_to_group` 等 | 群公告保存、进入群聊发送、管理员设置/取消 PASS | 群头像仅 URL 输入；群主转让未做 UI |
| 群消息 | 发送者信息、群通知、@ 文本渲染、引用回复 | PARTIAL | AT_TEXT/QUOTE 渲染与发送适配 | 群文本/通知渲染 PASS | 群 @ 选人 UI 未完整实现 |
| 语音视频通话 | 既有 LiveKit 呼叫/接听/挂断/媒体链路、通话记录消息 | PARTIAL | CallProvider/useRtcCall（原实现保留） | 本轮未做完整双端 RTC 自动化 | RTC 全流程需人工/真机复测；群多人通话 UI 未深度增强 |
| 通知未读 | 会话未读、总未读、页面标题未读数、桌面通知权限/开关、提示音开关、免打扰不提醒 | DONE | Notification API + Web Audio + 会话状态 | 设置页主题/通知入口渲染 PASS | 桌面通知弹窗需系统权限，未自动化断言 |
| 个人资料/设置 | 头像上传、昵称/签名资料保存、设备信息、深浅色/跟随系统、通知/声音、快捷键、隐私策略、退出 | DONE | updateProfile/uploadFile、ui store | 深色/浅色切换 PASS | 头像上传未单独自动化 |
| 移动端适配 | 移动视口无横向溢出、会话/聊天详情全屏化、返回与长按菜单逻辑 | DONE | CSS/MUI 断点 | 390x844 视口检查 PASS | 软键盘遮挡未做真机验证 |
| 异常处理 | API 错误提示、上传/发送失败提示、重试、空状态、重连状态展示 | PARTIAL | SDK 事件 + Alert/重试按钮 | 自动化过程无页面异常；置顶失败曾定位并修复 | 断网重连、多标签页、上传中断未自动化 |
| 交付文档 | 6 份文档 | DONE | — | 已生成 | — |
