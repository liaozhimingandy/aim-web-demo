# Web 端「通讯录」三列合并改造报告

## 1. 需求
- 原「好友」与「群组」两个一级菜单合并为单一「通讯录」菜单。
- 通讯录采用右侧三列布局：导航栏 ｜ 通讯录列表 ｜ 选中项资料页。
- 列表中的「群组」「好友」两个分组可展开 / 收起。
- 点击好友或群组后，最右列展示其资料页（效果与点击会话一致），选中项高亮。

## 2. 实现概览

### 2.1 导航与路由
| 文件 | 变更 |
| --- | --- |
| `src/components/layout/AppShell.tsx` | 导航项由「消息 / 好友 / 群组 / 个人资料 / 设置」改为「消息 / 通讯录 / 个人资料 / 设置」，图标改为 `ContactsOutlined`，移除 `GroupOutlined`、`PeopleOutlined` 引用 |
| `src/app/router.tsx` | `/app/contacts` 指向新的通讯录页；`/app/groups` 保留兼容，重定向到 `/app/contacts`；移除 `GroupsPage` 懒加载 |
| `src/features/groups/GroupsPage.tsx` | 已删除（群列表、群资料、成员管理、发起/邀请群聊能力全部迁入通讯录右列），避免两套群管理逻辑并存 |

### 2.2 通讯录三列（`src/features/contacts/ContactsPage.tsx` 重写）
- **第一列（导航）**：复用 `AppShell` 侧边栏，当前高亮「通讯录」。
- **第二列（列表，桌面端固定 320px，右侧 1px 分隔线）**：
  - 顶部标题 + 「发起群聊」「添加朋友」两个快捷按钮；
  - 搜索框：同时过滤好友（昵称 / 备注 / 用户ID / 本地标签 / 说明）与群组（群名 / 群号）；
  - 好友筛选下拉：全部好友 / 📌 置顶好友（服务端）/ ⭐ 特别关注 / 本地分组；
  - **新的朋友**：带未处理申请数角标，点开为接受 / 拒绝弹窗；
  - **群组**（可展开 / 收起，默认收起，标题展示「N 个群聊」）：群头像、群名、「群主」徽标、成员数；
  - **好友**（可展开 / 收起，默认展开，标题展示「N 位联系人」）：置顶分组 + 拼音首字母分组，字母分组头可再次折叠；每行含特别关注快捷星标与「发消息」快捷按钮；
  - **我**：展示自己的头像与昵称，点击在右列查看自己的资料卡并提供「编辑个人资料」入口；
  - 首字母索引：好友分组数量 ≥ 4 时出现在列表右缘，点击平滑滚动到对应字母分组。
- **第三列（资料，`src/features/contacts/ContactDetail.tsx` 新增）**：
  - 好友资料：头像 / 备注名 / 原始昵称 / AIM ID；发消息、语音通话、视频通话、加入黑名单、删除好友；好友备注保存/清空（≤32 字符，服务端）；置顶好友（服务端同步）；特别关注、本地分组、标签、说明（明确标注「仅当前浏览器本地保存」）。
  - 群组资料：群头像 / 群名 / 群号 / 群主 / 成员数、「进入群聊」；群主与管理员可编辑群名称、群头像 URL、群公告、群简介；成员列表带搜索与群主/管理员角色徽标，支持邀请成员（复用 `MemberPicker`，自动排除已在群成员）、设为/取消管理员、转让群主（二次确认 + 本地缓存修补）、移出成员、退出群组 / 解散群聊（按角色显示）。
  - 未选中时右列显示占位引导「选择好友或群组查看资料」。

### 2.3 选中高亮（与会话列表一致）
`ListItemButton selected` + 显式覆盖 `bgcolor: primary.main`、`color: primary.contrastText` 及 `:hover` / `.Mui-selected` / `.Mui-selected:hover`，主题色 `#027AFF`；群组与好友共用同一套 `itemSx(active)`，切换时旧选中项高亮同步移除。列表项带 `data-group-id` / `data-friend-id` 与 `data-active` 便于自动化核验。

### 2.4 URL 驱动选中（刷新 / 深链保持）
选中项写入查询参数：`/app/contacts?friend=<userID>`、`/app/contacts?group=<groupID>`、`/app/contacts?self=1`（`replace` 方式，不污染历史栈）。
- 全局搜索「好友」结果跳转 `/app/contacts?friend=...` 直接命中并高亮；
- 刷新页面后选中项保持（依赖 URL，而非内存状态）；
- 从群资料深链进入时自动展开「群组」分组。

### 2.5 事件驱动刷新
通讯录页与资料页均订阅 SDK 事件回调，不依赖轮询：
- `friend`：好友资料变更 / 好友删除 / 好友新增 → 刷新好友列表；`request*` → 刷新好友申请；`black*` → 只刷新好友列表不动会话；
- `group`：群信息、群成员、入群退群、转让等 → 刷新群列表、群详情、群成员，并按 `groupID` 过滤无关事件；
- `syncFinished`：登录后首次同步完成 → 全量刷新好友、申请、群组。
事件做了 150ms 合并（debounce），避免一次变更触发多轮请求。

### 2.6 移动端
- `theme.breakpoints.down('md')` 时降级为单列：进入 `/app/contacts` 先看列表（满宽），点选后切换到资料页，资料页左上角为「返回通讯录」；
- 资料页内容宽度限制为 860px（桌面端），移动端自适应；表单 label 显式 `shrink` 避免异步赋值后标签与内容重叠。

## 3. 验证结果
| 项 | 结果 |
| --- | --- |
| `npm run build` | 通过（`tsc -b && vite build` + `dist/404.html` 生成） |
| `npm run lint`（oxlint） | 0 errors / 85 warnings（既有告警，无新增错误） |
| `npm test -- --run` | 8 文件 / 29 测试全部通过 |
| `reports/verify-contacts-merged.mjs` | **11/11 通过**，页面无运行时异常 |

E2E 覆盖：侧边栏仅剩一个「通讯录」入口 → 三列布局（列表 320px、资料列在右）→ 群组/好友分组展开收起 → 选中群组（资料页 + 主题色高亮 + URL 记录）→ 切换好友（资料列切换、高亮迁移、旧项取消高亮）→ `/app/groups` 重定向 → `?friend=` 深链选中 → 刷新保持选中 → 移动端单列 + 返回 → 无运行时报错。

截图：`reports/screenshots/contacts-merged-desktop.png`、`contacts-merged-group-selected.png`、`contacts-merged-friend-highlight.png`、`contacts-merged-mobile.png`；结果 JSON：`reports/contacts-merged-results.json`。

## 4. 说明与取舍
- 本轮为纯 Web 端改动，**未修改 AIM SDK**（无需额外授权）。
- 首字母索引仅在分组数量 ≥ 4 时展示，避免一两个联系人时列表右缘出现孤立字母。
- 「群组」分组默认收起，保证打开通讯录即可看到好友列表；从群相关深链进入会自动展开。
- 旧 `/app/groups` 链接仍可用（重定向到通讯录），`reports/` 下历史 E2E 脚本中访问 `/app/groups` 的步骤依赖该重定向继续可用。
- 好友的「本地分组 / 标签 / 说明」仍为浏览器本地存储（AIM 服务端未提供对应字段），界面已显著标注，不做 Mock 同步。
