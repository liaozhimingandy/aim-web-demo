# AIM Web

[![AIM Web CI](https://github.com/liaozhimingandy/aim-web-demo/actions/workflows/ci.yml/badge.svg)](https://github.com/liaozhimingandy/aim-web-demo/actions/workflows/ci.yml)

AIM 即时通讯的 Web 客户端，基于 React 19 + TypeScript + Vite，仅保留消息、通讯录和设置三个核心入口。

## 功能

- 账号登录：生产环境使用 AIM App 扫码登录，开发/测试环境额外支持 Token 登录
- 消息：会话列表、单聊/群聊、图片/文件/语音等消息收发与聊天记录搜索
- 通讯录：好友、好友申请、群组与联系人资料
- 设置：深色模式与退出登录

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

打开 `http://127.0.0.1:5173/chat/` 即可访问。

## 在线预览与自动部署

- 访问路径：`/chat/`
- GitHub Pages：<https://www.alsoapp.com/chat/>
- 工作流：`.github/workflows/ci.yml`

`main` 分支每次推送会自动执行 `npm ci`、Oxlint 和生产构建，构建成功后发布到 GitHub Pages；`develop` 和 PR 只做 lint/build 校验。

仓库 `Settings > Secrets and variables > Actions > Variables` 可配置构建时默认值：

| Repository Variable | 示例 |
|---|---|
| `AIM_BROKER_URL` | `https://broker.example.com` |
| `AIM_GATEWAY_URL` | `wss://gateway.example.com` |

## 环境变量

| 变量 | 说明 | 默认值 |
|---|---|---|
| `VITE_AIM_GATEWAY_URL` | WebSocket Gateway 地址 | 同源 `/gateway` |
| `VITE_AIM_API_URL` | HTTP API 地址 | `/api` |
| `VITE_AIM_BROKER_URL` | Token Broker 路径 | `/broker` |
| `VITE_AIM_APP_NAME` | 应用名称 | 生产 `AIM`，测试 `AIM测试版` |
| `VITE_BASE_PATH` | 构建资源前缀 | `/chat/` |
| `AIM_BROKER_PORT` | Broker 监听端口 | `3001` |
| `AIM_API_URL` | AIM API 地址 | `http://localhost:10002` |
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
npm test         # Vitest
```

## 目录

```text
broker/                  Token Broker
src/features/            登录、消息、通讯录、设置
src/services/            AIM SDK/HTTP/Gateway 封装与辅助服务
src/stores/              Zustand 状态
reports/screenshots/     联调截图
```
