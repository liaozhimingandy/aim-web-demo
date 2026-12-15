# 重新打包并替换前端 SDK wasm

`aim-web-demo` 已**只走 wasm 链路**：`src/services/aim/client.ts` 里 `AIM_TRANSPORT = 'wasm'`，
不存在 TS 客户端回落分支。页面加载 `public/sdk/` 下的四件产物即可工作：

| 文件 | 来源 | 作用 |
| --- | --- | --- |
| `aim-sdk-core.wasm` | `wasm/cmd/main.go` 编译 | Go 内核 |
| `wasm_exec.js` | 同一次编译镜像的 `/usr/local/go/lib/wasm/wasm_exec.js` | Go 运行时桥 |
| `aim-db-bridge.js` | `aim-core-sdk/wasm/js/aim-db-bridge.js` | IndexedDB 数据库桥（覆盖 Go 侧 145 个 DB 调用） |
| `aim-sdk.js` | `aim-core-sdk/wasm/js/aim-sdk.js` | 高层门面 `window.AIMWasm`（加载器 + 事件 + 封装 API） |

## 重新打包

```powershell
pwsh D:\temp\aim-web-demo\scripts\build-sdk-wasm.ps1
```

脚本用 Docker 里的 `golang:1.27-alpine` 编 wasm（本机不需要装 Go），然后**一次性**同步
wasm、`wasm_exec.js`、`aim-db-bridge.js`、`aim-sdk.js` 到 `public/sdk/`。可指定别的仓库路径：

```powershell
pwsh D:\temp\aim-web-demo\scripts\build-sdk-wasm.ps1 -SdkRepo D:\temp\im\workspace\aim-core-sdk
```

## 集成方怎么用（最小工作量）

```html
<script src="/sdk/aim-sdk.js"></script>
<script>
  // 门面自己会按序加载 wasm_exec.js → aim-db-bridge.js → aim-sdk-core.wasm
  const session = await window.AIMWasm.create({
    apiAddr: 'http://127.0.0.1:10002',
    wsAddr: 'ws://127.0.0.1:10001',
    debug: false,           // true 时才把 SDK 日志镜像到 document.dataset
  });
  await session.login({ userID: 'probe_a', token: '...' });
  await session.sendText({ recvID: 'probe_b', text: 'hello' });
</script>
```

要点：

- `debug` 默认 `false`，生产零开销；排查问题时打开，日志写进 `document.documentElement.dataset.aimlogs`
  / `aimdbCalls` 等，终端 world 读不到 `window.AIMWasm`，只能读 DOM。
- Go 侧 `SendMessage` **不读 `content` 字段**，而是按 `contentType` 从 `textElem`/`pictureElem`/`fileElem`
  …重新序列化 content。只传 `content` 会落库成 `"null"`，接收方看到空气泡——SDK 门面已封装这一步，
  自己写 msg 结构时务必带上对应 `*Elem`。
- 历史消息返回的 `content` 常为空、正文在 `*Elem` 里，读取时同样要从 elem 兜底。
- `wasm_exec.js` 必须和编译 wasm 的 Go 版本一致（当前 go1.27.5），只换 wasm 不换它会在版本变化时 panic。
- 产物名固定为 `aim-sdk-core.wasm`，SDK Makefile 产出名是 `aim.wasm`，脚本负责改名。

## 已知遗留

- 数据库中 `probe_a/b/c` 早期昵称被写成 `???A/???B/???C`（服务端写入侧编码问题，与 wasm 无关）。
  已把库里的昵称改回中文，但浏览器本地 IndexedDB 里的旧缓存需要清一次站点数据才会刷新。
- 历史脏数据（`probe_spoofed`、`bypass-*`、`seqchk-*` 等测试消息）里 content 为空，气泡显示空白，属数据问题。
- 同一 user + platformID 同时存在两条 WebSocket 连接时，服务端会踢掉旧连接（`close 3001 have old conn`），
  被踢的内核又自动重连去踢新连接，形成踢来踢去的活锁，表现为「登录一直转圈」。
  因此登录加了两道保护：login 25s、logout 8s 硬超时（超时一定报错，不会无限等待）；
  登录超时的那一次尝试会在内核里留下悬空连接，此时同一账号再点登录仍会被互踢，需要刷新页面换一个新内核再登录。
  注意不要「登录前无条件 logout」：logout 会让服务端作废当前 token，随后用同一个 token 再登录会报 `1507 TokenNotExist`。
