# AIM Web：图片气泡自适应与环境可见性隔离报告

日期：2026-12-18
范围：`D:\temp\aim-web-demo`（未修改 AIM SDK / WASM，无需重新申请 SDK 修改授权；未执行 git commit / push）

## 一、图片消息气泡自适应

### 问题原因
`ImageBubble` 之前固定了容器 `minWidth: 120 / minHeight: 80 / maxWidth: 260`，图片使用 `width: 100%` 与 `objectFit: cover`，并使用不透明的 `action.hover` 背景。宽图或小图会被固定最小尺寸撑大，图片与容器尺寸不一致时露出底色，表现为图片四周多出空白/色块。

### 修复内容
`src/components/message/MessageBubble.tsx`：

- 记录图片加载后的真实 `naturalWidth / naturalHeight`，加载前优先使用消息元数据中的 `width / height`。
- 按 `260 × 280` 最大边界等比缩小（`scale <= 1`），小图不再被强行拉伸。
- 容器宽高与图片比例一致，使用 `aspectRatio` 自适应；移除固定 `minWidth / minHeight / maxHeight`。
- 图片使用 `width: 100%; height: 100%; objectFit: contain`，容器 `maxWidth: 100%` 适配窄屏。
- 加载完成后容器背景透明（`transparent`），仅在 loading / 失败时显示占位背景，避免已加载图片周围出现色块。
- 保留点击放大、图片元数据变化重置等原有交互。

### 实测尺寸（Playwright 真实上传）
| 测试图片 | 原图尺寸 | 修复后气泡 / 图片渲染尺寸 | 容器背景 |
| --- | --- | --- | --- |
| 宽图 | 800 × 100 | 260 × 33 | 透明 |
| 小图 | 60 × 40 | 60 × 40（不拉伸） | 透明 |
| 长图 | 100 × 600 | 47 × 280 | 透明 |

三者 `box` 与 `img` 边界误差均 ≤ 1.2px，祖先区域未出现主题蓝背景。

## 二、开发控制台与配置地址按环境显示

### 环境判定
`src/config.ts` 改为以 Vite `import.meta.env.MODE` 作为权威判断：

- `IS_PRODUCTION = env.MODE === 'production'`
- `IS_DEV_TEST_ENV = !IS_PRODUCTION`
- `ENABLE_DEVTOOLS = IS_DEV_TEST_ENV`
- `AIM_ENV` 在生产构建固定显示为 `production`

这样默认 `vite build`（production）不会因为 `.env` 里残留 `VITE_AIM_ENV=development` 而误开启开发工具；`npm run dev` 以及 `vite build --mode test` 等测试构建仍会显示开发/测试信息。

### 开发/测试环境（保留）
- 侧栏「测试控制台」入口与底部可点击连接状态按钮（跳转 `/dev-tools`）。
- 登录页/注册页「连接设置」弹窗（Gateway WebSocket / HTTP API / Token Broker 配置）。
- 设置页：运行环境、测试控制台状态、API 地址、Gateway 地址、Token Broker、修改连接地址说明。
- 个人资料页：Gateway、API 地址行。
- 会话列表底部：Gateway 连接与同步状态说明。
- 登录页 Token Broker 模式、管理员 token 获取说明及安全说明中的 Token Broker 说明。

### 生产环境（隐藏 / 禁用）
| 位置 | 生产环境表现 |
| --- | --- |
| 侧栏导航 | 不渲染「测试控制台」入口 |
| `/dev-tools` 路由 | 重定向到 `/app/conversations`（未登录最终到登录页），不渲染开发工具 |
| 侧栏底部 | 不显示可跳转的连接按钮和「内核：…」；仅保留「已连接 / 重连中 / 离线」状态 |
| 登录页 / 注册页 | 不渲染「连接设置」按钮；不出现 Gateway WebSocket / HTTP API / Token Broker / admin secret / `/auth/get_admin_token` 说明 |
| 登录页文案 | Token Broker 标签替换为「账号登录」，说明替换为用户向文案 |
| 设置页 | 仅保留应用版本；不渲染运行环境、测试控制台、API/Gateway/Token Broker 地址与修改连接地址说明 |
| 个人资料页 | 不渲染 Gateway / API 地址行 |
| 会话列表底部 | 不显示 Gateway 状态诊断条 |
| 注册页副标题 | 改为「注册后自动登录并同步消息」，不暴露 Gateway 术语 |

## 三、改动文件

- `src/components/message/MessageBubble.tsx`
- `tests/component/MessageBubble.test.tsx`
- `src/config.ts`
- `src/components/layout/AppShell.tsx`
- `src/app/router.tsx`
- `src/features/auth/LoginPage.tsx`
- `src/features/auth/RegisterPage.tsx`
- `src/features/profile/SettingsPage.tsx`
- `src/features/profile/ProfilePage.tsx`
- `src/features/conversations/ConversationsPage.tsx`
- 新增验证脚本/结果：`reports/verify-bubble-env.mjs`、`reports/bubble-env-results.json`

## 四、验证结果

| 验证项 | 命令 / 脚本 | 结果 |
| --- | --- | --- |
| TypeScript + 生产构建 | `npm run build` | 通过（生成 dist 与 404.html） |
| 单元测试 | `npm test -- --run` | 7 个文件 / 24 个测试全部通过（新增宽图气泡比例用例） |
| Lint | `npm run lint` | 0 errors / 78 warnings（均为既有告警） |
| 双环境 E2E | `node reports/verify-bubble-env.mjs` | 3/3 PASS，控制台错误 0 |
| 开发环境 | `http://127.0.0.1:5173` | 连接设置、测试控制台、配置地址均可见；宽/小/长图气泡自适应通过 |
| 生产预览 | `http://127.0.0.1:4173` | 登录/侧栏/会话/设置/资料/`/dev-tools` 均不泄露开发控制台或配置地址 |

E2E 日志摘要：`reports/bubble-env-results.json`（`errors: []`）。

## 五、截图

- `reports/screenshots/image-bubble-after.png`：宽图 260×33、小图 60×40、长图 47×280 自适应气泡。
- `reports/screenshots/prod-login-hidden.png`：生产登录页隐藏连接设置与开发说明。
- `reports/screenshots/prod-settings-hidden.png`：生产侧栏无测试控制台、设置页无配置地址。
- `reports/screenshots/prod-devtools-blocked.png`：生产访问 `/dev-tools` 被重定向。

## 六、运行中的验证服务

- 开发服务器：`http://127.0.0.1:5173`（`npm run dev -- --host 127.0.0.1 --port 5173`）
- 生产预览：`http://127.0.0.1:4173`（`npm run preview -- --host 127.0.0.1 --port 4173`）