# AIM Web Demo

[![AIM Web CI](https://github.com/liaozhimingandy/aim-web-demo/actions/workflows/ci.yml/badge.svg)](https://github.com/liaozhimingandy/aim-web-demo/actions/workflows/ci.yml)

AIM IM 的 Web 联调示例客户端，用来快速验证 Server、Go SDK 协议链路和弱网交互。项目基于 React 19 + TypeScript + Vite，包含登录、单聊、会话列表、联系人、群组、个人设置和 DevTools 调试台。

> 这是联调 Demo，不是生产客户端。默认连接本地 AIM Server，请勿把真实密钥提交到仓库。

## 功能

- 账号登录、注册，Token 由本地 Broker 向 AIM Server 申请
- WebSocket Gateway 长连接，支持消息收发、会话列表和未读数
- 单聊、群聊、联系人、群组管理
- `/dev-tools` 调试台：查看连接状态、请求日志、原始事件和协议数据
- 响应式布局，支持桌面和移动端浏览器
- 弱网、断线重连和消息时序问题的可视化排查

## 架构

```text
Browser (Vite/React)
  ├─ /api    -> Token Broker (127.0.0.1:3001) -> AIM API (127.0.0.1:10002)
  ├─ /broker -> Token Broker
  └─ /gateway-> AIM WebSocket Gateway (127.0.0.1:10001)
```

浏览器不直接保存管理员密钥。`broker/server.mjs` 使用 `.env` 中的管理员账号换取用户 Token，再返回给前端。

## 快速开始

要求 Node.js 20+，本地已启动 AIM Server（API `10002`、Gateway `10001`）。

```bash
cp .env.example .env
# 编辑 .env，至少填写 AIM_ADMIN_SECRET

npm install
npm run broker   # 终端 1：Token Broker，默认 3001
npm run dev      # 终端 2：Vite，默认 5173
```

打开 `http://127.0.0.1:5173`，注册两个账号（例如 `aim_web_a`、`aim_web_b`），即可互发消息。

## Token 直连模式

登录页可以在 **Token Broker** 和 **直接填 Token** 之间切换。Broker 不可用、或需要用自己调管理接口拿到的 token 做测试时，选择“直接填 Token”：

1. 用管理员凭据调用 `POST /auth/get_admin_token` 拿到管理员 token；
2. 带管理员 token 调用 `POST /auth/get_user_token`，body 传 `userID` 和 `platformID=5`，拿到用户 token；
3. 把用户 token 粘贴到登录页，用户 ID 可留空（从 JWT 的 `UserID` 自动解析）。

Token 模式会先用 `/user/get_users_info` 校验用户，再连接 Gateway 进入界面。管理员 token（`platformID=10`）不能直接登录，会被拒绝并提示改用用户 token。

如果不想改 `.env`，也可以直接在登录页点击“连接设置”，填写 Gateway、HTTP API 和 Token Broker 地址。地址只保存在当前浏览器，刷新后仍然有效；点击“填入本机地址”可快速填入：

| 字段 | 本机示例 |
|---|---|
| Gateway WebSocket | `ws://localhost:10001` |
| HTTP API | `http://localhost:10002` |
| Token Broker | `http://localhost:3001` |

HTTPS 页面通常不能连接 `ws://`，需要改用 `wss://` 反向代理，或在本地 `http://localhost:5173` 调试。

## 在线预览与自动部署

- GitHub Pages：<https://www.alsoapp.com/aim-web-demo/>（备用：<https://liaozhimingandy.github.io/aim-web-demo/>）
- 工作流：`.github/workflows/ci.yml`

`main` 分支每次推送会自动执行 `npm ci`、Oxlint 和生产构建，构建成功后发布到 GitHub Pages；`develop` 和 PR 只做 lint/build 校验。

Pages 是静态站点，默认没有后端可连。若要在线登录，可以在登录页“连接设置”中直接填写可公网访问的 Broker / Gateway / API 地址；也可以在仓库 `Settings > Secrets and variables > Actions > Variables` 中配置构建时默认值：

| Repository Variable | 示例 |
|---|---|
| `AIM_BROKER_URL` | `https://broker.example.com` |
| `AIM_GATEWAY_URL` | `wss://gateway.example.com` |

运行时在“连接设置”里保存的地址优先级更高。不配置时只能查看页面和布局，登录请求会失败。

## 环境变量

| 变量 | 说明 | 默认值 |
|---|---|---|
| `VITE_AIM_GATEWAY_URL` | WebSocket Gateway 地址 | `ws://127.0.0.1:10001` |
| `VITE_AIM_API_URL` | HTTP API 地址 | `/api` |
| `VITE_AIM_BROKER_URL` | Token Broker 路径 | `/broker` |
| `VITE_AIM_ENV` | 运行环境，`production` 时默认关闭 DevTools | `development` |
| `VITE_AIM_ENABLE_DEVTOOLS` | 是否强制开启 DevTools | `false` |
| `VITE_BASE_PATH` | 构建资源前缀，Pages 使用 `/aim-web-demo/` | `/` |
| `AIM_BROKER_PORT` | Broker 监听端口 | `3001` |
| `AIM_API_URL` | AIM API 地址 | `http://127.0.0.1:10002` |
| `AIM_ADMIN_USER` | 管理员账号 | `imAdmin` |
| `AIM_ADMIN_SECRET` | 管理员密钥，仅本地填写 | 空 |

`.env` 已在 `.gitignore` 中排除，示例配置见 `.env.example`。

## 常用命令

```bash
npm run dev      # 开发服务器
npm run broker   # 启动 Token Broker
npm run build    # TypeScript 检查 + 生产构建
npm run preview  # 预览 dist
npm run lint     # Oxlint
```

## 目录

```text
broker/                 Token Broker
src/features/           登录、会话、聊天、联系人、群组、DevTools
src/services/aim-client AIM HTTP/WebSocket 客户端与协议封装
src/stores/             Zustand 状态
reports/screenshots/    联调截图
```

## 截图

![登录](reports/screenshots/01-login.png)
![会话](reports/screenshots/02-chat.png)
![联系人](reports/screenshots/03-contacts.png)
![DevTools](reports/screenshots/05-devtools.png)
