(() => {
  const STORAGE_KEY = 'shell-web:session-id';
  const APP_PING_INTERVAL_MS = 10000;

  const statusDot = document.getElementById('statusDot');
  const statusText = document.getElementById('statusText');
  const sessionIdText = document.getElementById('sessionId');
  const terminalWrap = document.getElementById('terminalWrap');
  const newSessionBtn = document.getElementById('newSessionBtn');

  const term = new Terminal({
    cursorBlink: true,
    convertEol: true,
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
    fontSize: window.innerWidth < 640 ? 14 : 15,
    lineHeight: 1.25,
    scrollback: 5000,
    allowProposedApi: false,
    theme: {
      background: '#000000',
      foreground: '#f2f2f2',
      cursor: '#f2f2f2',
      selectionBackground: '#2a2a2a',
    },
  });
  const fitAddon = new FitAddon.FitAddon();
  term.loadAddon(fitAddon);
  term.open(terminalWrap);
  fitAddon.fit();
  term.focus();

  let socket = null;
  let reconnectTimer = null;
  let reconnectAttempts = 0;
  let currentSessionId = window.localStorage.getItem(STORAGE_KEY) || '';
  let keepalive = null;
  let suppressNextCloseReconnect = false;

  function setStatus(text, state) {
    statusText.textContent = text;
    statusDot.dataset.state = state;
  }

  function renderSessionId() {
    if (!currentSessionId) {
      sessionIdText.textContent = 'session: -';
      return;
    }
    sessionIdText.textContent = `session: ${currentSessionId.slice(0, 8)}...`;
  }

  function systemLine(text) {
    term.write(`\r\n${text}\r\n`);
  }

  function wsUrl() {
    const scheme = window.location.protocol === 'https:' ? 'wss' : 'ws';
    return `${scheme}://${window.location.host}/ws`;
  }

  function sendPacket(packet) {
    if (!socket || socket.readyState !== WebSocket.OPEN) {
      return;
    }
    socket.send(JSON.stringify(packet));
  }

  function startKeepalive() {
    if (typeof window.createClientKeepalive !== 'function') {
      return;
    }

    if (!keepalive) {
      keepalive = window.createClientKeepalive({
        intervalMs: APP_PING_INTERVAL_MS,
        send(packet) {
          sendPacket(packet);
        },
      });
    }

    keepalive.start();
  }

  function stopKeepalive() {
    if (!keepalive) {
      return;
    }
    keepalive.stop();
  }

  function syncSize() {
    fitAddon.fit();
    sendPacket({ type: 'resize', cols: term.cols, rows: term.rows });
  }

  function clearReconnectTimer() {
    if (!reconnectTimer) {
      return;
    }
    window.clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }

  function queueReconnect() {
    if (reconnectTimer) {
      return;
    }

    const delay = Math.min(10000, Math.round(500 * 2 ** reconnectAttempts));
    reconnectAttempts += 1;

    setStatus(`已断开，${(delay / 1000).toFixed(1)}s 后重连`, 'disconnected');

    reconnectTimer = window.setTimeout(() => {
      reconnectTimer = null;
      connect();
    }, delay);
  }

  function onServerMessage(raw) {
    let payload;
    try {
      payload = JSON.parse(raw);
    } catch {
      return;
    }

    if (payload.type === 'ready') {
      currentSessionId = payload.sessionId;
      window.localStorage.setItem(STORAGE_KEY, currentSessionId);
      renderSessionId();

      setStatus(payload.restored ? '已连接（已恢复）' : '已连接（新会话）', 'connected');
      sendPacket({ type: 'resize', cols: term.cols, rows: term.rows });
      return;
    }

    if (payload.type === 'output' && typeof payload.data === 'string') {
      term.write(payload.data);
      return;
    }

    if (payload.type === 'error') {
      systemLine(`[server error] ${payload.message || 'unknown'}`);
    }
  }

  function connect() {
    if (socket && (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING)) {
      return;
    }

    clearReconnectTimer();
    setStatus('连接中...', 'connecting');
    socket = new WebSocket(wsUrl());

    socket.addEventListener('open', () => {
      reconnectAttempts = 0;
      startKeepalive();
      sendPacket({
        type: 'init',
        sessionId: currentSessionId,
        cols: term.cols,
        rows: term.rows,
      });
    });

    socket.addEventListener('message', (event) => {
      onServerMessage(event.data);
    });

    socket.addEventListener('close', () => {
      stopKeepalive();
      socket = null;

      if (suppressNextCloseReconnect) {
        suppressNextCloseReconnect = false;
        connect();
        return;
      }

      queueReconnect();
    });

    socket.addEventListener('error', () => {
      // close event will trigger reconnect handling.
    });
  }

  term.onData((raw) => {
    sendPacket({ type: 'input', data: raw });
  });

  term.onResize(({ cols, rows }) => {
    sendPacket({ type: 'resize', cols, rows });
  });

  window.addEventListener('resize', () => {
    window.setTimeout(syncSize, 50);
  });

  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', () => {
      window.setTimeout(syncSize, 50);
    });
  }

  window.addEventListener('online', () => {
    if (keepalive) {
      keepalive.pingNow();
    }
    connect();
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') {
      return;
    }

    if (keepalive) {
      keepalive.pingNow();
    }
    connect();
    window.setTimeout(syncSize, 50);
  });

  terminalWrap.addEventListener('click', () => {
    term.focus();
  });

  newSessionBtn.addEventListener('click', () => {
    window.localStorage.removeItem(STORAGE_KEY);
    currentSessionId = '';
    renderSessionId();
    systemLine('[new session requested]');

    if (socket) {
      suppressNextCloseReconnect = true;
      socket.close();
      return;
    }

    connect();
  });

  renderSessionId();
  connect();
  systemLine('[shell-web ready]');
})();
