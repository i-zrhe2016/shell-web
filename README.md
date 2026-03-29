# shell-web

网页端命令行（手机浏览器友好），并支持断线重连与会话常驻：关闭网页不会中断后端 shell 会话。

## 功能

- WebSocket + `node-pty` 实时 shell
- `sessionId` 持久化到浏览器 `localStorage`，重开页面可恢复同一会话
- 服务端输出缓冲补发，重连后可看到断线期间输出
- 移动端快捷键：`Ctrl`、`Esc`、`Tab`、方向键、`Enter`、`Bksp`
- Docker Compose 部署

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

## Docker Compose

```bash
cd /root/shell-web
WEB_PORT=8099 docker compose up -d
```

- 仅本机访问（默认）：

```bash
WEB_BIND=127.0.0.1 WEB_PORT=8080 docker compose up -d
```

- 公网访问：

```bash
WEB_BIND=0.0.0.0 WEB_PORT=8080 docker compose up -d
```

- 未设置 `WEB_BIND` 时默认 `127.0.0.1`（仅本机）
- 未设置 `WEB_PORT` 时默认 `8080`
- 注意：该项目默认无鉴权，直接暴露公网有安全风险，建议至少配合防火墙/IP 白名单或反向代理鉴权
- 停止：

```bash
docker compose down
```

## 关键验证示例

在 shell 里执行长任务后直接关闭页面，例如：

```bash
sleep 30 && echo done
```

30 秒后重新打开页面，仍可看到 `done` 输出。
