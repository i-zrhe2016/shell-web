(() => {
  const STORAGE_KEY = 'shell-web:session-id';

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
      background: '#0d1a26',
      foreground: '#e6edf3',
      cursor: '#f7f9fb',
      selectionBackground: '#2c4f73',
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
  let ctrlArmed = false;
  let currentSessionId = window.localStorage.getItem(STORAGE_KEY) || '';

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

  function decodeEscapes(raw) {
    if (!raw) {
      return '';
    }
    return raw
      .replace(/\\u([0-9a-fA-F]{4})/g, (_full, hex) => String.fromCharCode(Number.parseInt(hex, 16)))
      .replace(/\\t/g, '\t')
      .replace(/\\r/g, '\r')
      .replace(/\\n/g, '\n');
  }

  function applyCtrlChord(input) {
    if (input.length !== 1) {
      return input;
    }

    const code = input.toUpperCase().charCodeAt(0);
    if (code >= 65 && code <= 90) {
      return String.fromCharCode(code - 64);
    }
    if (input === '[') {
      return String.fromCharCode(27);
    }
    if (input === '?') {
      return String.fromCharCode(127);
    }
    return input;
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

  function syncSize() {
    fitAddon.fit();
    sendPacket({ type: 'resize', cols: term.cols, rows: term.rows });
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

    setStatus('连接中...', 'connecting');
    socket = new WebSocket(wsUrl());

    socket.addEventListener('open', () => {
      reconnectAttempts = 0;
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
      socket = null;
      queueReconnect();
    });

    socket.addEventListener('error', () => {
      // close event will trigger reconnect handling.
    });
  }

  term.onData((raw) => {
    let data = raw;
    if (ctrlArmed) {
      data = applyCtrlChord(raw);
      ctrlArmed = false;
      document.querySelector('[data-key="ctrl"]').classList.remove('active');
    }

    sendPacket({ type: 'input', data });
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

  terminalWrap.addEventListener('click', () => {
    term.focus();
  });

  newSessionBtn.addEventListener('click', () => {
    window.localStorage.removeItem(STORAGE_KEY);
    currentSessionId = '';
    renderSessionId();
    systemLine('[new session requested]');

    if (socket) {
      socket.close();
    }

    connect();
  });

  document.querySelectorAll('.key-btn').forEach((button) => {
    button.addEventListener('click', () => {
      const key = button.dataset.key;
      if (key === 'ctrl') {
        ctrlArmed = !ctrlArmed;
        button.classList.toggle('active', ctrlArmed);
        term.focus();
        return;
      }

      const raw = button.dataset.seq;
      const data = decodeEscapes(raw);
      if (data) {
        sendPacket({ type: 'input', data });
        term.focus();
      }
    });
  });

  renderSessionId();
  connect();
  systemLine('[shell-web ready]');
})();
