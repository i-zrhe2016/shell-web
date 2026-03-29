# shell-web

网页端命令行（手机浏览器友好），并支持断线重连与会话常驻：关闭网页不会中断后端 shell 会话。

## 功能

- WebSocket + `node-pty` 实时 shell
- `sessionId` 持久化到浏览器 `localStorage`，重开页面可恢复同一会话
- 服务端输出缓冲补发，重连后可看到断线期间输出
- 移动端快捷键：`Ctrl`、`Esc`、`Tab`、方向键、`Enter`、`Bksp`

## 本地运行

```bash
npm install
npm start
```

默认监听 `127.0.0.1:8080`。

如端口冲突，可自定义：

```bash
HOST=127.0.0.1 PORT=8099 npm start
```

公网访问可改为：

```bash
HOST=0.0.0.0 PORT=8099 npm start
```

移动网络下如果频繁断开，可进一步缩短 WebSocket 心跳间隔：

```bash
HOST=0.0.0.0 PORT=8099 HEARTBEAT_MS=10000 npm start
```

注意：该项目默认无鉴权，直接暴露公网有安全风险，建议至少配合防火墙/IP 白名单或反向代理鉴权。

## 关键验证示例

在 shell 里执行长任务后直接关闭页面，例如：

```bash
sleep 30 && echo done
```

30 秒后重新打开页面，仍可看到 `done` 输出。
