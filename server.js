const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

const express = require('express');
const WebSocket = require('ws');
const pty = require('node-pty');

const { SessionManager } = require('./src/session-manager');

const HOST = process.env.HOST || '127.0.0.1';
const PORT = Number.parseInt(process.env.PORT || '8080', 10);
const HEARTBEAT_MS = Number.parseInt(process.env.HEARTBEAT_MS || '30000', 10);
const INIT_TIMEOUT_MS = Number.parseInt(process.env.INIT_TIMEOUT_MS || '15000', 10);
const BUFFER_BYTES = Number.parseInt(process.env.BUFFER_BYTES || `${200 * 1024}`, 10);

const shell = process.env.SHELL || (process.platform === 'win32' ? 'powershell.exe' : '/bin/bash');
const shellCwd = process.env.SHELL_CWD || os.homedir();

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server, path: '/ws' });

function createPty({ cols, rows }) {
  return pty.spawn(shell, [], {
    name: 'xterm-256color',
    cols,
    rows,
    cwd: shellCwd,
    env: process.env,
  });
}

const sessions = new SessionManager({
  createPty,
  maxBufferBytes: BUFFER_BYTES,
});

function sendJson(socket, payload) {
  if (!socket || socket.readyState !== WebSocket.OPEN) {
    return;
  }
  socket.send(JSON.stringify(payload));
}

app.get('/health', (_req, res) => {
  res.status(200).json({ ok: true, sessions: sessions.sessions.size });
});

app.use('/vendor/xterm', express.static(path.join(__dirname, 'node_modules/xterm/lib')));
app.use('/vendor/xterm/css', express.static(path.join(__dirname, 'node_modules/xterm/css')));
app.use('/vendor/xterm-addon-fit', express.static(path.join(__dirname, 'node_modules/xterm-addon-fit/lib')));
app.use(express.static(path.join(__dirname, 'public')));

wss.on('connection', (socket) => {
  socket.isAlive = true;
  socket.boundSession = null;

  const initTimeout = setTimeout(() => {
    sendJson(socket, { type: 'error', message: 'init timeout' });
    socket.close();
  }, INIT_TIMEOUT_MS);

  socket.on('pong', () => {
    socket.isAlive = true;
  });

  socket.on('message', (raw) => {
    let message;
    try {
      message = JSON.parse(raw.toString('utf8'));
    } catch {
      sendJson(socket, { type: 'error', message: 'invalid JSON' });
      return;
    }

    if (!socket.boundSession) {
      if (message.type !== 'init') {
        sendJson(socket, { type: 'error', message: 'first packet must be init' });
        return;
      }

      const cols = Number.isInteger(message.cols) ? message.cols : 80;
      const rows = Number.isInteger(message.rows) ? message.rows : 24;

      const { session, restored } = sessions.restoreOrCreate(message.sessionId, { cols, rows });
      socket.boundSession = session;
      session.attachClient(socket);
      clearTimeout(initTimeout);

      sendJson(socket, { type: 'ready', sessionId: session.id, restored });
      const buffered = session.getBufferedOutput();
      if (buffered.length > 0) {
        sendJson(socket, { type: 'output', data: buffered });
      }
      return;
    }

    if (message.type === 'input' && typeof message.data === 'string') {
      socket.boundSession.writeInput(message.data);
      return;
    }

    if (message.type === 'resize') {
      socket.boundSession.resize(message.cols, message.rows);
      return;
    }

    if (message.type === 'ping') {
      sendJson(socket, { type: 'pong' });
      return;
    }

    sendJson(socket, { type: 'error', message: `unknown message type: ${message.type}` });
  });

  socket.on('close', () => {
    clearTimeout(initTimeout);
    if (socket.boundSession) {
      socket.boundSession.detachClient(socket);
      socket.boundSession = null;
    }
  });

  socket.on('error', () => {
    // Connection errors are handled by close + reconnect.
  });
});

const heartbeat = setInterval(() => {
  for (const socket of wss.clients) {
    if (socket.isAlive === false) {
      socket.terminate();
      continue;
    }

    socket.isAlive = false;
    socket.ping();
  }
}, HEARTBEAT_MS);

wss.on('close', () => {
  clearInterval(heartbeat);
});

server.listen(PORT, HOST, () => {
  process.stdout.write(`shell-web listening on http://${HOST}:${PORT}\n`);
});
